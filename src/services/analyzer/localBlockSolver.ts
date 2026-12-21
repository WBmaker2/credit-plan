import type {
  AnonymizedStudent,
  BlockScenario,
  DemandAnalysisResult,
  RoomCapacity,
  ScenarioKey,
  SectionPlacement,
  SimulationConfig,
  SubjectMeta,
  TeacherCapacity,
  TeacherProfile,
} from '../../types/creditPlan';
import { verifyBlockSchedule } from './conflictVerifier';

export type OfflineSolverMode = 'fast' | 'deep';

export interface OfflineSolveOptions {
  teachers?: TeacherProfile[];
  /** 핀 고정(locked)된 분반 목록: 재최적화 시 블록 위치와 수동 배정 교사를 보존 */
  lockedPlacements?: SectionPlacement[];
  /** 'fast'(기본, 실시간 슬라이더용) | 'deep'(Simulated Annealing + Tabu 심층 메타휴리스틱) */
  mode?: OfflineSolverMode;
  /** 진행률 콜백 (Web Worker 스트리밍용) */
  onProgress?: (percent: number, stageLabel: string) => void;
}

interface SolveSingleParams {
  subjects: SubjectMeta[];
  teacherCapacities: TeacherCapacity[];
  teachers: TeacherProfile[];
  students: AnonymizedStudent[];
  sectionCounts: Map<string, number>;
  coMatrix: number[][];
  subjectIdxMap: Map<string, number>;
  blockCount: number;
  maxClassSize: number;
  jointSubjectIds: Set<string>;
  blockAllowedCredits?: Record<number, number[]>;
  roomCapacities?: RoomCapacity[];
  homebaseCapacity?: number;
  optimizeHomebaseOverflow?: boolean;
  lockedBySectionId: Map<string, SectionPlacement>;
  mode: OfflineSolverMode;
}

/** 결정론적 경량 PRNG (Mulberry32) — SA 재현성 보장 */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes fast objective score for a placement array:
 * prioritizes 0 student conflicts, then 0 individual/dept teacher violations,
 * then 0 credit-block & room violations, then 0 over-capacity sections, then balanced load.
 */
