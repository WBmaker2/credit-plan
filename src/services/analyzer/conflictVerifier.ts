import type {
  AnonymizedStudent,
  BottleneckSubject,
  ConflictReport,
  CreditBlockViolation,
  IndividualTeacherViolation,
  OverCapacitySection,
  RoomCapacity,
  RoomViolation,
  SectionPlacement,
  StudentAssignment,
  StudentBlockSlot,
  SubjectMeta,
  TeacherCapacity,
  TeacherOverloadViolation,
  TeacherProfile,
  TeacherSimultaneousViolation,
  TeacherUnavailableViolation,
  TeacherWorkloadSummary,
} from '../../types/creditPlan';
import { getBlockLabel } from '../../types/creditPlan';

export interface VerifyOptions {
  subjects: SubjectMeta[];
  teacherCapacities: TeacherCapacity[];
  teachers?: TeacherProfile[];
  students: AnonymizedStudent[];
  placements: SectionPlacement[];
  blockCount: number;
  maxClassSize: number;
  jointSubjectIds?: Set<string>;
  blockAllowedCredits?: Record<number, number[]>;
  roomCapacities?: RoomCapacity[];
  /** 솔버 내부 후보 평가용 고속 모드 (전역 재분배 생략, 최종 검증에서는 항상 전체 재분배 실행) */
  fastEval?: boolean;
}

/**
 * Kuhn's algorithm for exact bipartite matching between a student's chosen subjects
 * and distinct timetable blocks [0 .. blockCount-1].
 */
export function findExactBipartiteMatching(
  subjectIds: string[],
  subjectBlocks: Map<string, number[]>,
  blockCount: number
): Map<string, number> {
  const blockMatch = new Array<number>(blockCount).fill(-1);

  function dfs(subjIdx: number, visitedBlocks: boolean[]): boolean {
    const blocks = subjectBlocks.get(subjectIds[subjIdx]) ?? [];
    for (const b of blocks) {
      if (b < 0 || b >= blockCount || visitedBlocks[b]) continue;
      visitedBlocks[b] = true;
      if (blockMatch[b] === -1 || dfs(blockMatch[b], visitedBlocks)) {
        blockMatch[b] = subjIdx;
        return true;
      }
    }
    return false;
  }

  for (let i = 0; i < subjectIds.length; i++) {
    const visited = new Array<boolean>(blockCount).fill(false);
    dfs(i, visited);
  }

  const result = new Map<string, number>();
  for (let b = 0; b < blockCount; b++) {
    if (blockMatch[b] !== -1) {
      result.set(subjectIds[blockMatch[b]], b);
    }
  }
  return result;
}

/**
 * Finds the best distinct-block assignment for a conflict-free student that minimizes
 * capacity overflow and balances section loads across multi-section subjects.
 */
