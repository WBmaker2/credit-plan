import {
  committeeReportJsonSchema,
  creditBlockScenariosJsonSchema,
  Stage1BlockScenariosSchema,
  Stage2CommitteeReportSchema,
} from '../../schemas/creditSchemas';
import type {
  AnonymizedStudent,
  BlockScenario,
  CommitteeReport,
  DemandAnalysisResult,
  LocalStudentMap,
  ScenarioKey,
  SectionPlacement,
  SimulationConfig,
  SubjectMeta,
  TeacherCapacity,
} from '../../types/creditPlan';
import { getBlockLabel } from '../../types/creditPlan';
import { verifyBlockSchedule } from '../analyzer/conflictVerifier';
import { solveAllScenariosOffline } from '../analyzer/localBlockSolver';
import { assertZeroPiiPayload } from '../privacy/studentAnonymizer';
import { createGeminiClient, GEMINI_MODEL_ID } from './geminiClient';

function extractJsonText(rawText: string | null | undefined): string {
  if (!rawText) throw new Error('모델 응답 본문이 비어 있습니다.');
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function extractCodeExecutionLog(interaction: unknown): string {
  const steps = (interaction as { steps?: Array<Record<string, unknown>> })?.steps;
  if (!Array.isArray(steps)) return '';
  const snippets: string[] = [];
  for (const step of steps) {
    if (step.type === 'code_execution_result' || step.type === 'tool_result') {
      const resultText =
        typeof step.result === 'string'
          ? step.result
          : typeof step.output === 'string'
            ? step.output
            : JSON.stringify(step.result ?? step.content ?? '');
      if (resultText && resultText.length > 2) {
        snippets.push(resultText.slice(0, 600));
      }
    }
  }
  return snippets.join('\n---\n').slice(0, 1200);
}

function normalizePlacements(
  rawPlacements: { subjectId: string; sectionIndex: number; blockIndex: number }[],
  validSubjectIds: Set<string>,
  blockCount: number,
  fallbackPlacements: SectionPlacement[]
): SectionPlacement[] {
  const normalized: SectionPlacement[] = [];
  const seen = new Set<string>();

  for (const p of rawPlacements) {
    if (!validSubjectIds.has(p.subjectId)) continue;
    const clampedBlock = Math.max(0, Math.min(blockCount - 1, Math.round(p.blockIndex)));
    const secIdx = Math.max(1, Math.round(p.sectionIndex));
    const sectionId = `${p.subjectId}-${secIdx}`;
    if (seen.has(sectionId)) continue;
    seen.add(sectionId);
    normalized.push({
      sectionId,
      subjectId: p.subjectId,
      sectionIndex: secIdx,
      blockIndex: clampedBlock,
    });
  }

  return normalized.length > 0 ? normalized : fallbackPlacements;
}

export interface Stage1OptimizationResult {
  scenarios: Record<ScenarioKey, BlockScenario>;
  optimizationSummary: string;
  pythonExecutionLog: string;
}

/**
 * Stage 1: Gemini 3.5 Flash-Lite + Python code_execution + Structured Outputs
 * 익명 학생 선택 조합(S001~S400)만 전송하고, 반환된 3종 시나리오는 로컬 conflictVerifier.ts로 100% 재검산합니다.
 */
export async function runGeminiBlockOptimization(params: {
  apiKey: string;
  subjects: SubjectMeta[];
  teacherCapacities: TeacherCapacity[];
  anonymizedStudents: AnonymizedStudent[];
  localStudentMap: LocalStudentMap;
  analysis: DemandAnalysisResult;
  config: SimulationConfig;
}): Promise<Stage1OptimizationResult> {
  const {
    apiKey,
    subjects,
    teacherCapacities,
    anonymizedStudents,
    localStudentMap,
    analysis,
    config,
  } = params;

  const blockLabels = Array.from({ length: config.blockCount }, (_, i) => getBlockLabel(i));

  const compactSubjects = analysis.subjectSummaries.map((s) => ({
    id: s.subject.id,
    name: s.subject.name,
    department: s.subject.department,
    credits: s.subject.credits,
    applicants: s.applicantCount,
    sections: s.effectiveSections,
    isSmallClass: s.isSmallClass,
    isJointCurriculum: s.isJointCurriculum,
  }));

  const payload = {
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    smallClassThreshold: config.smallClassThreshold,
    subjects: compactSubjects,
    teacherCapacities: teacherCapacities.map((t) => ({
      department: t.department,
      teacherCount: t.teacherCount,
      standardHoursPerTeacher: t.standardHoursPerTeacher,
    })),
    anonymizedStudentChoices: anonymizedStudents.map((st) => ({
      id: st.anonId,
      choices: st.choices,
    })),
  };

  // Zero-PII Runtime Guard: 실명·학번 포함 시 즉시 차단
  assertZeroPiiPayload(payload, localStudentMap);

  const ai = createGeminiClient(apiKey);
  const prompt = `반드시 Python code_execution으로 고교학점제 이동수업 블록 배정 최적화 알고리즘을 실행해줘.
조건:
- 이동수업 블록 수: ${config.blockCount}개 (${blockLabels[0]}~${blockLabels.at(-1)} 블록, blockIndex는 0~${config.blockCount - 1})
- 동일 교과(department)가 담당하는 분반은 같은 블록에 교사 수(teacherCount) 이상 동시 개설 불가
- 각 학생이 선택한 모든 교내 개설 과목이 서로 다른 블록에 최소 1개 분반씩 열려 있고, 분반 정원(${config.maxClassSize}명) 내에서 배정 가능해야 '충돌 없음'으로 판정 (Python 이분매칭/네트워크 유량 또는 탐욕+스왑 검증 필수)
- 모든 교내 개설 과목의 각 분반(sectionIndex 1..sections)이 누락 없이 placements에 포함되어야 함

다음 3가지 시나리오를 코드로 실행·검증해 JSON으로 반환해줘:
1. scenarioCurrent: 현재 분반 수(sections) 고정 시 최소 충돌 블록 배치
2. scenarioExpand: 충돌 원인 최상위 1~2개 과목에 분반 +1 증설 시 충돌 최소화 배치
3. scenarioJoint: ${config.smallClassThreshold}명 미만 소인수 과목을 공동교육과정(jointSubjects)으로 분리한 블록 배치

입력 데이터(익명 S001~S${String(anonymizedStudents.length).padStart(3, '0')}):
${JSON.stringify(payload)}`;

  const interaction = await ai.interactions.create({
    model: GEMINI_MODEL_ID,
    input: prompt,
    tools: [{ type: 'code_execution' }],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: creditBlockScenariosJsonSchema,
    },
    generation_config: {
      thinking_level: config.deepOptimization ? 'high' : 'medium',
    },
  });

  const rawJson = extractJsonText(interaction.output_text);
  const parsed = Stage1BlockScenariosSchema.parse(JSON.parse(rawJson));
  const pythonExecutionLog = extractCodeExecutionLog(interaction);

  // Compute offline baseline for safety fallback if any placement is missing
  const offlineFallback = solveAllScenariosOffline(
    subjects,
    teacherCapacities,
    anonymizedStudents,
    analysis,
    config
  );

  const validSubjectIds = new Set(subjects.map((s) => s.id));
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const baseJointIds = new Set(
    subjects.filter((s) => s.isJointCurriculum).map((s) => s.id)
  );

  // Build & deterministically verify Scenario A (current)
  const placementsCurrent = normalizePlacements(
    parsed.scenarioCurrent.placements,
    validSubjectIds,
    config.blockCount,
    offlineFallback.current.placements
  );
  const jointSetA = new Set([...baseJointIds, ...parsed.scenarioCurrent.jointSubjects]);
  const verifyA = verifyBlockSchedule({
    subjects,
    teacherCapacities,
    students: anonymizedStudents,
    placements: placementsCurrent,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: jointSetA,
  });

  // Build & deterministically verify Scenario B (expand)
  const placementsExpand = normalizePlacements(
    parsed.scenarioExpand.placements,
    validSubjectIds,
    config.blockCount,
    offlineFallback.expand.placements
  );
  const jointSetB = new Set([...baseJointIds, ...parsed.scenarioExpand.jointSubjects]);
  const verifyB = verifyBlockSchedule({
    subjects,
    teacherCapacities,
    students: anonymizedStudents,
    placements: placementsExpand,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: jointSetB,
  });

  // Build & deterministically verify Scenario C (joint)
  const jointSetC = new Set([
    ...baseJointIds,
    ...parsed.scenarioJoint.jointSubjects,
    ...analysis.smallClassSubjects.map((s) => s.subject.id),
  ]);
  const placementsJoint = normalizePlacements(
    parsed.scenarioJoint.placements.filter((p) => !jointSetC.has(p.subjectId)),
    validSubjectIds,
    config.blockCount,
    offlineFallback.joint.placements
  );
  const verifyC = verifyBlockSchedule({
    subjects,
    teacherCapacities,
    students: anonymizedStudents,
    placements: placementsJoint,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: jointSetC,
  });

  const expandedList = parsed.scenarioExpand.expandedSubjects.map((e) => ({
    subjectId: e.subjectId,
    subjectName: subjectMap.get(e.subjectId)?.name ?? e.subjectId,
    addedSections: e.addedSections,
  }));

  const jointListC = Array.from(jointSetC).map((id) => ({
    subjectId: id,
    subjectName: subjectMap.get(id)?.name ?? id,
  }));

  const scenarios: Record<ScenarioKey, BlockScenario> = {
    current: {
      key: 'current',
      title: '시나리오 A · 현행 분반 최소충돌',
      subtitle: 'Gemini Python 최적화',
      description: '현재 분반 수를 유지하며 Gemini Python code_execution으로 산출한 최소 충돌안입니다.',
      placements: placementsCurrent,
      expandedSubjects: [],
      jointSubjects: Array.from(jointSetA).map((id) => ({
        subjectId: id,
        subjectName: subjectMap.get(id)?.name ?? id,
      })),
      source: 'gemini',
      rationale: parsed.scenarioCurrent.rationale,
      pythonSummary: pythonExecutionLog || undefined,
      verification: verifyA,
    },
    expand: {
      key: 'expand',
      title: '시나리오 B · 핵심과목 +1분반 증설',
      subtitle:
        expandedList.length > 0
          ? expandedList.map((e) => `${e.subjectName}(+${e.addedSections})`).join(', ')
          : '병목 과목 증설',
      description: '충돌 병목 과목에 분반을 증설하여 이동수업 충돌 해소를 극대화한 배치안입니다.',
      placements: placementsExpand,
      expandedSubjects: expandedList,
      jointSubjects: Array.from(jointSetB).map((id) => ({
        subjectId: id,
        subjectName: subjectMap.get(id)?.name ?? id,
      })),
      source: 'gemini',
      rationale: parsed.scenarioExpand.rationale,
      pythonSummary: pythonExecutionLog || undefined,
      verification: verifyB,
    },
    joint: {
      key: 'joint',
      title: '시나리오 C · 소인수 공동교육과정 전환',
      subtitle: `${config.smallClassThreshold}명 미만 분리`,
      description: `${config.smallClassThreshold}명 미만 소인수 과목을 공동교육과정·온라인학교로 분리한 최적화 배치안입니다.`,
      placements: placementsJoint,
      expandedSubjects: [],
      jointSubjects: jointListC,
      source: 'gemini',
      rationale: parsed.scenarioJoint.rationale,
      pythonSummary: pythonExecutionLog || undefined,
      verification: verifyC,
    },
  };

  return {
    scenarios,
    optimizationSummary: parsed.optimizationSummary,
    pythonExecutionLog,
  };
}

