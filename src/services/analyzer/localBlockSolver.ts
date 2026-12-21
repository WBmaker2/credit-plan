import type {
  AnonymizedStudent,
  BlockScenario,
  DemandAnalysisResult,
  ScenarioKey,
  SectionPlacement,
  SimulationConfig,
  SubjectMeta,
  TeacherCapacity,
} from '../../types/creditPlan';
import { verifyBlockSchedule } from './conflictVerifier';

interface SolveSingleParams {
  subjects: SubjectMeta[];
  teacherCapacities: TeacherCapacity[];
  students: AnonymizedStudent[];
  sectionCounts: Map<string, number>;
  coMatrix: number[][];
  subjectIdxMap: Map<string, number>;
  blockCount: number;
  maxClassSize: number;
  jointSubjectIds: Set<string>;
}

/**
 * Computes fast objective score for a placement array:
 * prioritizes 0 student conflicts, then 0 teacher simultaneous violations,
 * then 0 over-capacity sections, then balanced load.
 */
function scoreSchedule(
  placements: SectionPlacement[],
  params: SolveSingleParams
): { score: number; conflicts: number; teacherViolations: number; overflow: number } {
  const report = verifyBlockSchedule({
    subjects: params.subjects,
    teacherCapacities: params.teacherCapacities,
    students: params.students,
    placements,
    blockCount: params.blockCount,
    maxClassSize: params.maxClassSize,
    jointSubjectIds: params.jointSubjectIds,
  });

  const overflow = report.overCapacitySections.reduce((s, o) => s + o.overflow, 0);
  const teacherViolationExcess = report.teacherViolations.reduce(
    (s, v) => s + (v.concurrentSections - v.teacherCount),
    0
  );

  // Small penalty for placing two sections of the same subject in the same block when blockCount >= sections
  const dupMap = new Map<string, number>();
  let sameSubjectSameBlock = 0;
  for (const p of placements) {
    const key = `${p.subjectId}::${p.blockIndex}`;
    const c = (dupMap.get(key) ?? 0) + 1;
    dupMap.set(key, c);
    if (c > 1) sameSubjectSameBlock++;
  }

  const score =
    report.conflictStudents * 100000 +
    teacherViolationExcess * 15000 +
    overflow * 400 +
    sameSubjectSameBlock * 150 +
    Math.round(report.loadStdDev * 10);

  return {
    score,
    conflicts: report.conflictStudents,
    teacherViolations: teacherViolationExcess,
    overflow,
  };
}

/**
 * DSATUR / Co-selection weighted greedy initialization
 */
