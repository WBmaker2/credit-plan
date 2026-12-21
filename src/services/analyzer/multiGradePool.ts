import type {
  DemandAnalysisResult,
  MultiGradeDepartmentPool,
  MultiGradePoolReport,
  OtherGradeWorkload,
  OverloadedTeacherAlert,
  TeacherProfile,
  TeacherWorkloadSummary,
} from '../../types/creditPlan';

/**
 * 1학년 공통 + 3학년 선택(타 학년) 시수 기본 프리셋 생성 (10학급 규모 일반고 기준)
 */
export function buildDefaultOtherGradeWorkloads(
  scenarioAnalysis: DemandAnalysisResult
): OtherGradeWorkload[] {
  const presets: Record<string, { g1: number; other: number; totalTeachers: number }> = {
    수학: { g1: 40, other: 28, totalTeachers: 8 },
    과학: { g1: 40, other: 30, totalTeachers: 9 },
    사회: { g1: 40, other: 27, totalTeachers: 8 },
    영어: { g1: 40, other: 24, totalTeachers: 6 },
    국어: { g1: 40, other: 24, totalTeachers: 6 },
    제2외국어: { g1: 0, other: 9, totalTeachers: 2 },
    정보: { g1: 10, other: 6, totalTeachers: 2 },
    기타: { g1: 12, other: 6, totalTeachers: 3 },
  };

  return scenarioAnalysis.departmentWorkloads.map((d) => {
    const p = presets[d.department];
    return {
      department: d.department,
      grade1CommonHours: p?.g1 ?? 0,
      otherElectiveHours: p?.other ?? Math.round(d.requiredHours * 0.6),
      schoolTotalTeachers: Math.max(d.teacherCount, p?.totalTeachers ?? d.teacherCount + 2),
    };
  });
}

/**
 * 다학년 통합 교원 시수 풀 분석기 (multiGradePool.ts)
 * - 1학년 공통과목 + 현재 학년 선택과목(채택 시나리오) + 타 학년 선택과목 시수를 교과별로 합산
 * - 개별 교사의 타 학년 기배정 시수 + 현재 학년 배정 시수 합계가 최대 시수를 초과하는지 점검
 */
export function analyzeMultiGradePool(params: {
  scenarioAnalysis: DemandAnalysisResult;
  teachers: TeacherProfile[];
  teacherWorkloads: TeacherWorkloadSummary[];
  otherGradeWorkloads?: OtherGradeWorkload[];
}): MultiGradePoolReport {
  const { scenarioAnalysis, teachers, teacherWorkloads, otherGradeWorkloads } = params;
  const effectiveOther =
    otherGradeWorkloads && otherGradeWorkloads.length > 0
      ? otherGradeWorkloads
      : buildDefaultOtherGradeWorkloads(scenarioAnalysis);

  const otherMap = new Map(effectiveOther.map((o) => [o.department, o]));
  const departments: MultiGradeDepartmentPool[] = [];

  for (const d of scenarioAnalysis.departmentWorkloads) {
    const extra = otherMap.get(d.department);
    const grade1CommonHours = extra?.grade1CommonHours ?? 0;
    const otherElectiveHours = extra?.otherElectiveHours ?? 0;
    const schoolTotalTeachers = Math.max(
      d.teacherCount,
      extra?.schoolTotalTeachers ?? d.teacherCount
    );
    const standardHoursPerTeacher = d.standardHoursPerTeacher;
    const totalAvailableHours = schoolTotalTeachers * standardHoursPerTeacher;
    const combinedRequiredHours = grade1CommonHours + d.requiredHours + otherElectiveHours;
    const combinedBalanceHours = totalAvailableHours - combinedRequiredHours;
    const combinedShortageHours = Math.max(0, -combinedBalanceHours);
    const recommendedTotalInstructors =
      combinedShortageHours > 0
        ? Number((combinedShortageHours / Math.max(1, standardHoursPerTeacher)).toFixed(1))
        : 0;

    departments.push({
      department: d.department,
      schoolTotalTeachers,
      standardHoursPerTeacher,
      totalAvailableHours,
      grade1CommonHours,
      currentGradeElectiveHours: d.requiredHours,
      otherElectiveHours,
      combinedRequiredHours,
      combinedBalanceHours,
      combinedShortageHours,
      recommendedTotalInstructors,
    });
  }

  departments.sort((a, b) => a.combinedBalanceHours - b.combinedBalanceHours);

  // 개별 교사별 전 학년 통합 시수 초과 경보
  const wlMap = new Map(teacherWorkloads.map((w) => [w.teacherId, w]));
  const overloadedTeachers: OverloadedTeacherAlert[] = [];
  for (const t of teachers) {
    const otherH = t.otherGradeHours ?? 0;
    const currH = wlMap.get(t.id)?.assignedHours ?? 0;
    const totalH = otherH + currH;
    if (totalH > t.maxHours) {
      overloadedTeachers.push({
        teacherId: t.id,
        teacherName: t.name,
        department: t.department,
        otherGradeHours: otherH,
        currentElectiveHours: currH,
        totalHours: totalH,
        maxHours: t.maxHours,
        excessHours: totalH - t.maxHours,
      });
    }
  }
  overloadedTeachers.sort((a, b) => b.excessHours - a.excessHours);

  const totalCombinedRequiredHours = departments.reduce((s, d) => s + d.combinedRequiredHours, 0);
  const totalCombinedAvailableHours = departments.reduce((s, d) => s + d.totalAvailableHours, 0);
  const totalCombinedShortageHours = departments.reduce((s, d) => s + d.combinedShortageHours, 0);

  return {
    departments,
    totalCombinedRequiredHours,
    totalCombinedAvailableHours,
    totalCombinedShortageHours,
    overloadedTeachers,
  };
}