function findBalancedAssignment(
  orderedSubjects: string[],
  sectionsBySubjectBlock: Map<string, Map<number, SectionPlacement[]>>,
  sectionLoads: Record<string, number>,
  maxClassSize: number,
  blockCount: number
): Record<number, StudentBlockSlot> | null {
  let bestScore = Number.POSITIVE_INFINITY;
  let bestPlan: { block: number; subjectId: string; sectionId: string }[] | null = null;
  const usedBlocks = new Array<boolean>(blockCount).fill(false);
  const currentPlan: { block: number; subjectId: string; sectionId: string }[] = [];
  let exploredStates = 0;
  const MAX_STATES = 250;

  function pickBestSectionInBlock(candidates: SectionPlacement[]): SectionPlacement {
    let chosen = candidates[0];
    let minLoad = sectionLoads[chosen.sectionId] ?? 0;
    for (let i = 1; i < candidates.length; i++) {
      const l = sectionLoads[candidates[i].sectionId] ?? 0;
      if (l < minLoad) {
        minLoad = l;
        chosen = candidates[i];
      }
    }
    return chosen;
  }

  function search(idx: number, accScore: number) {
    if (accScore >= bestScore || exploredStates > MAX_STATES) return;
    if (idx === orderedSubjects.length) {
      bestScore = accScore;
      bestPlan = currentPlan.map((p) => ({ ...p }));
      return;
    }

    const subjId = orderedSubjects[idx];
    const blockMap = sectionsBySubjectBlock.get(subjId);
    if (!blockMap || blockMap.size === 0) return;

    const blockCandidates: { block: number; sec: SectionPlacement; stepScore: number }[] = [];
    for (const [b, secs] of blockMap.entries()) {
      if (b < 0 || b >= blockCount || usedBlocks[b] || secs.length === 0) continue;
      const sec = pickBestSectionInBlock(secs);
      const load = sectionLoads[sec.sectionId] ?? 0;
      const overflow = Math.max(0, load + 1 - maxClassSize);
      const stepScore = overflow * 10000 + load * load;
      blockCandidates.push({ block: b, sec, stepScore });
    }
    blockCandidates.sort((a, b) => a.stepScore - b.stepScore);

    for (const cand of blockCandidates) {
      exploredStates++;
      usedBlocks[cand.block] = true;
      currentPlan.push({
        block: cand.block,
        subjectId: subjId,
        sectionId: cand.sec.sectionId,
      });
      search(idx + 1, accScore + cand.stepScore);
      currentPlan.pop();
      usedBlocks[cand.block] = false;
    }
  }

  search(0, 0);

  if (!bestPlan) return null;
  const out: Record<number, StudentBlockSlot> = {};
  for (const p of bestPlan as { block: number; subjectId: string; sectionId: string }[]) {
    out[p.block] = { subjectId: p.subjectId, sectionId: p.sectionId };
  }
  return out;
}

/**
 * 개별 교사별 담당 과목 매핑 기반 분반-교사 매칭 및 동시수업 위반 검증
 */