export function computeScheduleObjectiveScore(
  placements: SectionPlacement[],
  params: SolveSingleParams
): {
  score: number;
  conflicts: number;
  teacherViolations: number;
  creditRoomViolations: number;
  overflow: number;
} {
  const report = verifyBlockSchedule({
    subjects: params.subjects,
    teacherCapacities: params.teacherCapacities,
    teachers: params.teachers,
    students: params.students,
    placements,
    blockCount: params.blockCount,
    maxClassSize: params.maxClassSize,
    jointSubjectIds: params.jointSubjectIds,
    blockAllowedCredits: params.blockAllowedCredits,
    roomCapacities: params.roomCapacities,
    fastEval: true,
  });

  const overflow = report.overCapacitySections.reduce((s, o) => s + o.overflow, 0);
  const deptViolationExcess = report.teacherViolations.reduce(
    (s, v) => s + (v.concurrentSections - v.teacherCount),
    0
  );
  const indViolationExcess = report.individualTeacherViolations.reduce(
    (s, v) => s + (v.concurrentSections - 1),
    0
  );
  const unavailViolationCount = report.teacherUnavailableViolations.length;
  const teacherOverloadExcess = report.teacherOverloadViolations.reduce(
    (s, v) => s + v.excessHours,
    0
  );
  const roomViolationExcess = report.roomViolations.reduce(
    (s, v) => s + (v.usedRooms - v.capacity),
    0
  );
  const creditViolationCount = report.creditBlockViolations.length;

  // 홈베이스 공강 수용 초과 페널티 (옵션 활성화 시)
  let homebaseOverflowTotal = 0;
  if (params.optimizeHomebaseOverflow) {
    const cap = Math.max(10, params.homebaseCapacity ?? 90);
    const assignedByBlock = new Array<number>(params.blockCount).fill(0);
    for (const st of report.studentAssignments) {
      for (let b = 0; b < params.blockCount; b++) {
        if (st.blockAssignments[b]) assignedByBlock[b] += 1;
      }
    }
    for (let b = 0; b < params.blockCount; b++) {
      const freeCount = report.studentAssignments.length - assignedByBlock[b];
      if (freeCount > cap) {
        homebaseOverflowTotal += freeCount - cap;
      }
    }
  }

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
    indViolationExcess * 25000 +
    unavailViolationCount * 20000 +
    deptViolationExcess * 15000 +
    creditViolationCount * 12000 +
    roomViolationExcess * 8000 +
    teacherOverloadExcess * 2500 +
    homebaseOverflowTotal * 600 +
    overflow * 400 +
    sameSubjectSameBlock * 150 +
    Math.round(report.loadStdDev * 10);

  return {
    score,
    conflicts: report.conflictStudents,
    teacherViolations: deptViolationExcess + indViolationExcess + unavailViolationCount,
    creditRoomViolations: creditViolationCount + roomViolationExcess + homebaseOverflowTotal,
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
  const {
    subjects,
    teacherCapacities,
    teachers,
    sectionCounts,
    coMatrix,
    subjectIdxMap,
    blockCount,
    blockAllowedCredits,
    roomCapacities,
    lockedBySectionId,
  } = params;

  const teacherLimit = new Map(teacherCapacities.map((t) => [t.department, t.teacherCount]));
  const roomCapMap = new Map((roomCapacities ?? []).map((r) => [r.roomType, r.count]));
  const eligibleTeachersBySubj = new Map<string, TeacherProfile[]>();
  for (const t of teachers) {
    for (const sid of t.subjectIds) {
      const list = eligibleTeachersBySubj.get(sid) ?? [];
      list.push(t);
      eligibleTeachersBySubj.set(sid, list);
    }
  }

  const placements: SectionPlacement[] = [];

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

  const deptLoad = new Map<string, number[]>();
  const roomLoad = new Map<string, number[]>();
  const soloTeacherBusy = new Map<string, number[]>();
  const blockSubjects: string[][] = Array.from({ length: blockCount }, () => []);
  const usedBlocksBySubject = new Map<string, Set<number>>();

  const recordPlacement = (
    subj: SubjectMeta,
    sec: number,
    blockIdx: number,
    locked?: boolean,
    assignedTeacherId?: string
  ) => {
    const sectionId = `${subj.id}-${sec}`;
    placements.push({
      sectionId,
      subjectId: subj.id,
      sectionIndex: sec,
      blockIndex: blockIdx,
      locked: locked || undefined,
      assignedTeacherId,
    });
    const used = usedBlocksBySubject.get(subj.id) ?? new Set<number>();
    used.add(blockIdx);
    usedBlocksBySubject.set(subj.id, used);

    blockSubjects[blockIdx].push(subj.id);

    const dArr = deptLoad.get(subj.department) ?? new Array<number>(blockCount).fill(0);
    dArr[blockIdx] += 1;
    deptLoad.set(subj.department, dArr);

    const roomType = subj.requiredRoomType || '일반교실';
    const rArr = roomLoad.get(roomType) ?? new Array<number>(blockCount).fill(0);
    rArr[blockIdx] += 1;
    roomLoad.set(roomType, rArr);

    const elig = eligibleTeachersBySubj.get(subj.id) ?? [];
    if (assignedTeacherId) {
      const tArr = soloTeacherBusy.get(assignedTeacherId) ?? new Array<number>(blockCount).fill(0);
      tArr[blockIdx] += 1;
      soloTeacherBusy.set(assignedTeacherId, tArr);
    } else if (elig.length === 1) {
      const tArr = soloTeacherBusy.get(elig[0].id) ?? new Array<number>(blockCount).fill(0);
      tArr[blockIdx] += 1;
      soloTeacherBusy.set(elig[0].id, tArr);
    }
  };

  // Pass 0: 핀 고정(locked) 분반 우선 배치
  for (const subj of activeSubjects) {
    const k = sectionCounts.get(subj.id) ?? 0;
    for (let sec = 1; sec <= k; sec++) {
      const sectionId = `${subj.id}-${sec}`;
      const lockedItem = lockedBySectionId.get(sectionId);
      if (lockedItem) {
        const clamped = Math.max(0, Math.min(blockCount - 1, lockedItem.blockIndex));
        recordPlacement(subj, sec, clamped, true, lockedItem.assignedTeacherId);
      }
    }
  }

  // Pass 1: 미고정 분반 배치
  for (const subj of activeSubjects) {
    const k = sectionCounts.get(subj.id) ?? 0;
    const idxA = subjectIdxMap.get(subj.id);
    const roomType = subj.requiredRoomType || '일반교실';
    const roomCap = roomCapMap.get(roomType);
    const elig = eligibleTeachersBySubj.get(subj.id) ?? [];
    const soloTeacher = elig.length === 1 ? elig[0] : undefined;
    const soloTeacherId = soloTeacher?.id;

    for (let sec = 1; sec <= k; sec++) {
      const sectionId = `${subj.id}-${sec}`;
      if (lockedBySectionId.has(sectionId)) continue;

      const usedForThisSubject = usedBlocksBySubject.get(subj.id) ?? new Set<number>();
      let bestBlock = 0;
      let bestPenalty = Number.POSITIVE_INFINITY;

      for (let offset = 0; offset < blockCount; offset++) {
        const b = (offset + seedOffset + sec - 1) % blockCount;
        let penalty = 0;

        if (usedForThisSubject.has(b)) {
          penalty += 50000;
        }

        const allowedCredits = blockAllowedCredits?.[b];
        if (allowedCredits && allowedCredits.length > 0 && !allowedCredits.includes(subj.credits)) {
          penalty += 40000;
        }

        if (soloTeacherId) {
          const busy = soloTeacherBusy.get(soloTeacherId)?.[b] ?? 0;
          if (busy > 0) {
            penalty += 35000 * busy;
          }
          if (soloTeacher?.unavailableBlocks?.includes(b)) {
            penalty += 32000;
          }
        } else if (elig.length > 0 && elig.every((t) => t.unavailableBlocks?.includes(b))) {
          penalty += 30000;
        }

        const deptArr = deptLoad.get(subj.department) ?? new Array<number>(blockCount).fill(0);
        const tLimit = teacherLimit.get(subj.department) ?? 1;
        if (deptArr[b] + 1 > tLimit) {
          penalty += 25000 * (deptArr[b] + 1 - tLimit);
        }

        if (roomCap !== undefined) {
          const rUsed = roomLoad.get(roomType)?.[b] ?? 0;
          if (rUsed + 1 > roomCap) {
            penalty += 15000 * (rUsed + 1 - roomCap);
          }
        }

        if (idxA !== undefined) {
          for (const otherId of blockSubjects[b]) {
            if (otherId === subj.id) continue;
            const idxB = subjectIdxMap.get(otherId);
            if (idxB !== undefined) {
              const pairCount = coMatrix[idxA][idxB];
              const otherSec = sectionCounts.get(otherId) ?? 1;
              const riskMultiplier =
                k === 1 && otherSec === 1 ? 12 : k === 1 || otherSec === 1 ? 4 : 1;
              penalty += pairCount * riskMultiplier;
            }
          }
        }

        penalty += blockSubjects[b].length * 3;

        if (penalty < bestPenalty) {
          bestPenalty = penalty;
          bestBlock = b;
        }
      }

      recordPlacement(subj, sec, bestBlock);
    }
  }

  return placements;
}

/**
 * Simulated Annealing + Tabu List 메타휴리스틱 탐색기
 * - Hill-climbing으로 빠진 지역 최적해(Local Optimum)를 확률적 수용과 Tabu 억제로 탈출합니다.
 * - locked(핀 고정) 분반은 절대 이동하지 않습니다.
 */
function runSimulatedAnnealingTabu(
  initial: SectionPlacement[],
  params: SolveSingleParams,
  seed: number,
  iterations: number
): SectionPlacement[] {
  const unlockedIndices: number[] = [];
  initial.forEach((p, idx) => {
    if (!p.locked) unlockedIndices.push(idx);
  });
  if (unlockedIndices.length === 0 || params.blockCount <= 1) {
    return initial.map((p) => ({ ...p }));
  }

  const rng = mulberry32(seed);
  const current = initial.map((p) => ({ ...p }));
  let currentEval = computeScheduleObjectiveScore(current, params);
  let best = current.map((p) => ({ ...p }));
  let bestScore = currentEval.score;

  // Tabu tenure map: "idx::block" -> expiration iteration
  const tabuMap = new Map<string, number>();
  const tabuTenure = Math.max(5, Math.min(18, Math.floor(unlockedIndices.length / 2)));

  let temp = 120000;
  const coolingRate = Math.pow(350 / temp, 1 / Math.max(1, iterations));

  for (let iter = 0; iter < iterations; iter++) {
    if (
      currentEval.conflicts === 0 &&
      currentEval.teacherViolations === 0 &&
      currentEval.creditRoomViolations === 0 &&
      currentEval.overflow === 0
    ) {
      return best;
    }

    const doSwap = unlockedIndices.length >= 2 && rng() < 0.35;

    if (doSwap) {
      const aPos = Math.floor(rng() * unlockedIndices.length);
      let bPos = Math.floor(rng() * unlockedIndices.length);
      if (bPos === aPos) bPos = (aPos + 1) % unlockedIndices.length;
      const i = unlockedIndices[aPos];
      const j = unlockedIndices[bPos];
      const bi = current[i].blockIndex;
      const bj = current[j].blockIndex;
      if (bi === bj) {
        temp *= coolingRate;
        continue;
      }

      const key1 = `${i}::${bj}`;
      const key2 = `${j}::${bi}`;
      const isTabu = (tabuMap.get(key1) ?? -1) > iter || (tabuMap.get(key2) ?? -1) > iter;

      current[i].blockIndex = bj;
      current[j].blockIndex = bi;
      const ev = computeScheduleObjectiveScore(current, params);
      const delta = ev.score - currentEval.score;

      // Aspiration criterion: 전역 최적해 갱신 시 Tabu 무시하고 무조건 수용
      const accept =
        ev.score < bestScore ||
        (!isTabu && (delta <= 0 || rng() < Math.exp(-delta / Math.max(1, temp))));

      if (accept) {
        currentEval = ev;
        tabuMap.set(`${i}::${bi}`, iter + tabuTenure);
        tabuMap.set(`${j}::${bj}`, iter + tabuTenure);
        if (ev.score < bestScore) {
          bestScore = ev.score;
          best = current.map((p) => ({ ...p }));
        }
      } else {
        current[i].blockIndex = bi;
        current[j].blockIndex = bj;
      }
    } else {
      const i = unlockedIndices[Math.floor(rng() * unlockedIndices.length)];
      const origBlock = current[i].blockIndex;
      let nextBlock = Math.floor(rng() * (params.blockCount - 1));
      if (nextBlock >= origBlock) nextBlock += 1;

      const key = `${i}::${nextBlock}`;
      const isTabu = (tabuMap.get(key) ?? -1) > iter;

      current[i].blockIndex = nextBlock;
      const ev = computeScheduleObjectiveScore(current, params);
      const delta = ev.score - currentEval.score;

      const accept =
        ev.score < bestScore ||
        (!isTabu && (delta <= 0 || rng() < Math.exp(-delta / Math.max(1, temp))));

      if (accept) {
        currentEval = ev;
        tabuMap.set(`${i}::${origBlock}`, iter + tabuTenure);
        if (ev.score < bestScore) {
          bestScore = ev.score;
          best = current.map((p) => ({ ...p }));
        }
      } else {
        current[i].blockIndex = origBlock;
      }
    }

    temp *= coolingRate;
  }

  return best;
}

/**
 * Local search (1-move & 2-swap) + Simulated Annealing & Tabu List metaheuristic polish
 */
function optimizePlacementsOffline(params: SolveSingleParams): SectionPlacement[] {
  let globalBest: SectionPlacement[] = [];
  let globalBestScore = Number.POSITIVE_INFINITY;

  const isDeep = params.mode === 'deep';
  const restarts = isDeep
    ? Math.min(4, Math.max(2, params.blockCount))
    : Math.min(2, Math.max(1, params.blockCount));

  for (let r = 0; r < restarts; r++) {
    let current = buildInitialPlacements(params, r);
    let currentEval = computeScheduleObjectiveScore(current, params);

    if (currentEval.score < globalBestScore) {
      globalBestScore = currentEval.score;
      globalBest = current.map((p) => ({ ...p }));
    }

    if (
      currentEval.conflicts === 0 &&
      currentEval.teacherViolations === 0 &&
      currentEval.creditRoomViolations === 0 &&
      currentEval.overflow === 0
    ) {
      return current;
    }

    const maxPasses = isDeep ? 5 : 2;
    for (let pass = 0; pass < maxPasses; pass++) {
      let improved = false;
      for (let i = 0; i < current.length; i++) {
        if (current[i].locked) continue;

        const origBlock = current[i].blockIndex;
        let bestLocalBlock = origBlock;
        let bestLocalScore = currentEval.score;

        for (let b = 0; b < params.blockCount; b++) {
          if (b === origBlock) continue;
          current[i].blockIndex = b;
          const ev = computeScheduleObjectiveScore(current, params);
          if (ev.score < bestLocalScore) {
            bestLocalScore = ev.score;
            bestLocalBlock = b;
            currentEval = ev;
            improved = true;
          }
        }
        current[i].blockIndex = bestLocalBlock;
      }

      if (
        currentEval.conflicts > 0 ||
        currentEval.teacherViolations > 0 ||
        currentEval.creditRoomViolations > 0
      ) {
        const maxSwapChecks = Math.min(current.length, isDeep ? 24 : 14);
        for (let i = 0; i < maxSwapChecks; i++) {
          if (current[i].locked) continue;
          for (let j = i + 1; j < maxSwapChecks; j++) {
            if (current[j].locked) continue;
            if (current[i].blockIndex === current[j].blockIndex) continue;
            const bi = current[i].blockIndex;
            const bj = current[j].blockIndex;
            current[i].blockIndex = bj;
            current[j].blockIndex = bi;
            const ev = computeScheduleObjectiveScore(current, params);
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
        currentEval.creditRoomViolations === 0 &&
        currentEval.overflow === 0
      ) {
        return globalBest;
      }
    }

    // 지역 최적해에 갇혀 아직 충돌/위반이 남았을 때 SA + Tabu 메타휴리스틱 탈출 탐색
    if (
      currentEval.conflicts > 0 ||
      currentEval.teacherViolations > 0 ||
      currentEval.creditRoomViolations > 0
    ) {
      const saIterations = isDeep ? 140 : 20;
      current = runSimulatedAnnealingTabu(current, params, 202607 + r * 997, saIterations);
      currentEval = computeScheduleObjectiveScore(current, params);
      if (currentEval.score < globalBestScore) {
        globalBestScore = currentEval.score;
        globalBest = current.map((p) => ({ ...p }));
      }
      if (
        currentEval.conflicts === 0 &&
        currentEval.teacherViolations === 0 &&
        currentEval.creditRoomViolations === 0 &&
        currentEval.overflow === 0
      ) {
        return globalBest;
      }
    }
  }

  return globalBest;
}

/**
 * 오프라인 메타휴리스틱 블록 솔버 (localBlockSolver.ts v3)
 * - DSATUR 초기화 + 1-Move/2-Swap 국소탐색 + Simulated Annealing & Tabu List 결합
 * - 개별 교사 동시수업, 블록별 허용 학점, 특별실 수용량, 핀 고정(locked) 완벽 반영
 */
export function solveAllScenariosOffline(
  subjects: SubjectMeta[],
  teacherCapacities: TeacherCapacity[],
  students: AnonymizedStudent[],
  analysis: DemandAnalysisResult,
  config: SimulationConfig,
  options?: OfflineSolveOptions
): Record<ScenarioKey, BlockScenario> {
  const teachers = options?.teachers ?? [];
  const mode: OfflineSolverMode = options?.mode ?? 'fast';
  const onProgress = options?.onProgress;

  const lockedBySectionId = new Map<string, SectionPlacement>();
  for (const p of options?.lockedPlacements ?? []) {
    if (p.locked) {
      lockedBySectionId.set(p.sectionId, p);
    }
  }

  const subjectIdxMap = new Map<string, number>();
  analysis.coSelectionMatrix.subjectIds.forEach((id, idx) => subjectIdxMap.set(id, idx));
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  onProgress?.(10, '시나리오 A(현행 분반) 메타휴리스틱 최적화 중...');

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
    teachers,
    students,
    sectionCounts: currentCounts,
    coMatrix: analysis.coSelectionMatrix.matrix,
    subjectIdxMap,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: currentJoint,
    blockAllowedCredits: config.blockAllowedCredits,
    roomCapacities: config.roomCapacities,
    homebaseCapacity: config.homebaseCapacity,
    optimizeHomebaseOverflow: config.optimizeHomebaseOverflow,
    lockedBySectionId,
    mode,
  });

  const verificationCurrent = verifyBlockSchedule({
    subjects,
    teacherCapacities,
    teachers,
    students,
    placements: placementsCurrent,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: currentJoint,
    blockAllowedCredits: config.blockAllowedCredits,
    roomCapacities: config.roomCapacities,
  });

  onProgress?.(45, '시나리오 B(병목 +1분반 증설) 최적화 중...');

  // --- Scenario B: 병목 핵심 과목 1~2개 분반 +1 증설안 ---
  const expandCounts = new Map(currentCounts);
  const expandedSubjects: { subjectId: string; subjectName: string; addedSections: number }[] = [];

  const candidateIds: string[] = [];
  for (const b of verificationCurrent.bottleneckSubjects) {
    if (!currentJoint.has(b.subjectId) && (expandCounts.get(b.subjectId) ?? 0) > 0) {
      candidateIds.push(b.subjectId);
    }
    if (candidateIds.length >= 2) break;
  }

  if (candidateIds.length < 2) {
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
    teachers,
    students,
    sectionCounts: expandCounts,
    coMatrix: analysis.coSelectionMatrix.matrix,
    subjectIdxMap,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: currentJoint,
    blockAllowedCredits: config.blockAllowedCredits,
    roomCapacities: config.roomCapacities,
    homebaseCapacity: config.homebaseCapacity,
    optimizeHomebaseOverflow: config.optimizeHomebaseOverflow,
    lockedBySectionId,
    mode,
  });

  const verificationExpand = verifyBlockSchedule({
    subjects,
    teacherCapacities,
    teachers,
    students,
    placements: placementsExpand,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: currentJoint,
    blockAllowedCredits: config.blockAllowedCredits,
    roomCapacities: config.roomCapacities,
  });

  onProgress?.(78, '시나리오 C(소인수 공동교육과정 전환) 최적화 중...');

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
    teachers,
    students,
    sectionCounts: jointCounts,
    coMatrix: analysis.coSelectionMatrix.matrix,
    subjectIdxMap,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: jointSetC,
    blockAllowedCredits: config.blockAllowedCredits,
    roomCapacities: config.roomCapacities,
    homebaseCapacity: config.homebaseCapacity,
    optimizeHomebaseOverflow: config.optimizeHomebaseOverflow,
    lockedBySectionId,
    mode,
  });

  const verificationJoint = verifyBlockSchedule({
    subjects,
    teacherCapacities,
    teachers,
    students,
    placements: placementsJoint,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    jointSubjectIds: jointSetC,
    blockAllowedCredits: config.blockAllowedCredits,
    roomCapacities: config.roomCapacities,
  });

  onProgress?.(100, '3종 시나리오 전수 검증 및 정원 재분배 완료');

  const expandLabel =
    expandedSubjects.length > 0
      ? expandedSubjects.map((e) => `${e.subjectName}(+1)`).join(', ')
      : '증설 대상 없음';

  const jointLabel =
    jointSubjectsList.length > 0
      ? jointSubjectsList.map((j) => j.subjectName).join(', ')
      : '소인수 과목 없음';

  const modeTag = mode === 'deep' ? 'SA+Tabu 심층 메타휴리스틱' : '오프라인 제약 솔버';
  const lockNote =
    lockedBySectionId.size > 0 ? ` (핀 고정 ${lockedBySectionId.size}개 분반 유지)` : '';

  return {
    current: {
      key: 'current',
      title: '시나리오 A · 현행 분반 최소충돌',
      subtitle: mode === 'deep' ? 'SA+Tabu 심층 최적화' : '현재 분반 수 고정',
      description: `현재 설정된 분반 수(${Array.from(currentCounts.values()).reduce((a, b) => a + b, 0)}개 분반)를 유지하면서 공선택 충돌과 개별 교사·교실·학점 제약을 최소화한 배치안입니다.${lockNote}`,
      placements: placementsCurrent,
      expandedSubjects: [],
      jointSubjects: Array.from(currentJoint).map((id) => ({
        subjectId: id,
        subjectName: subjectMap.get(id)?.name ?? id,
      })),
      source: 'offline',
      rationale: `${modeTag} + 전역 정원 재분배 결과 충돌 ${verificationCurrent.conflictStudents}명, 교사 위반 ${verificationCurrent.teacherViolations.length + verificationCurrent.individualTeacherViolations.length}건, 분반 편차 σ=${verificationCurrent.loadStdDev}입니다.${lockNote}`,
      verification: verificationCurrent,
    },
    expand: {
      key: 'expand',
      title: '시나리오 B · 핵심과목 +1분반 증설',
      subtitle: expandLabel,
      description: `병목 또는 과밀 상위 과목(${expandLabel})에 분반을 +1 증설하여 학생 이동 여유도를 극대화한 배치안입니다.${lockNote}`,
      placements: placementsExpand,
      expandedSubjects,
      jointSubjects: Array.from(currentJoint).map((id) => ({
        subjectId: id,
        subjectName: subjectMap.get(id)?.name ?? id,
      })),
      source: 'offline',
      rationale: `${expandLabel} 분반 증설을 적용해 충돌 ${verificationExpand.conflictStudents}명, 정원 초과 분반 ${verificationExpand.overCapacitySections.length}개로 개선했습니다.${lockNote}`,
      verification: verificationExpand,
    },
    joint: {
      key: 'joint',
      title: '시나리오 C · 소인수 공동교육과정 전환',
      subtitle: `${config.smallClassThreshold}명 미만 분리`,
      description: `${config.smallClassThreshold}명 미만 소인수 과목(${jointLabel})을 온라인학교·공동교육과정으로 전환하고 교내 시수를 집중한 배치안입니다.${lockNote}`,
      placements: placementsJoint,
      expandedSubjects: [],
      jointSubjects: jointSubjectsList,
      source: 'offline',
      rationale: `소인수 ${jointSubjectsList.length}개 과목을 공동교육과정으로 전환하여 교내 이동수업 복잡도를 낮추고 충돌 ${verificationJoint.conflictStudents}명을 달성했습니다.${lockNote}`,
      verification: verificationJoint,
    },
  };
}