function buildInitialPlacements(
  params: SolveSingleParams,
  seedOffset = 0
): SectionPlacement[] {
  const { subjects, teacherCapacities, sectionCounts, coMatrix, subjectIdxMap, blockCount } =
    params;

  const teacherLimit = new Map(teacherCapacities.map((t) => [t.department, t.teacherCount]));
  const placements: SectionPlacement[] = [];

  // Sort subjects: single-section subjects with highest total co-selection weight first,
  // then multi-section subjects descending by applicant weight
  const activeSubjects = subjects.filter(
    (s) => !params.jointSubjectIds.has(s.id) && (sectionCounts.get(s.id) ?? 0) > 0
  );

  const coWeight = new Map<string, number>();
  for (const s of activeSubjects) {
    const idx = subjectIdxMap.get(s.id);
    if (idx === undefined) {
      coWeight.set(s.id, 0);
      continue;
    }
    let sum = 0;
    for (let j = 0; j < coMatrix.length; j++) {
      if (j !== idx) sum += coMatrix[idx][j];
    }
    coWeight.set(s.id, sum);
  }

  activeSubjects.sort((a, b) => {
    const secA = sectionCounts.get(a.id) ?? 0;
    const secB = sectionCounts.get(b.id) ?? 0;
    if ((secA === 1) !== (secB === 1)) {
      return secA === 1 ? -1 : 1;
    }
    return (coWeight.get(b.id) ?? 0) - (coWeight.get(a.id) ?? 0);
  });

  // Track department count per block & subjects placed per block
  const deptLoad = new Map<string, number[]>();
  const blockSubjects: string[][] = Array.from({ length: blockCount }, () => []);

  for (const subj of activeSubjects) {
    const k = sectionCounts.get(subj.id) ?? 0;
    const idxA = subjectIdxMap.get(subj.id);
    const usedForThisSubject = new Set<number>();

    for (let sec = 1; sec <= k; sec++) {
      let bestBlock = 0;
      let bestPenalty = Number.POSITIVE_INFINITY;

      for (let offset = 0; offset < blockCount; offset++) {
        const b = (offset + seedOffset + sec - 1) % blockCount;
        let penalty = 0;

        // Avoid putting 2 sections of same subject in same block if unused blocks exist
        if (usedForThisSubject.has(b)) {
          penalty += 50000;
        }

        // Teacher simultaneous capacity constraint
        const deptArr = deptLoad.get(subj.department) ?? new Array<number>(blockCount).fill(0);
        const tLimit = teacherLimit.get(subj.department) ?? 1;
        if (deptArr[b] + 1 > tLimit) {
          penalty += 25000 * (deptArr[b] + 1 - tLimit);
        }

        // Co-selection conflict penalty against subjects already in block b
        if (idxA !== undefined) {
          for (const otherId of blockSubjects[b]) {
            if (otherId === subj.id) continue;
            const idxB = subjectIdxMap.get(otherId);
            if (idxB !== undefined) {
              const pairCount = coMatrix[idxA][idxB];
              const otherSec = sectionCounts.get(otherId) ?? 1;
              // Single-section pairs colliding in the same block are catastrophic
              const riskMultiplier = k === 1 && otherSec === 1 ? 12 : k === 1 || otherSec === 1 ? 4 : 1;
              penalty += pairCount * riskMultiplier;
            }
          }
        }

        // Slight balance preference across blocks
        penalty += blockSubjects[b].length * 3;

        if (penalty < bestPenalty) {
          bestPenalty = penalty;
          bestBlock = b;
        }
      }

      placements.push({
        sectionId: `${subj.id}-${sec}`,
        subjectId: subj.id,
        sectionIndex: sec,
        blockIndex: bestBlock,
      });
      usedForThisSubject.add(bestBlock);
      blockSubjects[bestBlock].push(subj.id);
      const arr = deptLoad.get(subj.department) ?? new Array<number>(blockCount).fill(0);
      arr[bestBlock] += 1;
      deptLoad.set(subj.department, arr);
    }
  }

  return placements;
}

/**
 * Local search (1-move & 2-swap) directly optimizing verified conflict + teacher + capacity score.
 */
function optimizePlacementsOffline(params: SolveSingleParams): SectionPlacement[] {
  let globalBest: SectionPlacement[] = [];
  let globalBestScore = Number.POSITIVE_INFINITY;

  const restarts = Math.min(3, Math.max(1, params.blockCount));

  for (let r = 0; r < restarts; r++) {
    let current = buildInitialPlacements(params, r);
    let currentEval = scoreSchedule(current, params);

    if (currentEval.score < globalBestScore) {
      globalBestScore = currentEval.score;
      globalBest = current.map((p) => ({ ...p }));
    }

    // Early exit if already perfect
    if (
      currentEval.conflicts === 0 &&
      currentEval.teacherViolations === 0 &&
      currentEval.overflow === 0
    ) {
      return current;
    }

    // Hill-climbing 1-move passes
    for (let pass = 0; pass < 4; pass++) {
      let improved = false;
      for (let i = 0; i < current.length; i++) {
        const origBlock = current[i].blockIndex;
        let bestLocalBlock = origBlock;
        let bestLocalScore = currentEval.score;

        for (let b = 0; b < params.blockCount; b++) {
          if (b === origBlock) continue;
          current[i].blockIndex = b;
          const ev = scoreSchedule(current, params);
          if (ev.score < bestLocalScore) {
            bestLocalScore = ev.score;
            bestLocalBlock = b;
            currentEval = ev;
            improved = true;
          }
        }
        current[i].blockIndex = bestLocalBlock;
      }

      // If still has conflicts or teacher violations, try 2-swaps on conflicting/bottleneck sections
      if (currentEval.conflicts > 0 || currentEval.teacherViolations > 0) {
        const maxSwapChecks = Math.min(current.length, 28);
        for (let i = 0; i < maxSwapChecks; i++) {
          for (let j = i + 1; j < maxSwapChecks; j++) {
            if (current[i].blockIndex === current[j].blockIndex) continue;
            const bi = current[i].blockIndex;
            const bj = current[j].blockIndex;
            current[i].blockIndex = bj;
            current[j].blockIndex = bi;
            const ev = scoreSchedule(current, params);
            if (ev.score < currentEval.score) {
              currentEval = ev;
              improved = true;
            } else {
              current[i].blockIndex = bi;
              current[j].blockIndex = bj;
            }
          }
        }
      }

      if (currentEval.score < globalBestScore) {
        globalBestScore = currentEval.score;
        globalBest = current.map((p) => ({ ...p }));
      }

      if (!improved) break;
      if (
        currentEval.conflicts === 0 &&
        currentEval.teacherViolations === 0 &&
        currentEval.overflow === 0
      ) {
        return globalBest;
      }
    }
  }

  return globalBest;
}

