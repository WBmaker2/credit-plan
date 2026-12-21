import type {
  BlockScenario,
  CommitteeReport,
  DemandAnalysisResult,
  FreeBlockDistributionReport,
  GraduationAuditReport,
  HwpxTemplateMode,
  MultiGradePoolReport,
  ScenarioKey,
  SimulationConfig,
  SubjectMeta,
  TeacherCapacity,
  TeacherProfile,
} from '../../../types/creditPlan';
import { getBlockLabel } from '../../../types/creditPlan';
import { deriveScenarioAnalysis } from '../../analyzer/scenarioMetrics';
import { escapeXml } from './contentHpf';

const PRINTABLE_WIDTH = 48190; // A4 59528 - left 5669 - right 5669

let nextId = 100;
function uid(): string {
  nextId += 1;
  return String(nextId);
}

function paragraph(
  text: string,
  opts?: { paraPr?: number; charPr?: number; pageBreak?: boolean; secPrXml?: string }
): string {
  const paraPr = opts?.paraPr ?? 0;
  const charPr = opts?.charPr ?? 0;
  const pageBreak = opts?.pageBreak ? '1' : '0';
  const secPr = opts?.secPrXml ?? '';

  return `<hp:p id="${uid()}" paraPrIDRef="${paraPr}" styleIDRef="0" pageBreak="${pageBreak}" columnBreak="0" merged="0">
  <hp:run charPrIDRef="${charPr}">${secPr}<hp:t>${escapeXml(text)}</hp:t></hp:run>
</hp:p>`;
}

function multiLineParagraphs(text: string, paraPr = 0, charPr = 0): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return paragraph('', { paraPr, charPr });
  return lines.map((line) => paragraph(line, { paraPr, charPr })).join('\n');
}

interface TableCellSpec {
  text: string;
  align?: 'left' | 'center';
}

function buildTableXml(
  headers: string[],
  rows: TableCellSpec[][],
  colWidthRatios: number[]
): string {
  const ratioSum = colWidthRatios.reduce((a, b) => a + b, 0);
  const colWidths = colWidthRatios.map((r) => Math.floor((PRINTABLE_WIDTH * r) / ratioSum));
  // Absorb rounding remainder into last column
  const usedWidth = colWidths.reduce((a, b) => a + b, 0);
  if (colWidths.length > 0) {
    colWidths[colWidths.length - 1] += PRINTABLE_WIDTH - usedWidth;
  }

  const rowCnt = rows.length + 1;
  const colCnt = headers.length;
  const tblId = uid();

  const headerCellsXml = headers
    .map((label, colIdx) => {
      const width = colWidths[colIdx] ?? 6000;
      return `<hp:tc name="" header="1" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="3">
      <hp:subList id="${uid()}" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
        ${paragraph(label, { paraPr: 4, charPr: 3 })}
      </hp:subList>
      <hp:cellAddr colAddr="${colIdx}" rowAddr="0"/>
      <hp:cellSpan colSpan="1" rowSpan="1"/>
      <hp:cellSz width="${width}" height="2400"/>
      <hp:cellMargin left="280" right="280" top="140" bottom="140"/>
    </hp:tc>`;
    })
    .join('\n');

  const bodyRowsXml = rows
    .map((row, rIdx) => {
      const cellsXml = row
        .map((cell, colIdx) => {
          const width = colWidths[colIdx] ?? 6000;
          const pPr = cell.align === 'left' ? 3 : 4;
          return `<hp:tc name="" header="0" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="2">
      <hp:subList id="${uid()}" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
        ${paragraph(cell.text, { paraPr: pPr, charPr: 4 })}
      </hp:subList>
      <hp:cellAddr colAddr="${colIdx}" rowAddr="${rIdx + 1}"/>
      <hp:cellSpan colSpan="1" rowSpan="1"/>
      <hp:cellSz width="${width}" height="2200"/>
      <hp:cellMargin left="280" right="280" top="120" bottom="120"/>
    </hp:tc>`;
        })
        .join('\n');
      return `<hp:tr>\n${cellsXml}\n</hp:tr>`;
    })
    .join('\n');

  return `<hp:p id="${uid()}" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
  <hp:run charPrIDRef="0">
    <hp:tbl id="${tblId}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${rowCnt}" colCnt="${colCnt}" cellSpacing="0" borderFillIDRef="2" noAdjust="0">
      <hp:sz width="${PRINTABLE_WIDTH}" widthRelTo="ABSOLUTE" height="${rowCnt * 2200}" heightRelTo="ABSOLUTE" protect="0"/>
      <hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>
      <hp:outMargin left="0" right="0" top="180" bottom="240"/>
      <hp:inMargin left="280" right="280" top="120" bottom="120"/>
      <hp:tr>
        ${headerCellsXml}
      </hp:tr>
      ${bodyRowsXml}
    </hp:tbl>
  </hp:run>
</hp:p>`;
}