function evaluateIndividualTeachers(
  placements: SectionPlacement[],
  teachers: TeacherProfile[],
  subjectMap: Map<string, SubjectMeta>,
  blockCount: number
): {
  individualTeacherViolations: IndividualTeacherViolation[];
  teacherUnavailableViolations: TeacherUnavailableViolation[];
  teacherOverloadViolations: TeacherOverloadViolation[];
  unassignedTeacherSections: string[];
  resolvedSectionTeachers: Record<string, string>;
  teacherWorkloads: TeacherWorkloadSummary[];
} {
  if (teachers.length === 0) {
    return {
      individualTeacherViolations: [],
      teacherUnavailableViolations: [],
      teacherOverloadViolations: [],
      unassignedTeacherSections: [],
      resolvedSectionTeachers: {},
      teacherWorkloads: [],
    };
  }

  const teacherById = new Map(teachers.map((t) => [t.id, t]));
  const eligibleBySubject = new Map<string, TeacherProfile[]>();
  for (const t of teachers) {
    for (const sid of t.subjectIds) {
      const list = eligibleBySubject.get(sid) ?? [];
      list.push(t);
      eligibleBySubject.set(sid, list);
    }
  }

  const validPlacements = placements.filter(
    (p) => p.blockIndex >= 0 && p.blockIndex < blockCount
  );

  const resolvedSectionTeachers: Record<string, string> = {};
  const unassignedTeacherSections: string[] = [];
  const hoursByTeacher = new Map<string, number>();
  const sectionsByTeacher = new Map<string, string[]>();
  const subjectsByTeacher = new Map<string, Set<string>>();
  const teacherBlockSections = new Map<string, string[]>();

  for (const t of teachers) {
    hoursByTeacher.set(t.id, 0);
    sectionsByTeacher.set(t.id, []);
    subjectsByTeacher.set(t.id, new Set());
  }

  const assignToTeacher = (p: SectionPlacement, teacher: TeacherProfile) => {
    const subj = subjectMap.get(p.subjectId);
    const credits = subj?.credits ?? 3;
    resolvedSectionTeachers[p.sectionId] = teacher.id;
    hoursByTeacher.set(teacher.id, (hoursByTeacher.get(teacher.id) ?? 0) + credits);
    sectionsByTeacher.get(teacher.id)?.push(p.sectionId);
    if (subj) subjectsByTeacher.get(teacher.id)?.add(subj.name);

    const tbKey = `${teacher.id}::${p.blockIndex}`;
    const list = teacherBlockSections.get(tbKey) ?? [];
    list.push(p.sectionId);
    teacherBlockSections.set(tbKey, list);
  };

  // 1) 수동 지정된 담당 교사 우선 배정
  const remaining: SectionPlacement[] = [];
  for (const p of validPlacements) {
    if (p.assignedTeacherId && teacherById.has(p.assignedTeacherId)) {
      assignToTeacher(p, teacherById.get(p.assignedTeacherId)!);
    } else {
      remaining.push(p);
    }
  }

  // 2) 담당 가능 교사가 적은 과목부터(단독 전담 교사 최우선) 탐욕적 무충돌 매칭
  remaining.sort((a, b) => {
    const ca = eligibleBySubject.get(a.subjectId)?.length ?? 0;
    const cb = eligibleBySubject.get(b.subjectId)?.length ?? 0;
    if (ca !== cb) return ca - cb;
    if (a.blockIndex !== b.blockIndex) return a.blockIndex - b.blockIndex;
    return a.sectionId.localeCompare(b.sectionId);
  });

  for (const p of remaining) {
    const candidates = eligibleBySubject.get(p.subjectId) ?? [];
    if (candidates.length === 0) {
      unassignedTeacherSections.push(p.sectionId);
      continue;
    }

    const credits = subjectMap.get(p.subjectId)?.credits ?? 3;
    let bestTeacher = candidates[0];
    let bestCost = Number.POSITIVE_INFINITY;

    for (const cand of candidates) {
      const tbKey = `${cand.id}::${p.blockIndex}`;
      const busyCount = teacherBlockSections.get(tbKey)?.length ?? 0;
      const isUnavailable = cand.unavailableBlocks?.includes(p.blockIndex) ? 1 : 0;
      const usedHours = hoursByTeacher.get(cand.id) ?? 0;
      const otherHours = cand.otherGradeHours ?? 0;
      const overHours = Math.max(0, otherHours + usedHours + credits - cand.maxHours);
      // 같은 블록 중복 수업(치명) > 불가 블록 배정 > 전학년 합산 시수 초과 > 누적 시수 균형
      const cost =
        busyCount * 100000 +
        isUnavailable * 50000 +
        overHours * 1000 +
        (otherHours + usedHours) * 10;
      if (cost < bestCost) {
        bestCost = cost;
        bestTeacher = cand;
      }
    }

    assignToTeacher(p, bestTeacher);
  }

  // 3) 개별 교사 동시수업 위반 수집
  const individualTeacherViolations: IndividualTeacherViolation[] = [];
  for (const [key, secIds] of teacherBlockSections.entries()) {
    if (secIds.length > 1) {
      const [teacherId, blockStr] = key.split('::');
      const teacher = teacherById.get(teacherId);
      if (!teacher) continue;
      individualTeacherViolations.push({
        teacherId,
        teacherName: teacher.name,
        department: teacher.department,
        blockIndex: Number(blockStr),
        concurrentSections: secIds.length,
        sectionIds: secIds,
      });
    }
  }
  individualTeacherViolations.sort(
    (a, b) => a.blockIndex - b.blockIndex || a.teacherName.localeCompare(b.teacherName)
  );

  // 3.5) 개별 교사 불가 블록 위반 수집
  const teacherUnavailableViolations: TeacherUnavailableViolation[] = [];
  for (const p of validPlacements) {
    const tid = resolvedSectionTeachers[p.sectionId];
    if (!tid) continue;
    const teacher = teacherById.get(tid);
    if (!teacher) continue;
    if (teacher.unavailableBlocks?.includes(p.blockIndex)) {
      teacherUnavailableViolations.push({
        teacherId: teacher.id,
        teacherName: teacher.name,
        department: teacher.department,
        blockIndex: p.blockIndex,
        sectionId: p.sectionId,
      });
    }
  }
  teacherUnavailableViolations.sort(
    (a, b) => a.blockIndex - b.blockIndex || a.teacherName.localeCompare(b.teacherName)
  );

  // 4) 개별 교사별 시수 요약 및 전 학년 통합 시수 초과 수집
  const teacherOverloadViolations: TeacherOverloadViolation[] = [];
  const teacherWorkloads: TeacherWorkloadSummary[] = teachers.map((t) => {
    const assignedHours = hoursByTeacher.get(t.id) ?? 0;
    const otherGradeHours = t.otherGradeHours ?? 0;
    const totalHours = otherGradeHours + assignedHours;
    if (totalHours > t.maxHours) {
      teacherOverloadViolations.push({
        teacherId: t.id,
        teacherName: t.name,
        department: t.department,
        otherGradeHours,
        assignedHours,
        totalHours,
        maxHours: t.maxHours,
        excessHours: totalHours - t.maxHours,
      });
    }
    const secIds = sectionsByTeacher.get(t.id) ?? [];
    return {
      teacherId: t.id,
      teacherName: t.name,
      department: t.department,
      assignedSections: secIds.length,
      assignedHours,
      maxHours: t.maxHours,
      balanceHours: t.maxHours - totalHours,
      sectionIds: secIds,
      subjectNames: Array.from(subjectsByTeacher.get(t.id) ?? []),
    };
  });
  teacherOverloadViolations.sort((a, b) => b.excessHours - a.excessHours);

  return {
    individualTeacherViolations,
    teacherUnavailableViolations,
    teacherOverloadViolations,
    unassignedTeacherSections,
    resolvedSectionTeachers,
    teacherWorkloads,
  };
}