/**
 * 오프라인 휴리스틱 블록 솔버 (localBlockSolver.ts)
 * API 키 없이도 3종 의사결정 시나리오(현행 최소충돌 / 핵심과목 +1분반 / 소인수 공동교육과정 전환)를 즉시 산출합니다.
 */
export function solveAllScenariosOffline(
  subjects: SubjectMeta[],
  teacherCapacities: TeacherCapacity[],
  students: AnonymizedStudent[],
  analysis: DemandAnalysisResult,
  config: SimulationConfig
): Record<ScenarioKey, BlockScenario> {
  const subjectIdxMap = new Map<string, number>();
  analysis.coSelectionMatrix.subjectIds.forEach((id, idx) => subjectIdxMap.set(id, idx));
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  // --- Scenario A: 현행 분반 수 고정 최소 충돌안 ---
  const currentCounts = new Map<string, number>();
  const currentJoint = new Set<string>();
  for (const s of analysis.subjectSummaries) {
    if (s.isJointCurriculum) {
      currentJoint.add(s.subject.id);
      currentCounts.set(s.subject.id, 0);
    } else {
      currentCounts.set(s.subject.id, s.effectiveSections);
    }
  }

  const placementsCurrent = optimizePlacementsOffline({
    subjects,
    teacherCapacities,
    students,
    sectionCounts: currentCounts,
    coMatrix: analysis.coSelectionMatrix.matrix,
    subjectIdxMap,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: currentJoint,
  });

  const verificationCurrent = verifyBlockSchedule({
    subjects,
    teacherCapacities,
    students,
    placements: placementsCurrent,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: currentJoint,
  });

  // --- Scenario B: 병목 핵심 과목 1~2개 분반 +1 증설안 ---
  const expandCounts = new Map(currentCounts);
  const expandedSubjects: { subjectId: string; subjectName: string; addedSections: number }[] = [];

  // Choose top 1~2 bottleneck subjects from Scenario A, or top high-co-selection single-section / high-load subjects
  const candidateIds: string[] = [];
  for (const b of verificationCurrent.bottleneckSubjects) {
    if (!currentJoint.has(b.subjectId) && (expandCounts.get(b.subjectId) ?? 0) > 0) {
      candidateIds.push(b.subjectId);
    }
    if (candidateIds.length >= 2) break;
  }

  if (candidateIds.length < 2) {
    // Add over-capacity or tightest avgClassSize subjects
    const tightSubjects = [...analysis.subjectSummaries]
      .filter(
        (s) =>
          !currentJoint.has(s.subject.id) &&
          s.effectiveSections > 0 &&
          !candidateIds.includes(s.subject.id)
      )
      .sort((a, b) => b.avgClassSize - a.avgClassSize);
    for (const ts of tightSubjects) {
      candidateIds.push(ts.subject.id);
      if (candidateIds.length >= 2) break;
    }
  }

  for (const id of candidateIds.slice(0, 2)) {
    const prev = expandCounts.get(id) ?? 1;
    expandCounts.set(id, prev + 1);
    expandedSubjects.push({
      subjectId: id,
      subjectName: subjectMap.get(id)?.name ?? id,
      addedSections: 1,
    });
  }

  const placementsExpand = optimizePlacementsOffline({
    subjects,
    teacherCapacities,
    students,
    sectionCounts: expandCounts,
    coMatrix: analysis.coSelectionMatrix.matrix,
    subjectIdxMap,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: currentJoint,
  });

  const verificationExpand = verifyBlockSchedule({
    subjects,
    teacherCapacities,
    students,
    placements: placementsExpand,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: currentJoint,
  });

  // --- Scenario C: 소인수 과목(N < smallClassThreshold) 공동교육과정 전환안 ---
  const jointCounts = new Map(currentCounts);
  const jointSetC = new Set(currentJoint);
  const jointSubjectsList: { subjectId: string; subjectName: string }[] = [];

  for (const s of analysis.subjectSummaries) {
    if (s.isSmallClass || s.isJointCurriculum) {
      jointSetC.add(s.subject.id);
      jointCounts.set(s.subject.id, 0);
      jointSubjectsList.push({
        subjectId: s.subject.id,
        subjectName: s.subject.name,
      });
    }
  }

  const placementsJoint = optimizePlacementsOffline({
    subjects,
    teacherCapacities,
    students,
    sectionCounts: jointCounts,
    coMatrix: analysis.coSelectionMatrix.matrix,
    subjectIdxMap,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: jointSetC,
  });

  const verificationJoint = verifyBlockSchedule({
    subjects,
    teacherCapacities,
    students,
    placements: placementsJoint,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: jointSetC,
  });

  const expandLabel =
    expandedSubjects.length > 0
      ? expandedSubjects.map((e) => `${e.subjectName}(+1)`).join(', ')
      : '증설 대상 없음';

  const jointLabel =
    jointSubjectsList.length > 0
      ? jointSubjectsList.map((j) => j.subjectName).join(', ')
      : '소인수 과목 없음';

  return {
    current: {
      key: 'current',
      title: '시나리오 A · 현행 분반 최소충돌',
      subtitle: '현재 분반 수 고정',
      description: `현재 설정된 분반 수(${Array.from(currentCounts.values()).reduce((a, b) => a + b, 0)}개 분반)를 유지하면서 공선택 충돌과 교사 동시수업 위반을 최소화한 배치안입니다.`,
      placements: placementsCurrent,
      expandedSubjects: [],
      jointSubjects: Array.from(currentJoint).map((id) => ({
        subjectId: id,
        subjectName: subjectMap.get(id)?.name ?? id,
      })),
      source: 'offline',
      rationale: `오프라인 그래프 채색 및 1-이동/2-스왑 국소 탐색을 통해 충돌 ${verificationCurrent.conflictStudents}명, 교사 동시수업 위반 ${verificationCurrent.teacherViolations.length}건으로 최적화했습니다.`,
      verification: verificationCurrent,
    },
    expand: {
      key: 'expand',
      title: '시나리오 B · 핵심과목 +1분반 증설',
      subtitle: expandLabel,
      description: `병목 또는 과밀 상위 과목(${expandLabel})에 분반을 +1 증설하여 학생 이동 여유도를 극대화한 배치안입니다.`,
      placements: placementsExpand,
      expandedSubjects,
      jointSubjects: Array.from(currentJoint).map((id) => ({
        subjectId: id,
        subjectName: subjectMap.get(id)?.name ?? id,
      })),
      source: 'offline',
      rationale: `${expandLabel} 분반 증설을 적용해 충돌 ${verificationExpand.conflictStudents}명, 정원 초과 분반 ${verificationExpand.overCapacitySections.length}개로 개선했습니다.`,
      verification: verificationExpand,
    },
    joint: {
      key: 'joint',
      title: '시나리오 C · 소인수 공동교육과정 전환',
      subtitle: `${config.smallClassThreshold}명 미만 분리`,
      description: `${config.smallClassThreshold}명 미만 소인수 과목(${jointLabel})을 온라인학교·공동교육과정으로 전환하고 교내 시수를 집중한 배치안입니다.`,
      placements: placementsJoint,
      expandedSubjects: [],
      jointSubjects: jointSubjectsList,
      source: 'offline',
      rationale: `소인수 ${jointSubjectsList.length}개 과목을 공동교육과정으로 전환하여 교내 이동수업 블록 복잡도를 낮추고 충돌 ${verificationJoint.conflictStudents}명을 달성했습니다.`,
      verification: verificationJoint,
    },
  };
}
