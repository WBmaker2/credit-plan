import type {
  AnonymizedStudent,
  CoSelectionMatrix,
  CoSelectionPair,
  DemandAnalysisResult,
  DepartmentWorkload,
  SimulationConfig,
  SubjectDemandSummary,
  SubjectMeta,
  TeacherCapacity,
} from '../../types/creditPlan';

/**
 * Layer 1: 결정론적 수요조사·분반·소인수·교원시수·공선택 행렬 분석기
 */
export function analyzeDemand(
  subjects: SubjectMeta[],
  teacherCapacities: TeacherCapacity[],
  students: AnonymizedStudent[],
  config: SimulationConfig
): DemandAnalysisResult {
  const safeMaxClassSize = Math.max(1, config.maxClassSize);
  const safeSmallThreshold = Math.max(1, config.smallClassThreshold);

  const applicantCountMap = new Map<string, number>();
  for (const subj of subjects) {
    applicantCountMap.set(subj.id, 0);
  }

  let totalChoiceSum = 0;
  for (const student of students) {
    const uniqueChoices = new Set(student.choices);
    totalChoiceSum += uniqueChoices.size;
    for (const subjId of uniqueChoices) {
      applicantCountMap.set(subjId, (applicantCountMap.get(subjId) ?? 0) + 1);
    }
  }

  const subjectSummaries: SubjectDemandSummary[] = subjects.map((subject) => {
    const applicantCount = applicantCountMap.get(subject.id) ?? 0;
    const recommendedSections =
      applicantCount === 0 ? 0 : Math.ceil(applicantCount / safeMaxClassSize);
    const isSmallClass = applicantCount > 0 && applicantCount < safeSmallThreshold;
    const isJointCurriculum = Boolean(subject.isJointCurriculum);

    let effectiveSections = recommendedSections;
    if (isJointCurriculum) {
      effectiveSections = 0;
    } else if (
      subject.overrideSections !== undefined &&
      subject.overrideSections !== null &&
      Number.isFinite(subject.overrideSections)
    ) {
      effectiveSections = Math.max(0, Math.round(subject.overrideSections));
    }

    const avgClassSize =
      effectiveSections > 0 ? Number((applicantCount / effectiveSections).toFixed(1)) : 0;
    const requiredHours = effectiveSections * subject.credits;

    return {
      subject,
      applicantCount,
      recommendedSections,
      effectiveSections,
      avgClassSize,
      isSmallClass,
      isJointCurriculum,
      requiredHours,
    };
  });

  // 교과별 교원 시수 과부족 집계
  const capacityByDept = new Map<string, TeacherCapacity>();
  for (const tc of teacherCapacities) {
    capacityByDept.set(tc.department, tc);
  }

  const deptSet = new Set<string>();
  for (const s of subjectSummaries) {
    deptSet.add(s.subject.department);
  }
  for (const tc of teacherCapacities) {
    deptSet.add(tc.department);
  }

  const departmentWorkloads: DepartmentWorkload[] = [];
  for (const dept of deptSet) {
    const deptSubjects = subjectSummaries.filter((s) => s.subject.department === dept);
    const activeSubjects = deptSubjects.filter((s) => s.effectiveSections > 0);
    const totalSections = deptSubjects.reduce((acc, s) => acc + s.effectiveSections, 0);
    const requiredHours = deptSubjects.reduce((acc, s) => acc + s.requiredHours, 0);

    const cap = capacityByDept.get(dept);
    const teacherCount = cap ? cap.teacherCount : 1;
    const standardHoursPerTeacher = cap ? cap.standardHoursPerTeacher : 16;
    const availableHours = teacherCount * standardHoursPerTeacher;
    const balanceHours = availableHours - requiredHours;
    const shortageHours = Math.max(0, -balanceHours);
    const recommendedInstructors =
      shortageHours > 0
        ? Number((shortageHours / Math.max(1, standardHoursPerTeacher)).toFixed(1))
        : 0;

    // 관련 과목이 하나라도 있거나 교원이 등록된 교과 표시
    if (deptSubjects.length > 0 || requiredHours > 0) {
      departmentWorkloads.push({
        department: dept,
        subjectCount: activeSubjects.length,
        totalSections,
        requiredHours,
        availableHours,
        teacherCount,
        standardHoursPerTeacher,
        balanceHours,
        shortageHours,
        recommendedInstructors,
      });
    }
  }

  departmentWorkloads.sort((a, b) => a.balanceHours - b.balanceHours);

  // 과목×과목 공선택 충돌 행렬 (대칭 행렬)
  const subjectIds = subjects.map((s) => s.id);
  const subjectNames = subjects.map((s) => s.name);
  const idToIdx = new Map<string, number>();
  subjectIds.forEach((id, idx) => idToIdx.set(id, idx));

  const n = subjects.length;
  const matrix: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(0));

  for (const student of students) {
    const idxs: number[] = [];
    for (const choice of student.choices) {
      const idx = idToIdx.get(choice);
      if (idx !== undefined && !idxs.includes(idx)) {
        idxs.push(idx);
      }
    }
    for (let a = 0; a < idxs.length; a++) {
      const ia = idxs[a];
      matrix[ia][ia] += 1;
      for (let b = a + 1; b < idxs.length; b++) {
        const ib = idxs[b];
        matrix[ia][ib] += 1;
        matrix[ib][ia] += 1;
      }
    }
  }

  const summaryMap = new Map(subjectSummaries.map((s) => [s.subject.id, s]));
  let maxOffDiagonal = 0;
  const pairs: CoSelectionPair[] = [];

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const count = matrix[i][j];
      if (count > maxOffDiagonal) maxOffDiagonal = count;
      if (count > 0) {
        const sumA = summaryMap.get(subjectIds[i]);
        const sumB = summaryMap.get(subjectIds[j]);
        const isSingleSectionRisk =
          sumA !== undefined &&
          sumB !== undefined &&
          !sumA.isJointCurriculum &&
          !sumB.isJointCurriculum &&
          sumA.effectiveSections === 1 &&
          sumB.effectiveSections === 1;
        pairs.push({
          subjectAId: subjectIds[i],
          subjectBId: subjectIds[j],
          subjectAName: subjectNames[i],
          subjectBName: subjectNames[j],
          count,
          isSingleSectionRisk,
        });
      }
    }
  }

  pairs.sort((a, b) => {
    if (a.isSingleSectionRisk !== b.isSingleSectionRisk) {
      return a.isSingleSectionRisk ? -1 : 1;
    }
    return b.count - a.count;
  });

  const coSelectionMatrix: CoSelectionMatrix = {
    subjectIds,
    subjectNames,
    matrix,
    maxOffDiagonal,
    topPairs: pairs.slice(0, 20),
  };

  const totalSections = subjectSummaries.reduce((acc, s) => acc + s.effectiveSections, 0);
  const totalRequiredHours = subjectSummaries.reduce((acc, s) => acc + s.requiredHours, 0);
  const totalShortageHours = departmentWorkloads.reduce((acc, d) => acc + d.shortageHours, 0);
  const smallClassSubjects = subjectSummaries.filter((s) => s.isSmallClass);

  return {
    totalStudents: students.length,
    avgChoicesPerStudent:
      students.length > 0 ? Number((totalChoiceSum / students.length).toFixed(2)) : 0,
    subjectSummaries,
    departmentWorkloads,
    coSelectionMatrix,
    totalSections,
    totalRequiredHours,
    totalShortageHours,
    smallClassSubjects,
  };
}