export interface ReportSectionInput {
  analysis: DemandAnalysisResult;
  scenario: BlockScenario;
  allScenarios?: Record<ScenarioKey, BlockScenario>;
  subjects: SubjectMeta[];
  teacherCapacities?: TeacherCapacity[];
  teachers?: TeacherProfile[];
  report: CommitteeReport;
  config: SimulationConfig;
  templateMode?: HwpxTemplateMode;
  multiGradePool?: MultiGradePoolReport;
  graduationAudit?: GraduationAuditReport;
  freeBlockReport?: FreeBlockDistributionReport;
}

export function buildReportSectionXml(input: ReportSectionInput): string {
  nextId = 100;
  const {
    analysis: baseAnalysis,
    scenario,
    allScenarios,
    subjects,
    teacherCapacities,
    teachers = [],
    report,
    config,
    templateMode = config.hwpxTemplateMode ?? 'committee',
    multiGradePool,
    graduationAudit,
    freeBlockReport,
  } = input;

  // 채택된 시나리오의 실제 분반·공동교육과정 상태를 표 1~3에 100% 반영
  const fallbackCaps: TeacherCapacity[] =
    teacherCapacities ??
    baseAnalysis.departmentWorkloads.map((d) => ({
      department: d.department,
      teacherCount: d.teacherCount,
      standardHoursPerTeacher: d.standardHoursPerTeacher,
    }));
  const analysis = deriveScenarioAnalysis(baseAnalysis, scenario, subjects, fallbackCaps);

  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const teacherMap = new Map(teachers.map((t) => [t.id, t]));
  const todayStr = new Date().toLocaleDateString('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const secPrXml = `<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">
    <hp:pagePr landscape="WIDELY" width="59528" height="84188" gutterType="LEFT_ONLY">
      <hp:margin header="2835" footer="2835" gutter="0" left="5669" right="5669" top="5669" bottom="2835"/>
    </hp:pagePr>
  </hp:secPr>`;

  const totalTeacherViolationCount =
    scenario.verification.teacherViolations.length +
    scenario.verification.individualTeacherViolations.length +
    scenario.verification.teacherUnavailableViolations.length;
  const totalRoomCreditViolationCount =
    scenario.verification.roomViolations.length +
    scenario.verification.creditBlockViolations.length;

  // 1. 개요 및 총괄 통계 표
  const overviewRows: TableCellSpec[][] = [
    [
      { text: '대상 학교 / 학년', align: 'center' },
      { text: `${config.schoolName} ${config.academicYear} ${config.gradeLabel}`, align: 'left' },
      { text: '수요조사 참여 학생', align: 'center' },
      { text: `${analysis.totalStudents}명 (평균 ${analysis.avgChoicesPerStudent}과목)`, align: 'center' },
    ],
    [
      { text: '분반 상한 / 소인수 기준', align: 'center' },
      { text: `분반 최대 ${config.maxClassSize}명 / 소인수 ${config.smallClassThreshold}명 미만`, align: 'left' },
      { text: '이동수업 블록 수', align: 'center' },
      { text: `${config.blockCount}개 블록 (${getBlockLabel(0)}~${getBlockLabel(config.blockCount - 1)})`, align: 'center' },
    ],
    [
      { text: '채택 편성 시나리오', align: 'center' },
      { text: scenario.title, align: 'left' },
      { text: '총 개설 분반 / 시수', align: 'center' },
      { text: `${analysis.totalSections}분반 / 주 ${analysis.totalRequiredHours}시간`, align: 'center' },
    ],
    [
      { text: '전수 충돌 검증 결과', align: 'center' },
      {
        text: `충돌 ${scenario.verification.conflictStudents}명 (${scenario.verification.conflictRate}%), 정상 배정 ${scenario.verification.conflictFreeStudents}명`,
        align: 'left',
      },
      { text: '제약 점검(교사·교실·정원)', align: 'center' },
      {
        text: `교사위반 ${totalTeacherViolationCount}건 / 교실·학점 ${totalRoomCreditViolationCount}건 / 정원초과 ${scenario.verification.overCapacitySections.length}분반`,
        align: 'center',
      },
    ],
  ];

  // 2. 과목별 신청 인원·분반 수·소인수 여부 표 (채택 시나리오 기준)
  const subjectRows: TableCellSpec[][] = analysis.subjectSummaries.map((s) => {
    const statusLabel = s.isJointCurriculum
      ? '공동교육과정 전환'
      : s.isSmallClass
        ? '소인수(전환검토)'
        : '정규 개설';
    return [
      { text: s.subject.department, align: 'center' },
      { text: s.subject.name, align: 'left' },
      { text: s.subject.category, align: 'center' },
      { text: `${s.subject.credits}학점`, align: 'center' },
      { text: `${s.applicantCount}명`, align: 'center' },
      { text: `${s.effectiveSections}분반`, align: 'center' },
      { text: s.effectiveSections > 0 ? `${s.avgClassSize}명` : '-', align: 'center' },
      { text: statusLabel, align: 'center' },
    ];
  });

  // 3. 교과별 교원 시수 과부족 및 강사 소요 표 (채택 시나리오 기준)
  const teacherRows: TableCellSpec[][] = analysis.departmentWorkloads.map((d) => {
    const balanceText =
      d.balanceHours >= 0 ? `+${d.balanceHours}시간 (여유)` : `${d.balanceHours}시간 (부족)`;
    const instructorText =
      d.shortageHours > 0 ? `약 ${d.recommendedInstructors}명 (${d.shortageHours}시수)` : '추가 소요 없음';
    return [
      { text: d.department, align: 'center' },
      { text: `${d.teacherCount}명`, align: 'center' },
      { text: `${d.availableHours}시간`, align: 'center' },
      { text: `${d.totalSections}분반`, align: 'center' },
      { text: `${d.requiredHours}시간`, align: 'center' },
      { text: balanceText, align: 'center' },
      { text: instructorText, align: 'center' },
    ];
  });

  // 4. 최종 이동수업 블록 편성표 (담당교사 · 특별실 포함)
  const blockRows: TableCellSpec[][] = Array.from({ length: config.blockCount }, (_, b) => {
    const inBlock = scenario.placements
      .filter((p) => p.blockIndex === b)
      .sort((a, c) => a.subjectId.localeCompare(c.subjectId));
    const listText =
      inBlock.length > 0
        ? inBlock
            .map((p) => {
              const subj = subjectMap.get(p.subjectId);
              const name = subj?.name ?? p.subjectId;
              const load = scenario.verification.sectionLoads[p.sectionId] ?? 0;
              const tid =
                p.assignedTeacherId ?? scenario.verification.resolvedSectionTeachers[p.sectionId];
              const tName = tid ? (teacherMap.get(tid)?.name ?? tid) : '';
              const room = subj?.requiredRoomType;
              const metaParts = [
                `${p.sectionIndex}반/${load}명`,
                ...(tName ? [tName] : []),
                ...(room && room !== '일반교실' ? [room] : []),
              ];
              return `${name}(${metaParts.join('·')})`;
            })
            .join(', ')
        : '배정 분반 없음';

    const issues: string[] = [];
    for (const v of scenario.verification.teacherViolations.filter((x) => x.blockIndex === b)) {
      issues.push(`${v.department} 교사초과`);
    }
    for (const v of scenario.verification.individualTeacherViolations.filter((x) => x.blockIndex === b)) {
      issues.push(`${v.teacherName} 동시수업`);
    }
    for (const v of scenario.verification.teacherUnavailableViolations.filter((x) => x.blockIndex === b)) {
      issues.push(`${v.teacherName} 불가블록`);
    }
    for (const v of scenario.verification.roomViolations.filter((x) => x.blockIndex === b)) {
      issues.push(`${v.roomType} 초과`);
    }
    for (const v of scenario.verification.creditBlockViolations.filter((x) => x.blockIndex === b)) {
      issues.push(`${v.subjectName} 학점불일치`);
    }
    const status = issues.length === 0 ? '정상' : issues.join(', ');

    return [
      { text: `${getBlockLabel(b)}블록`, align: 'center' },
      { text: `${inBlock.length}분반`, align: 'center' },
      { text: listText, align: 'left' },
      { text: status, align: 'center' },
    ];
  });

  // 시나리오 A/B/C 의사결정 비교 요약 표 (allScenarios 제공 시)
  const scenarioComparisonRows: TableCellSpec[][] = allScenarios
    ? (['current', 'expand', 'joint'] as ScenarioKey[]).map((key) => {
        const sc = allScenarios[key];
        const scAnalysis = deriveScenarioAnalysis(baseAnalysis, sc, subjects, fallbackCaps);
        const tViol =
          sc.verification.teacherViolations.length +
          sc.verification.individualTeacherViolations.length +
          sc.verification.teacherUnavailableViolations.length;
        const rcViol =
          sc.verification.roomViolations.length + sc.verification.creditBlockViolations.length;
        const isAdopted = sc.key === scenario.key;
        return [
          { text: isAdopted ? `★ ${sc.title} (채택)` : sc.title, align: 'left' },
          { text: `${scAnalysis.totalSections}분반`, align: 'center' },
          { text: `${scAnalysis.totalRequiredHours}h`, align: 'center' },
          { text: `${sc.verification.conflictStudents}명 (${sc.verification.conflictRate}%)`, align: 'center' },
          { text: `교사 ${tViol} / 교실·학점 ${rcViol}`, align: 'center' },
          { text: `${sc.verification.overCapacitySections.length}반`, align: 'center' },
        ];
      })
    : [];

  // 행정안전부 표준 공문서 기안문 양식 (K-에듀파인 전자결재 첨부용)
  if (templateMode === 'draft') {
    const draftDate = new Date().toLocaleDateString('ko-KR', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    });
    const draftParts: string[] = [
      paragraph(config.schoolName, { paraPr: 1, charPr: 1, secPrXml }),
      paragraph(`수신  내부결재`, { paraPr: 0, charPr: 0 }),
      paragraph(`(경유)`, { paraPr: 0, charPr: 0 }),
      paragraph(
        `제목  ${config.academicYear} ${config.gradeLabel} 선택과목 개설 및 이동수업 블록 편성(안) 확정 보고`,
        { paraPr: 0, charPr: 2 }
      ),
      paragraph(
        `1. 관련: ${config.academicYear} ${config.schoolName} 고교학점제 교육과정 편성·운영 계획`,
        { paraPr: 5, charPr: 0 }
      ),
      paragraph(
        `2. ${config.gradeLabel} 선택과목 수요조사(참여 ${analysis.totalStudents}명) 결과를 토대로 「${scenario.title}」 기준 이동수업 편성(안)을 다음과 같이 확정·보고합니다.`,
        { paraPr: 5, charPr: 0 }
      ),
      paragraph(
        `가. 편성 총괄: 총 ${analysis.totalSections}분반(주 ${analysis.totalRequiredHours}시간), ${config.blockCount}개 블록(${getBlockLabel(0)}~${getBlockLabel(config.blockCount - 1)}), 수강 충돌 ${scenario.verification.conflictStudents}명(${scenario.verification.conflictRate}%)`,
        { paraPr: 6, charPr: 0 }
      ),
      paragraph(
        `1) 교원·교실·학점군 제약 점검: 교사 위반 ${totalTeacherViolationCount}건, 교실·학점군 위반 ${totalRoomCreditViolationCount}건, 정원 초과 ${scenario.verification.overCapacitySections.length}분반`,
        { paraPr: 7, charPr: 0 }
      ),
      ...(freeBlockReport
        ? [
            paragraph(
              `2) 학생 공강·홈베이스 수용 점검: 최대 공강 ${freeBlockReport.peakFreeCount}명(${getBlockLabel(freeBlockReport.peakBlockIndex)}블록) / 홈베이스 ${freeBlockReport.homebaseCapacity}석`,
              { paraPr: 7, charPr: 0 }
            ),
          ]
        : []),
      ...(graduationAudit
        ? [
            paragraph(
              `3) 2022 개정 192학점·필수이수학점 사전 점검: 적정 ${graduationAudit.compliantStudents}명(${graduationAudit.complianceRate}%), 지도 필요 ${graduationAudit.atRiskStudents}명`,
              { paraPr: 7, charPr: 0 }
            ),
          ]
        : []),
      paragraph(`나. 최종 이동수업 블록 편성 현황`, { paraPr: 6, charPr: 3 }),
      buildTableXml(
        ['블록', '분반 수', '편성 과목 (분반, 배정 인원)', '제약 점검'],
        blockRows,
        [11, 10, 61, 18]
      ),
      paragraph(`다. 교과별 교원 시수 과부족 및 수급 대책`, { paraPr: 6, charPr: 3 }),
      buildTableXml(
        ['교과', '교사 수', '가용 시수', '총 분반', '필요 시수', '시수 과부족', '강사 소요 권고'],
        teacherRows,
        [12, 10, 13, 11, 13, 19, 22]
      ),
      paragraph(`라. 소인수 과목 및 운영 소견`, { paraPr: 6, charPr: 3 }),
      multiLineParagraphs(report.committeeOpinion, 6, 0),
      multiLineParagraphs(report.smallClassMeasures, 6, 0),
      paragraph(
        `붙임  1. 과목별 신청 인원 및 분반 편성 현황 1부.`,
        { paraPr: 0, charPr: 0 }
      ),
      paragraph(
        `      2. 학생·학부모 수강신청 확정 안내 가정통신문(안) 1부.  끝.`,
        { paraPr: 0, charPr: 0 }
      ),
      paragraph(`${draftDate}`, { paraPr: 2, charPr: 5 }),
      paragraph(`${config.schoolName}장`, { paraPr: 1, charPr: 2 }),

      // 붙임 1: 과목별 분반 표 (페이지 나누기)
      paragraph(`[붙임 1] 과목별 신청 인원, 분반 수 및 소인수 판별 현황`, {
        paraPr: 0,
        charPr: 2,
        pageBreak: true,
      }),
      buildTableXml(
        ['교과', '과목명', '유형', '학점', '신청', '분반', '평균', '개설 구분'],
        subjectRows,
        [11, 22, 12, 8, 9, 9, 9, 20]
      ),

      // 붙임 2: 가정통신문 (페이지 나누기)
      paragraph('가 정 통 신 문', { paraPr: 1, charPr: 2, pageBreak: true }),
      paragraph(report.parentNoticeTitle, { paraPr: 1, charPr: 1 }),
      paragraph(`${config.schoolName} 교육과정부 | ${todayStr}`, { paraPr: 2, charPr: 5 }),
      multiLineParagraphs(report.parentNoticeBody, 0, 0),
      paragraph('■ 향후 일정 및 유의사항', { paraPr: 0, charPr: 2 }),
      multiLineParagraphs(report.parentNoticeSchedule, 0, 0),
      paragraph(`${todayStr}`, { paraPr: 1, charPr: 0 }),
      paragraph(`${config.schoolName}장`, { paraPr: 1, charPr: 2 }),
    ];

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head">
${draftParts.join('\n')}
</hs:sec>`;
  }

  // 기본 양식('committee'): 교육과정위원회 심의 보고서 + 통합 워크벤치 부록 + 가정통신문
  const extraWorkbenchParts: string[] = [];
  if (multiGradePool && multiGradePool.departments.length > 0) {
    extraWorkbenchParts.push(
      paragraph('6. 전 학년 통합 교원 시수 풀 및 공강·이수학점 사전 점검', {
        paraPr: 0,
        charPr: 2,
      }),
      buildTableXml(
        ['교과', '전체 교사', '1학년 공통', '현재 선택', '타학년 선택', '합산 시수', '전학년 과부족'],
        multiGradePool.departments.map((d) => [
          { text: d.department, align: 'center' },
          { text: `${d.schoolTotalTeachers}명`, align: 'center' },
          { text: `${d.grade1CommonHours}h`, align: 'center' },
          { text: `${d.currentGradeElectiveHours}h`, align: 'center' },
          { text: `${d.otherElectiveHours}h`, align: 'center' },
          { text: `${d.combinedRequiredHours}h`, align: 'center' },
          {
            text:
              d.combinedBalanceHours >= 0
                ? `+${d.combinedBalanceHours}h`
                : `${d.combinedBalanceHours}h(부족)`,
            align: 'center',
          },
        ]),
        [14, 12, 13, 13, 14, 14, 20]
      )
    );
  }
  if (freeBlockReport) {
    extraWorkbenchParts.push(
      paragraph(
        `• 학생 공강 분포(홈베이스 ${freeBlockReport.homebaseCapacity}석 기준): ${freeBlockReport.slots
          .map((s) => `${getBlockLabel(s.blockIndex)}블록 ${s.freeStudentCount}명`)
          .join(' / ')} (초과 블록 ${freeBlockReport.overflowBlocks.length}개)`,
        { paraPr: 0, charPr: 0 }
      )
    );
  }
  if (graduationAudit) {
    extraWorkbenchParts.push(
      paragraph(
        `• 2022 개정 192학점·교과군 필수이수 점검: 적정 ${graduationAudit.compliantStudents}명(${graduationAudit.complianceRate}%) / 사전 상담 권장 ${graduationAudit.atRiskStudents}명`,
        { paraPr: 0, charPr: 0 }
      )
    );
  }

  const parts: string[] = [
    paragraph(`${config.academicYear} 고교학점제 선택과목 개설 및 이동수업 편성 검토 보고서`, {
      paraPr: 1,
      charPr: 1,
      secPrXml,
    }),
    paragraph(`${config.schoolName} 교육과정부 | 작성일: ${todayStr}`, {
      paraPr: 2,
      charPr: 5,
    }),

    paragraph('1. 수요조사 개요 및 총괄 편성 현황', { paraPr: 0, charPr: 2 }),
    buildTableXml(
      ['항목', '내용', '항목', '내용'],
      overviewRows,
      [18, 32, 18, 32]
    ),

    paragraph('2. 과목별 신청 인원, 분반 수 및 소인수 판별 현황', { paraPr: 0, charPr: 2 }),
    buildTableXml(
      ['교과', '과목명', '유형', '학점', '신청', '분반', '평균', '개설 구분'],
      subjectRows,
      [11, 22, 12, 8, 9, 9, 9, 20]
    ),

    paragraph('3. 교과별 교원 시수 과부족 및 시간강사 소요 분석', { paraPr: 0, charPr: 2 }),
    buildTableXml(
      ['교과', '교사 수', '가용 시수', '총 분반', '필요 시수', '시수 과부족', '강사 소요 권고'],
      teacherRows,
      [12, 10, 13, 11, 13, 19, 22]
    ),

    paragraph('4. 최종 이동수업 블록 편성표 및 전수 충돌 검증 결과', { paraPr: 0, charPr: 2 }),
    buildTableXml(
      ['블록', '분반 수', '편성 과목 (분반/인원·담당교사·특별실)', '교사·교실·학점 점검'],
      blockRows,
      [11, 10, 61, 18]
    ),
    ...(scenarioComparisonRows.length > 0
      ? [
          paragraph('4-1. 3종 편성 시나리오 의사결정 비교 요약', { paraPr: 0, charPr: 3 }),
          buildTableXml(
            ['편성 시나리오', '총 분반', '필요 시수', '충돌 학생', '제약 위반', '정원초과'],
            scenarioComparisonRows,
            [33, 11, 11, 16, 18, 11]
          ),
        ]
      : []),

    paragraph('5. 교육과정위원회 심의 소견 및 운영 대책', { paraPr: 0, charPr: 2 }),
    paragraph('가. 종합 심의 소견', { paraPr: 0, charPr: 3 }),
    multiLineParagraphs(report.committeeOpinion, 0, 0),
    paragraph('나. 소인수 과목 공동교육과정·온라인학교 운영 대책', { paraPr: 0, charPr: 3 }),
    multiLineParagraphs(report.smallClassMeasures, 0, 0),
    paragraph('다. 교과별 교원 수급 및 시간강사 채용 권고', { paraPr: 0, charPr: 3 }),
    multiLineParagraphs(report.teacherSupplyRecommendations, 0, 0),
    ...extraWorkbenchParts,

    // 페이지 나누기 후 학부모·학생 수강신청 확정 안내문(가정통신문 형식)
    paragraph('가 정 통 신 문', { paraPr: 1, charPr: 2, pageBreak: true }),
    paragraph(report.parentNoticeTitle, { paraPr: 1, charPr: 1 }),
    paragraph(`${config.schoolName} 교육과정부 | ${todayStr}`, { paraPr: 2, charPr: 5 }),
    multiLineParagraphs(report.parentNoticeBody, 0, 0),
    paragraph('■ 확정 이동수업 블록별 개설 과목 안내', { paraPr: 0, charPr: 2 }),
    buildTableXml(
      ['블록', '분반 수', '개설 선택과목 목록', '비고'],
      blockRows.map((r) => [r[0], r[1], r[2], { text: '교내 정규 이동수업', align: 'center' }]),
      [11, 10, 61, 18]
    ),
    paragraph('■ 향후 일정 및 유의사항', { paraPr: 0, charPr: 2 }),
    multiLineParagraphs(report.parentNoticeSchedule, 0, 0),
    paragraph(`${todayStr}`, { paraPr: 1, charPr: 0 }),
    paragraph(`${config.schoolName}장`, { paraPr: 1, charPr: 2 }),
  ];

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head">
${parts.join('\n')}
</hs:sec>`;
}
