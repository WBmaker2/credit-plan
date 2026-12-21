import type {
  AnonymizedStudent,
  GraduationAuditReport,
  GraduationCreditBaseline,
  StudentGraduationAudit,
  SubjectMeta,
} from '../../types/creditPlan';

/**
 * 2022 개정 고등학교 교육과정 총론 교과(군)별 필수 이수 학점 기준 (총 192학점 = 교과 174 + 창체 18)
 */
export const CURRICULUM_2022_REQUIRED_GROUP_CREDITS: Record<string, number> = {
  국어: 8,
  수학: 8,
  영어: 8,
  사회: 8, // 통합사회 기준 (한국사 6학점 별도)
  과학: 10, // 통합과학 + 과학탐구실험
  생활교양: 16, // 기술·가정 / 정보 / 제2외국어 / 한문 / 교양 합산
};

export const DEFAULT_GRADUATION_BASELINE: GraduationCreditBaseline = {
  targetMinElectiveCredits: 9,
  targetMaxElectiveCredits: 12,
  // 1학년 공통과목 + 2·3학년 학교지정 필수과목으로 기본 확보되는 교과군별 학점 예시
  completedByGroup: {
    국어: 8,
    수학: 8,
    영어: 8,
    사회: 8,
    과학: 10,
    생활교양: 13, // 1학년 정보/기초 등 13학점 확보 → 선택에서 제2외국어·정보·교양 3학점 추가 필요 시나리오 점검 가능
  },
  // 본 선택과목군 외 3개년 누적 고정 학점 (1학년 공통 + 2·3학년 필수 + 창체 18 = 183학점)
  otherFixedTotalCredits: 183,
};

/** 2022/2015 개정 과목 위계(선수 권장 과목) 규칙 */
const PREREQUISITE_RULES: { targetNames: string[]; recommendedNames: string[]; note: string }[] = [
  {
    targetNames: ['역학과 에너지', '물리학Ⅱ'],
    recommendedNames: ['물리학', '물리학Ⅰ'],
    note: '물리학(Ⅰ) 선행 또는 병행 이수 권장',
  },
  {
    targetNames: ['물질과 에너지', '화학Ⅱ'],
    recommendedNames: ['화학', '화학Ⅰ'],
    note: '화학(Ⅰ) 선행 또는 병행 이수 권장',
  },
  {
    targetNames: ['세포와 물질대사', '생명과학Ⅱ'],
    recommendedNames: ['생명과학', '생명과학Ⅰ'],
    note: '생명과학(Ⅰ) 선행 또는 병행 이수 권장',
  },
  {
    targetNames: ['미적분Ⅱ'],
    recommendedNames: ['미적분Ⅰ', '대수'],
    note: '대수·미적분Ⅰ 선행 또는 병행 이수 권장',
  },
];

function mapDepartmentToCurriculumGroup(department: string): string {
  if (['제2외국어', '정보', '교양', '기술·가정', '한문', '기타'].includes(department)) {
    return '생활교양';
  }
  return department;
}

/**
 * 2022 개정 192학점 이수 및 교과군 필수 이수 학점 전수 검증기 (graduationCreditValidator.ts)
 */
export function validateStudentGraduationCredits(params: {
  students: AnonymizedStudent[];
  subjects: SubjectMeta[];
  baseline?: GraduationCreditBaseline;
}): GraduationAuditReport {
  const { students, subjects, baseline = DEFAULT_GRADUATION_BASELINE } = params;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));

  const studentAudits: StudentGraduationAudit[] = [];
  const groupShortfallCounts: Record<string, number> = {};
  let underCreditCount = 0;
  let overCreditCount = 0;
  let prerequisiteWarningCount = 0;

  for (const st of students) {
    const uniqueIds = Array.from(new Set(st.choices));
    const chosenSubjects = uniqueIds
      .map((id) => subjectMap.get(id))
      .filter((s): s is SubjectMeta => Boolean(s));

    const chosenCredits = chosenSubjects.reduce((sum, s) => sum + s.credits, 0);
    const projectedTotalCredits = baseline.otherFixedTotalCredits + chosenCredits;

    let creditRangeStatus: 'ok' | 'under' | 'over' = 'ok';
    if (chosenCredits < baseline.targetMinElectiveCredits) {
      creditRangeStatus = 'under';
      underCreditCount += 1;
    } else if (chosenCredits > baseline.targetMaxElectiveCredits) {
      creditRangeStatus = 'over';
      overCreditCount += 1;
    }

    // 교과군별 누적 학점 계산
    const addedByGroup: Record<string, number> = {};
    for (const s of chosenSubjects) {
      const grp = mapDepartmentToCurriculumGroup(s.department);
      addedByGroup[grp] = (addedByGroup[grp] ?? 0) + s.credits;
    }

    const shortfallGroups: { group: string; current: number; required: number; gap: number }[] = [];
    for (const [grp, required] of Object.entries(CURRICULUM_2022_REQUIRED_GROUP_CREDITS)) {
      const base = baseline.completedByGroup[grp] ?? 0;
      const total = base + (addedByGroup[grp] ?? 0);
      if (total < required) {
        shortfallGroups.push({
          group: grp,
          current: total,
          required,
          gap: required - total,
        });
        groupShortfallCounts[grp] = (groupShortfallCounts[grp] ?? 0) + 1;
      }
    }

    // 과목 위계(선수 권장) 체크
    const chosenNameSet = new Set(chosenSubjects.map((s) => s.name));
    const prerequisiteWarnings: string[] = [];
    for (const rule of PREREQUISITE_RULES) {
      const pickedTarget = rule.targetNames.find((n) => chosenNameSet.has(n));
      if (!pickedTarget) continue;
      const hasPre = rule.recommendedNames.some((n) => chosenNameSet.has(n));
      if (!hasPre) {
        prerequisiteWarnings.push(`${pickedTarget}: ${rule.note}`);
      }
    }
    if (prerequisiteWarnings.length > 0) {
      prerequisiteWarningCount += 1;
    }

    const hasRisk =
      creditRangeStatus !== 'ok' ||
      projectedTotalCredits < 192 ||
      shortfallGroups.length > 0 ||
      prerequisiteWarnings.length > 0;

    studentAudits.push({
      anonId: st.anonId,
      chosenCredits,
      projectedTotalCredits,
      creditRangeStatus,
      shortfallGroups,
      prerequisiteWarnings,
      hasRisk,
    });
  }

  const atRiskStudents = studentAudits.filter((a) => a.hasRisk).length;
  const compliantStudents = students.length - atRiskStudents;
  const complianceRate =
    students.length > 0 ? Number(((compliantStudents / students.length) * 100).toFixed(1)) : 100;

  return {
    totalStudents: students.length,
    compliantStudents,
    atRiskStudents,
    complianceRate,
    underCreditCount,
    overCreditCount,
    prerequisiteWarningCount,
    groupShortfallCounts,
    studentAudits,
  };
}