/**
 * 결정론적 100% 전수 충돌 검증기 (conflictVerifier.ts v2)
 * - 전 학생 최대 이분매칭 기반 이동수업 블록 수강 가능 여부 전수 검산
 * - 다중 분반 정원 준수 및 균등 배분
 * - 교과군 동시수업 위반 + 개별 교사 동시수업 위반 + 블록 학점 불일치 + 특별실 초과 검증
 */
export function verifyBlockSchedule(options: VerifyOptions): ConflictReport {
  const {
    subjects,
    teacherCapacities,
    teachers = [],
    students,
    placements,
    blockCount,
    maxClassSize,
    jointSubjectIds,
    blockAllowedCredits,
    roomCapacities,
    fastEval = false,
  } = options;

  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const jointSet = new Set<string>(jointSubjectIds ?? []);
  for (const s of subjects) {
    if (s.isJointCurriculum) jointSet.add(s.id);
  }

  // Index placements by subjectId and blockIndex
  const sectionsBySubjectBlock = new Map<string, Map<number, SectionPlacement[]>>();
  const subjectDistinctBlocks = new Map<string, number[]>();
  const sectionLoads: Record<string, number> = {};

  for (const p of placements) {
    if (p.blockIndex < 0 || p.blockIndex >= blockCount) continue;
    sectionLoads[p.sectionId] = 0;

    let byBlock = sectionsBySubjectBlock.get(p.subjectId);
    if (!byBlock) {
      byBlock = new Map<number, SectionPlacement[]>();
      sectionsBySubjectBlock.set(p.subjectId, byBlock);
    }
    const list = byBlock.get(p.blockIndex) ?? [];
    list.push(p);
    byBlock.set(p.blockIndex, list);
  }

  for (const [subjId, byBlock] of sectionsBySubjectBlock.entries()) {
    subjectDistinctBlocks.set(
      subjId,
      Array.from(byBlock.keys()).sort((a, b) => a - b)
    );
  }

  // Phase 1: Check structural feasibility per student & compute constraint tightness
  interface PreparedStudent {
    student: AnonymizedStudent;
    inSchoolChoices: string[];
    matching: Map<string, number>;
    isStructurallyFeasible: boolean;
    flexibilityScore: number;
  }

  const prepared: PreparedStudent[] = students.map((student) => {
    const inSchoolChoices = Array.from(new Set(student.choices)).filter(
      (id) => !jointSet.has(id)
    );
    const matching = findExactBipartiteMatching(
      inSchoolChoices,
      subjectDistinctBlocks,
      blockCount
    );
    const isStructurallyFeasible = matching.size === inSchoolChoices.length;
    const flexibilityScore = inSchoolChoices.reduce(
      (acc, id) => acc + (subjectDistinctBlocks.get(id)?.length ?? 0),
      0
    );
    return {
      student,
      inSchoolChoices,
      matching,
      isStructurallyFeasible,
      flexibilityScore,
    };
  });

  // Sort feasible students from least flexible to most flexible for optimal capacity packing
  const feasibleSorted = prepared
    .filter((p) => p.isStructurallyFeasible)
    .sort((a, b) => a.flexibilityScore - b.flexibilityScore);

  const assignmentByAnonId = new Map<string, StudentAssignment>();
  const bottleneckCounter = new Map<string, number>();

  for (const item of feasibleSorted) {
    const orderedSubjects = [...item.inSchoolChoices].sort(
      (a, b) =>
        (subjectDistinctBlocks.get(a)?.length ?? 0) -
        (subjectDistinctBlocks.get(b)?.length ?? 0)
    );

    let blockAssignments = fastEval
      ? null
      : findBalancedAssignment(
          orderedSubjects,
          sectionsBySubjectBlock,
          sectionLoads,
          maxClassSize,
          blockCount
        );

    if (!blockAssignments) {
      blockAssignments = {};
      for (const [subjId, b] of item.matching.entries()) {
        const secs = sectionsBySubjectBlock.get(subjId)?.get(b) ?? [];
        if (secs.length > 0) {
          let bestSec = secs[0];
          for (const sec of secs) {
            if ((sectionLoads[sec.sectionId] ?? 0) < (sectionLoads[bestSec.sectionId] ?? 0)) {
              bestSec = sec;
            }
          }
          blockAssignments[b] = { subjectId: subjId, sectionId: bestSec.sectionId };
        }
      }
    }

    for (const slot of Object.values(blockAssignments)) {
      sectionLoads[slot.sectionId] = (sectionLoads[slot.sectionId] ?? 0) + 1;
    }

    assignmentByAnonId.set(item.student.anonId, {
      anonId: item.student.anonId,
      blockAssignments,
      unassignedSubjects: [],
      hasConflict: false,
    });
  }

  // Phase 1.5: Global Capacity & Load Rebalancing (1-section shift, free-block move, 2-subject block swap)
  // 순차 탐욕 배정으로 남은 불필요한 정원 초과 및 분반 간 인원 편차(σ)를 전역적으로 최소화합니다.
  const sectionCost = (load: number) => {
    const over = Math.max(0, load - maxClassSize);
    return over * over * 10000 + load * load;
  };

  for (let pass = 0; pass < (fastEval ? 0 : 4); pass++) {
    let improved = false;

    for (const item of feasibleSorted) {
      const assignment = assignmentByAnonId.get(item.student.anonId);
      if (!assignment || assignment.hasConflict) continue;

      const entries = Object.entries(assignment.blockAssignments).map(([bStr, slot]) => ({
        block: Number(bStr),
        subjectId: slot.subjectId,
        sectionId: slot.sectionId,
      }));
      const usedBlocks = new Set(entries.map((e) => e.block));

      // (1) 단일 과목 이동: 동일 블록 내 더 여유 있는 분반 OR 빈 블록의 더 여유 있는 분반으로 이동
      for (const entry of entries) {
        const currLoad = sectionLoads[entry.sectionId] ?? 0;
        const byBlock = sectionsBySubjectBlock.get(entry.subjectId);
        if (!byBlock) continue;

        let bestTarget: { block: number; sectionId: string; gain: number } | null = null;

        for (const [candBlock, candSecs] of byBlock.entries()) {
          if (candBlock !== entry.block && usedBlocks.has(candBlock)) continue;
          for (const sec of candSecs) {
            if (sec.sectionId === entry.sectionId) continue;
            const targetLoad = sectionLoads[sec.sectionId] ?? 0;
            const before = sectionCost(currLoad) + sectionCost(targetLoad);
            const after = sectionCost(currLoad - 1) + sectionCost(targetLoad + 1);
            const gain = before - after;
            if (gain > 0 && (!bestTarget || gain > bestTarget.gain)) {
              bestTarget = { block: candBlock, sectionId: sec.sectionId, gain };
            }
          }
        }

        if (bestTarget) {
          sectionLoads[entry.sectionId] = currLoad - 1;
          sectionLoads[bestTarget.sectionId] = (sectionLoads[bestTarget.sectionId] ?? 0) + 1;
          if (bestTarget.block !== entry.block) {
            delete assignment.blockAssignments[entry.block];
            usedBlocks.delete(entry.block);
            usedBlocks.add(bestTarget.block);
          }
          assignment.blockAssignments[bestTarget.block] = {
            subjectId: entry.subjectId,
            sectionId: bestTarget.sectionId,
          };
          entry.block = bestTarget.block;
          entry.sectionId = bestTarget.sectionId;
          improved = true;
        }
      }

      // (2) 2과목 블록 스왑: 학생의 두 과목이 서로의 블록에도 분반이 있을 때 맞바꿔서 정원/편차 개선
      for (let i = 0; i < entries.length; i++) {
        for (let j = i + 1; j < entries.length; j++) {
          const e1 = entries[i];
          const e2 = entries[j];
          const secs1InB2 = sectionsBySubjectBlock.get(e1.subjectId)?.get(e2.block);
          const secs2InB1 = sectionsBySubjectBlock.get(e2.subjectId)?.get(e1.block);
          if (!secs1InB2 || secs1InB2.length === 0 || !secs2InB1 || secs2InB1.length === 0) {
            continue;
          }

          // 각 목표 블록에서 가장 인원이 적은 분반 선택
          let bestS1 = secs1InB2[0];
          for (const s of secs1InB2) {
            if ((sectionLoads[s.sectionId] ?? 0) < (sectionLoads[bestS1.sectionId] ?? 0)) bestS1 = s;
          }
          let bestS2 = secs2InB1[0];
          for (const s of secs2InB1) {
            if ((sectionLoads[s.sectionId] ?? 0) < (sectionLoads[bestS2.sectionId] ?? 0)) bestS2 = s;
          }

          if (bestS1.sectionId === e1.sectionId || bestS2.sectionId === e2.sectionId) continue;

          const l1Old = sectionLoads[e1.sectionId] ?? 0;
          const l2Old = sectionLoads[e2.sectionId] ?? 0;
          const l1New = sectionLoads[bestS1.sectionId] ?? 0;
          const l2New = sectionLoads[bestS2.sectionId] ?? 0;

          const before =
            sectionCost(l1Old) + sectionCost(l2Old) + sectionCost(l1New) + sectionCost(l2New);
          const after =
            sectionCost(l1Old - 1) +
            sectionCost(l2Old - 1) +
            sectionCost(l1New + 1) +
            sectionCost(l2New + 1);

          if (after < before) {
            sectionLoads[e1.sectionId] = l1Old - 1;
            sectionLoads[e2.sectionId] = l2Old - 1;
            sectionLoads[bestS1.sectionId] = l1New + 1;
            sectionLoads[bestS2.sectionId] = l2New + 1;

            assignment.blockAssignments[e2.block] = {
              subjectId: e1.subjectId,
              sectionId: bestS1.sectionId,
            };
            assignment.blockAssignments[e1.block] = {
              subjectId: e2.subjectId,
              sectionId: bestS2.sectionId,
            };

            const tmpB = e1.block;
            e1.block = e2.block;
            e1.sectionId = bestS1.sectionId;
            e2.block = tmpB;
            e2.sectionId = bestS2.sectionId;
            improved = true;
          }
        }
      }
    }

    if (!improved) break;
  }

  // Handle conflicted students
  for (const item of prepared) {
    if (item.isStructurallyFeasible) continue;

    const blockAssignments: Record<number, StudentBlockSlot> = {};
    const unassignedSubjects: string[] = [];

    for (const subjId of item.inSchoolChoices) {
      const assignedBlock = item.matching.get(subjId);
      if (assignedBlock !== undefined) {
        const secs = sectionsBySubjectBlock.get(subjId)?.get(assignedBlock) ?? [];
        if (secs.length > 0) {
          blockAssignments[assignedBlock] = {
            subjectId: subjId,
            sectionId: secs[0].sectionId,
          };
          sectionLoads[secs[0].sectionId] = (sectionLoads[secs[0].sectionId] ?? 0) + 1;
        }
      } else {
        unassignedSubjects.push(subjId);
      }
    }

    for (const subjId of item.inSchoolChoices) {
      const numBlocks = subjectDistinctBlocks.get(subjId)?.length ?? 0;
      const weight = unassignedSubjects.includes(subjId)
        ? 3
        : numBlocks <= 1
          ? 2
          : 1;
      bottleneckCounter.set(subjId, (bottleneckCounter.get(subjId) ?? 0) + weight);
    }

    const reasonParts: string[] = [];
    for (const uId of unassignedSubjects) {
      const uName = subjectMap.get(uId)?.name ?? uId;
      const blocks = subjectDistinctBlocks.get(uId) ?? [];
      if (blocks.length === 0) {
        reasonParts.push(`${uName}(미개설)`);
      } else {
        const blockStr = blocks.map(getBlockLabel).join('/');
        reasonParts.push(`${uName}(${blockStr}블록 중복)`);
      }
    }

    assignmentByAnonId.set(item.student.anonId, {
      anonId: item.student.anonId,
      blockAssignments,
      unassignedSubjects,
      hasConflict: true,
      conflictReason: reasonParts.join(', '),
    });
  }

  // Preserve original student order
  const studentAssignments: StudentAssignment[] = students.map(
    (s) =>
      assignmentByAnonId.get(s.anonId) ?? {
        anonId: s.anonId,
        blockAssignments: {},
        unassignedSubjects: [],
        hasConflict: false,
      }
  );

  const conflictStudents = studentAssignments.filter((a) => a.hasConflict).length;
  const conflictFreeStudents = students.length - conflictStudents;
  const conflictRate =
    students.length > 0 ? Number(((conflictStudents / students.length) * 100).toFixed(2)) : 0;

  // Over-capacity sections
  const overCapacitySections: OverCapacitySection[] = [];
  for (const p of placements) {
    const assigned = sectionLoads[p.sectionId] ?? 0;
    if (assigned > maxClassSize) {
      overCapacitySections.push({
        sectionId: p.sectionId,
        subjectId: p.subjectId,
        assigned,
        capacity: maxClassSize,
        overflow: assigned - maxClassSize,
      });
    }
  }
  overCapacitySections.sort((a, b) => b.overflow - a.overflow);

  // Department-level teacher simultaneous violations
  const teacherCountByDept = new Map<string, number>();
  for (const tc of teacherCapacities) {
    teacherCountByDept.set(tc.department, tc.teacherCount);
  }

  const deptBlockSections = new Map<string, string[]>();
  for (const p of placements) {
    if (p.blockIndex < 0 || p.blockIndex >= blockCount) continue;
    const dept = subjectMap.get(p.subjectId)?.department ?? '기타';
    const key = `${dept}::${p.blockIndex}`;
    const arr = deptBlockSections.get(key) ?? [];
    arr.push(p.sectionId);
    deptBlockSections.set(key, arr);
  }

  const teacherViolations: TeacherSimultaneousViolation[] = [];
  for (const [key, sectionIds] of deptBlockSections.entries()) {
    const [department, blockStr] = key.split('::');
    const blockIndex = Number(blockStr);
    const teacherCount = teacherCountByDept.get(department) ?? 1;
    if (sectionIds.length > teacherCount) {
      teacherViolations.push({
        department,
        blockIndex,
        concurrentSections: sectionIds.length,
        teacherCount,
        sectionIds,
      });
    }
  }

  // Individual teacher simultaneous violations & workloads
  const {
    individualTeacherViolations,
    teacherUnavailableViolations,
    teacherOverloadViolations,
    unassignedTeacherSections,
    resolvedSectionTeachers,
    teacherWorkloads,
  } = evaluateIndividualTeachers(placements, teachers, subjectMap, blockCount);

  // Credit-block mismatch violations
  const creditBlockViolations: CreditBlockViolation[] = [];
  if (blockAllowedCredits) {
    for (const p of placements) {
      if (p.blockIndex < 0 || p.blockIndex >= blockCount) continue;
      const allowed = blockAllowedCredits[p.blockIndex];
      if (!allowed || allowed.length === 0) continue;
      const subj = subjectMap.get(p.subjectId);
      if (subj && !allowed.includes(subj.credits)) {
        creditBlockViolations.push({
          sectionId: p.sectionId,
          subjectId: p.subjectId,
          subjectName: subj.name,
          subjectCredits: subj.credits,
          blockIndex: p.blockIndex,
          allowedCredits: allowed,
        });
      }
    }
  }

  // Room / special-room capacity violations
  const roomViolations: RoomViolation[] = [];
  if (roomCapacities && roomCapacities.length > 0) {
    const roomCapMap = new Map(roomCapacities.map((r) => [r.roomType, r.count]));
    const roomBlockSections = new Map<string, string[]>();

    for (const p of placements) {
      if (p.blockIndex < 0 || p.blockIndex >= blockCount) continue;
      const roomType = subjectMap.get(p.subjectId)?.requiredRoomType || '일반교실';
      const key = `${roomType}::${p.blockIndex}`;
      const list = roomBlockSections.get(key) ?? [];
      list.push(p.sectionId);
      roomBlockSections.set(key, list);
    }

    for (const [key, sectionIds] of roomBlockSections.entries()) {
      const [roomType, blockStr] = key.split('::');
      const capacity = roomCapMap.get(roomType);
      if (capacity !== undefined && sectionIds.length > capacity) {
        roomViolations.push({
          roomType,
          blockIndex: Number(blockStr),
          usedRooms: sectionIds.length,
          capacity,
          sectionIds,
        });
      }
    }
    roomViolations.sort((a, b) => a.blockIndex - b.blockIndex || a.roomType.localeCompare(b.roomType));
  }

  // Bottleneck subjects sorted descending
  const bottleneckSubjects: BottleneckSubject[] = Array.from(bottleneckCounter.entries())
    .map(([subjectId, conflictContribution]) => ({
      subjectId,
      subjectName: subjectMap.get(subjectId)?.name ?? subjectId,
      conflictContribution,
    }))
    .sort((a, b) => b.conflictContribution - a.conflictContribution);

  // Section load standard deviation
  const loadValues = placements.map((p) => sectionLoads[p.sectionId] ?? 0);
  let loadStdDev = 0;
  if (loadValues.length > 0) {
    const mean = loadValues.reduce((a, b) => a + b, 0) / loadValues.length;
    const variance =
      loadValues.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / loadValues.length;
    loadStdDev = Number(Math.sqrt(variance).toFixed(2));
  }

  return {
    totalStudents: students.length,
    conflictFreeStudents,
    conflictStudents,
    conflictRate,
    studentAssignments,
    sectionLoads,
    overCapacitySections,
    teacherViolations,
    individualTeacherViolations,
    teacherUnavailableViolations,
    teacherOverloadViolations,
    creditBlockViolations,
    roomViolations,
    unassignedTeacherSections,
    resolvedSectionTeachers,
    teacherWorkloads,
    bottleneckSubjects,
    loadStdDev,
  };
}
