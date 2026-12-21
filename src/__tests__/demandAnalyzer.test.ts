import { describe, expect, it } from 'vitest';
import { analyzeDemand } from '../services/analyzer/demandAnalyzer';
import {
  anonymizeStudentRows,
  assertZeroPiiPayload,
  DEFAULT_SIMULATION_CONFIG,
} from '../services/privacy/studentAnonymizer';
import type { AnonymizedStudent, SubjectMeta, TeacherCapacity } from '../types/creditPlan';

describe('demandAnalyzer & Zero-PII gate', () => {
  const subjects: SubjectMeta[] = [
    { id: 'CALC', name: '미적분', department: '수학', category: '일반선택', credits: 4 },
    { id: 'PHY2', name: '물리학Ⅱ', department: '과학', category: '진로선택', credits: 3 },
    { id: 'CHEM1', name: '화학Ⅰ', department: '과학', category: '일반선택', credits: 3 },
  ];

  const teacherCapacities: TeacherCapacity[] = [
    { department: '수학', teacherCount: 1, standardHoursPerTeacher: 6 },
    { department: '과학', teacherCount: 1, standardHoursPerTeacher: 16 },
  ];

  it('calculates exact section counts (27 applicants / cap 26 -> 2 sections, avg 13.5) and small class (<13)', () => {
    const students: AnonymizedStudent[] = [];
    // 27 students pick CALC
    for (let i = 1; i <= 27; i++) {
      const choices = ['CALC'];
      // 11 of them also pick PHY2
      if (i <= 11) choices.push('PHY2');
      // 15 of them also pick CHEM1
      if (i <= 15) choices.push('CHEM1');
      students.push({ anonId: `S${String(i).padStart(3, '0')}`, choices });
    }

    const result = analyzeDemand(subjects, teacherCapacities, students, {
      ...DEFAULT_SIMULATION_CONFIG,
      maxClassSize: 26,
      smallClassThreshold: 13,
    });

    const calc = result.subjectSummaries.find((s) => s.subject.id === 'CALC')!;
    const phy2 = result.subjectSummaries.find((s) => s.subject.id === 'PHY2')!;
    const chem1 = result.subjectSummaries.find((s) => s.subject.id === 'CHEM1')!;

    expect(calc.applicantCount).toBe(27);
    expect(calc.recommendedSections).toBe(2);
    expect(calc.effectiveSections).toBe(2);
    expect(calc.avgClassSize).toBe(13.5);
    expect(calc.isSmallClass).toBe(false);
    expect(calc.requiredHours).toBe(8); // 2 sections * 4 credits

    expect(phy2.applicantCount).toBe(11);
    expect(phy2.recommendedSections).toBe(1);
    expect(phy2.isSmallClass).toBe(true); // 11 < 13

    expect(chem1.applicantCount).toBe(15);
    expect(chem1.isSmallClass).toBe(false);

    // Department teacher workload: 수학 requires 8h vs available 6h -> shortage 2h
    const mathDept = result.departmentWorkloads.find((d) => d.department === '수학')!;
    expect(mathDept.requiredHours).toBe(8);
    expect(mathDept.availableHours).toBe(6);
    expect(mathDept.balanceHours).toBe(-2);
    expect(mathDept.shortageHours).toBe(2);

    // Co-selection matrix symmetry & diagonal check
    const m = result.coSelectionMatrix.matrix;
    expect(m[0][0]).toBe(27);
    expect(m[1][1]).toBe(11);
    expect(m[2][2]).toBe(15);
    for (let i = 0; i < m.length; i++) {
      for (let j = 0; j < m.length; j++) {
        expect(m[i][j]).toBe(m[j][i]);
      }
    }
    // CALC & PHY2 co-selected by 11 students
    expect(m[0][1]).toBe(11);
    // PHY2 & CHEM1 co-selected by 11 students (both single section -> flagged singleSectionRisk)
    expect(m[1][2]).toBe(11);
    const singleRisk = result.coSelectionMatrix.topPairs.find(
      (p) =>
        (p.subjectAId === 'PHY2' && p.subjectBId === 'CHEM1') ||
        (p.subjectAId === 'CHEM1' && p.subjectBId === 'PHY2')
    );
    expect(singleRisk?.isSingleSectionRisk).toBe(true);
  });

  it('blocks PII leakage in Zero-PII runtime guard', () => {
    const anon = anonymizeStudentRows(
      [{ studentId: '20105', name: '김서연', choices: ['미적분', '물리학Ⅰ'] }],
      subjects
    );

    expect(anon.anonymizedStudents[0].anonId).toBe('S001');
    expect(anon.localStudentMap.get('S001')).toEqual({
      studentId: '20105',
      name: '김서연',
    });

    // Safe anonymized payload passes
    expect(() =>
      assertZeroPiiPayload(
        { anonymizedStudentChoices: anon.anonymizedStudents },
        anon.localStudentMap
      )
    ).not.toThrow();

    // Leaking real name throws immediately
    expect(() =>
      assertZeroPiiPayload({ leaked: '김서연 학생 선택' }, anon.localStudentMap)
    ).toThrow(/Zero-PII 차단/);

    // Leaking studentId throws immediately
    expect(() =>
      assertZeroPiiPayload({ leaked: '20105' }, anon.localStudentMap)
    ).toThrow(/Zero-PII 차단/);
  });
});