/**
 * Stage 2: Gemini 3.5 Flash-Lite 교육과정위원회 심의 소견 & 학부모 안내문 생성
 */
export async function runGeminiCommitteeReport(params: {
  apiKey: string;
  analysis: DemandAnalysisResult;
  activeScenario: BlockScenario;
  config: SimulationConfig;
  localStudentMap: LocalStudentMap;
}): Promise<CommitteeReport> {
  const { apiKey, analysis, activeScenario, config, localStudentMap } = params;

  const summaryPayload = {
    schoolName: config.schoolName,
    academicYear: config.academicYear,
    gradeLabel: config.gradeLabel,
    totalStudents: analysis.totalStudents,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    smallClassThreshold: config.smallClassThreshold,
    selectedScenario: {
      title: activeScenario.title,
      totalSections: activeScenario.placements.length,
      conflictStudents: activeScenario.verification.conflictStudents,
      conflictRate: activeScenario.verification.conflictRate,
      teacherViolations: activeScenario.verification.teacherViolations.length,
      overCapacitySections: activeScenario.verification.overCapacitySections.length,
      expandedSubjects: activeScenario.expandedSubjects,
      jointSubjects: activeScenario.jointSubjects,
    },
    smallClassSubjects: analysis.smallClassSubjects.map((s) => ({
      name: s.subject.name,
      department: s.subject.department,
      applicants: s.applicantCount,
    })),
    departmentWorkloads: analysis.departmentWorkloads.map((d) => ({
      department: d.department,
      teacherCount: d.teacherCount,
      requiredHours: d.requiredHours,
      availableHours: d.availableHours,
      shortageHours: d.shortageHours,
      recommendedInstructors: d.recommendedInstructors,
    })),
  };

  assertZeroPiiPayload(summaryPayload, localStudentMap);

  const ai = createGeminiClient(apiKey);
  const prompt = `당신은 대한민국 고등학교 고교학점제 교육과정위원회 간사(교육과정부장)입니다.
아래의 선택과목 수요조사 통계, 확정된 이동수업 블록 시나리오 검증 결과, 교과별 교원 시수 과부족 현황을 바탕으로
교육과정위원회 심의 보고서용 소견과 학생·학부모 수강신청 확정 안내문(가정통신문 형식)을 작성해 주세요.
모든 수치는 제공된 JSON 데이터와 정확히 일치해야 하며, 한국 학교 공문서·가정통신문에 적합한 간결하고 신뢰감 있는 문체로 작성해 주세요.

데이터:
${JSON.stringify(summaryPayload)}`;

  const interaction = await ai.interactions.create({
    model: GEMINI_MODEL_ID,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: committeeReportJsonSchema,
    },
    generation_config: {
      thinking_level: 'medium',
    },
  });

  const rawJson = extractJsonText(interaction.output_text);
  const parsed = Stage2CommitteeReportSchema.parse(JSON.parse(rawJson));

  return {
    ...parsed,
    generatedAt: new Date().toISOString(),
    source: 'gemini',
  };
}

