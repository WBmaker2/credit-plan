import type {
  AnonymizedStudent,
  BottleneckSubject,
  ConflictReport,
  OverCapacitySection,
  SectionPlacement,
  StudentAssignment,
  StudentBlockSlot,
  SubjectMeta,
  TeacherCapacity,
  TeacherSimultaneousViolation,
} from '../../types/creditPlan';
import { getBlockLabel } from '../../types/creditPlan';

export interface VerifyOptions {
  subjects: SubjectMeta[];
  teacherCapacities: TeacherCapacity[];
  students: AnonymizedStudent[];
  placements: SectionPlacement[];
  blockCount: number;
  maxClassSize: number;
  jointSubjectIds?: Set<string>;
}

/**
 * Kuhn's algorithm for exact bipartite matching between a student's chosen subjects
 * and distinct timetable blocks [0 .. blockCount-1].
 */
function findExactBipartiteMatching(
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

    // Order candidate blocks by lowest current section load first for fast pruning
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
 * 결정론적 100% 전수 충돌 검증기 (conflictVerifier.ts)
 * - 모든 학생에 대해 최대 이분매칭으로 이동수업 블록 수강 가능 여부를 전수 검산
 * - 다중 분반 과목은 정원 준수 및 균등 배분을 고려하여 분반 배정
 * - 동일 교과 동시수업 교사 수 초과 위반 및 병목 과목 산출
 */
export function verifyBlockSchedule(options: VerifyOptions): ConflictReport {
  const {
    subjects,
    teacherCapacities,
    students,
    placements,
    blockCount,
    maxClassSize,
    jointSubjectIds,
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

    let blockAssignments = findBalancedAssignment(
      orderedSubjects,
      sectionsBySubjectBlock,
      sectionLoads,
      maxClassSize,
      blockCount
    );

    // Fallback to exact Kuhn matching if bounded search didn't finish (high-branching case)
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

    // Attribute bottleneck weight to all chosen in-school subjects involved in the conflict
    // Give higher weight to single-block/unassigned subjects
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

  // Teacher simultaneous class violations (same department in same block > teacherCount)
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
    bottleneckSubjects,
    loadStdDev,
  };
}
