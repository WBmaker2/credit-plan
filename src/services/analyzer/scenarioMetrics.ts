import type {
  BlockScenario,
  DemandAnalysisResult,
  DepartmentWorkload,
  SubjectDemandSummary,
  SubjectMeta,
  TeacherCapacity,
} from '../../types/creditPlan';

/**
 * 채택된 BlockScenario(시나리오 A/B/C 또는 수동 미세조정안)의 실제 placements 및 jointSubjects를 기준으로
 * 과목별 개설 분반 수, 필요 시수, 교과별 교원 시수 과부족을 100% 일치하도록 재산출합니다.
 *
 * - 시나리오 B(+1분반 증설) 또는 시나리오 C(소인수 공동교육과정 전환)를 채택하여
 *   교육과정위원회 보고서(.hwpx)나 심의 소견을 생성할 때 표 1~3의 수치 불일치를 방지합니다.
 */
export function deriveScenarioAnalysis(
  baseAnalysis: DemandAnalysisResult,
  scenario: BlockScenario,
  subjects: SubjectMeta[],
  teacherCapacities: TeacherCapacity[]
): DemandAnalysisResult {
  const sectionCountBySubject = new Map<string, number>();
  for (const p of scenario.placements) {
    sectionCountBySubject.set(p.subjectId, (sectionCountBySubject.get(p.subjectId) ?? 0) + 1);
  }

  const jointSet = new Set<string>(scenario.jointSubjects.map((j) => j.subjectId));
  const summaryBySubject = new Map(baseAnalysis.subjectSummaries.map((s) => [s.subject.id, s]));

  const subjectSummaries: SubjectDemandSummary[] = subjects.map((subject) => {
    const base = summaryBySubject.get(subject.id);
    const applicantCount = base?.applicantCount ?? 0;
    const recommendedSections = base?.recommendedSections ?? 0;
    const isSmallClass = base?.isSmallClass ?? false;
    const isJointCurriculum = jointSet.has(subject.id);
    const effectiveSections = isJointCurriculum ? 0 : (sectionCountBySubject.get(subject.id) ?? 0);
    const avgClassSize =
      effectiveSections > 0 ? Number((applicantCount / effectiveSections).toFixed(1)) : 0;
    const requiredHours = effectiveSections * subject.credits;

    return {
      subject: {
        ...subject,
        isJointCurriculum,
      },
      applicantCount,
      recommendedSections,
      effectiveSections,
      avgClassSize,
      isSmallClass,
      isJointCurriculum,
      requiredHours,
    };
  });

  // 교과별 교원 시수 과부족 재집계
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

  const totalSections = subjectSummaries.reduce((acc, s) => acc + s.effectiveSections, 0);
  const totalRequiredHours = subjectSummaries.reduce((acc, s) => acc + s.requiredHours, 0);
  const totalShortageHours = departmentWorkloads.reduce((acc, d) => acc + d.shortageHours, 0);
  const smallClassSubjects = subjectSummaries.filter((s) => s.isSmallClass);

  return {
    ...baseAnalysis,
    subjectSummaries,
    departmentWorkloads,
    totalSections,
    totalRequiredHours,
    totalShortageHours,
    smallClassSubjects,
  };
}