/**
 * API 키 없이도 즉시 교육과정위원회 심의 소견 및 학부모 안내문 초안을 생성하는 결정론적 생성기
 */
export function buildOfflineCommitteeReport(
  analysis: DemandAnalysisResult,
  activeScenario: BlockScenario,
  config: SimulationConfig
): CommitteeReport {
  const shortageDepts = analysis.departmentWorkloads.filter((d) => d.shortageHours > 0);
  const smallNames = analysis.smallClassSubjects
    .map((s) => `${s.subject.name}(${s.applicantCount}명)`)
    .join(', ');
  const blockRange = `${getBlockLabel(0)}~${getBlockLabel(config.blockCount - 1)}블록`;

  const committeeOpinion = [
    `${config.academicYear} ${config.gradeLabel} 선택과목 수요조사(총 ${analysis.totalStudents}명 참여)를 바탕으로 분반 상한 ${config.maxClassSize}명, 이동수업 ${config.blockCount}개 블록(${blockRange}) 체제로 편성 시뮬레이션을 실시하였습니다.`,
    `채택된 「${activeScenario.title}」 기준 총 ${activeScenario.placements.length}개 교내 분반이 편성되며, 전 학생 이분매칭 전수 검증 결과 수강 충돌 학생은 ${activeScenario.verification.conflictStudents}명(충돌률 ${activeScenario.verification.conflictRate}%), 동일 교과 동시수업 위반은 ${activeScenario.verification.teacherViolations.length}건으로 확인되었습니다.`,
    activeScenario.verification.conflictStudents === 0
      ? '모든 학생의 희망 선택과목 조합을 수용할 수 있어 교육과정위원회 원안 의결이 타당한 것으로 판단됩니다.'
      : `충돌이 발생한 ${activeScenario.verification.conflictStudents}명에 대해서는 수강 정정 기간 중 개별 진로·학업설계 상담을 통해 대체 과목 또는 온라인학교 연계를 지원할 예정입니다.`,
  ].join('\n\n');

  const smallClassMeasures =
    analysis.smallClassSubjects.length > 0
      ? `신청 인원 ${config.smallClassThreshold}명 미만 소인수 과목은 총 ${analysis.smallClassSubjects.length}개(${smallNames})로 집계되었습니다.\n` +
        `학생의 과목 선택권 보장과 교원 시수 효율화를 위해 해당 과목은 권역별 거점학교 공동교육과정, 시도교육청 온라인학교, 또는 주문형 강좌와 연계하여 개설을 추진하며, 학생별 신청 절차 및 이수 인정 기준을 사전 안내하고자 합니다.`
      : `신청 인원 ${config.smallClassThreshold}명 미만에 해당하는 소인수 과목이 없어 모든 희망 과목을 교내 정규 이동수업 분반으로 안정적으로 개설할 수 있습니다.`;

  const teacherSupplyRecommendations =
    shortageDepts.length > 0
      ? `교과별 기준 시수 대비 개설 시수 분석 결과, ${shortageDepts
          .map(
            (d) =>
              `${d.department} 교과 ${d.shortageHours}시간 부족(시간강사/기간제 약 ${d.recommendedInstructors}명 소요)`
          )
          .join(', ')}으로 나타났습니다.\n` +
        `총 부족 시수 ${analysis.totalShortageHours}시간 해소를 위해 시간강사 위촉, 교과 순회교사 배정 요청 또는 인접 학년 교원 시수 조정을 교육청과 협의하여 학기 개시 전 수급을 완료할 것을 권고합니다.`
      : `모든 교과군의 가용 교원 시수 범위 내에서 선택과목 개설 시수(총 ${analysis.totalRequiredHours}시간)를 충당할 수 있어 별도의 외부 시간강사 추가 채용 없이 안정적인 수업 운영이 가능합니다.`;

  const parentNoticeTitle = `[${config.schoolName}] ${config.academicYear} ${config.gradeLabel} 선택과목 개설 확정 및 이동수업 안내`;

  const parentNoticeBody = [
    `학부모님, 안녕하십니까?`,
    `항상 본교 고교학점제 교육과정 운영에 깊은 관심과 협조를 보내주셔서 감사드립니다.`,
    `지난 선택과목 수요조사(총 ${analysis.totalStudents}명 참여)와 교육과정위원회 심의를 거쳐 ${config.academicYear} ${config.gradeLabel} 개설 과목 및 이동수업 블록(${blockRange}) 편성이 확정되었습니다.`,
    analysis.smallClassSubjects.length > 0
      ? `아울러 신청 인원이 ${config.smallClassThreshold}명 미만인 일부 소인수 과목(${smallNames})은 학생들의 진로 맞춤형 학습권을 보장하기 위해 시도교육청 온라인학교 및 권역별 공동교육과정으로 연계 운영될 예정입니다.`
      : `수요조사에 포함된 모든 선택과목이 교내 정규 분반으로 개설되어 학생들이 희망한 교과목을 정상 이수할 수 있게 되었습니다.`,
    `학생 개별 이동수업 블록 배정 결과는 담임교사 및 학교 학사 시스템을 통해 별도 배부되며, 진로 변경이나 부득이한 사유로 과목 변경이 필요한 경우 아래 정정 기간 내에 신청해 주시기 바랍니다.`,
  ].join('\n\n');

  const parentNoticeSchedule = [
    '1. 학생별 확정 과목 및 이동수업 블록 확인: 추후 가정통신문 및 학교 알리미 공지 후 5일간',
    '2. 최종 수강 정정 신청 기간: 개학 전 1주일(담임교사 및 교육과정부 상담 필수)',
    '3. 공동교육과정·온라인학교 수강 신청: 시도교육청 공동교육과정 포털 별도 일정에 따라 개별 접수',
    '4. 문의처: 본교 교육과정부 (고교학점제 담당)',
  ].join('\n');

  return {
    committeeOpinion,
    smallClassMeasures,
    teacherSupplyRecommendations,
    parentNoticeTitle,
    parentNoticeBody,
    parentNoticeSchedule,
    generatedAt: new Date().toISOString(),
    source: 'offline',
  };
}
