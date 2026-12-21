import { describe, expect, it } from 'vitest';
import { verifyBlockSchedule } from '../services/analyzer/conflictVerifier';
import type {
  AnonymizedStudent,
  SectionPlacement,
  SubjectMeta,
  TeacherCapacity,
} from '../types/creditPlan';

describe('conflictVerifier (deterministic bipartite matching)', () => {
  const subjects: SubjectMeta[] = [
    { id: 'SUB_A', name: '물리학Ⅰ', department: '과학', category: '일반선택', credits: 3 },
    { id: 'SUB_B', name: '화학Ⅰ', department: '과학', category: '일반선택', credits: 3 },
    { id: 'SUB_C', name: '생명과학Ⅰ', department: '과학', category: '일반선택', credits: 3 },
  ];

  const teacherCapacities: TeacherCapacity[] = [
    { department: '과학', teacherCount: 2, standardHoursPerTeacher: 16 },
  ];

  it('detects exactly 1 conflict when 3 chosen subjects are squeezed into 2 blocks, and resolves to 0 when moved to block C', () => {
    const students: AnonymizedStudent[] = [
      { anonId: 'S001', choices: ['SUB_A', 'SUB_B', 'SUB_C'] },
    ];

    // All 3 subjects are only in block 0 (A) and block 1 (B)
    const congestedPlacements: SectionPlacement[] = [
      { sectionId: 'SUB_A-1', subjectId: 'SUB_A', sectionIndex: 1, blockIndex: 0 },
      { sectionId: 'SUB_B-1', subjectId: 'SUB_B', sectionIndex: 1, blockIndex: 0 },
      { sectionId: 'SUB_C-1', subjectId: 'SUB_C', sectionIndex: 1, blockIndex: 1 },
    ];

    const reportBefore = verifyBlockSchedule({
      subjects,
      teacherCapacities,
      students,
      placements: congestedPlacements,
      blockCount: 4,
      maxClassSize: 26,
    });

    expect(reportBefore.conflictStudents).toBe(1);
    expect(reportBefore.conflictFreeStudents).toBe(0);
    expect(reportBefore.studentAssignments[0].hasConflict).toBe(true);
    expect(reportBefore.studentAssignments[0].unassignedSubjects.length).toBe(1);

    // Move SUB_B-1 to block 2 (C) -> 0 conflicts!
    const resolvedPlacements: SectionPlacement[] = [
      { sectionId: 'SUB_A-1', subjectId: 'SUB_A', sectionIndex: 1, blockIndex: 0 },
      { sectionId: 'SUB_B-1', subjectId: 'SUB_B', sectionIndex: 1, blockIndex: 2 },
      { sectionId: 'SUB_C-1', subjectId: 'SUB_C', sectionIndex: 1, blockIndex: 1 },
    ];

    const reportAfter = verifyBlockSchedule({
      subjects,
      teacherCapacities,
      students,
      placements: resolvedPlacements,
      blockCount: 4,
      maxClassSize: 26,
    });

    expect(reportAfter.conflictStudents).toBe(0);
    expect(reportAfter.conflictFreeStudents).toBe(1);
    expect(reportAfter.studentAssignments[0].hasConflict).toBe(false);
    expect(Object.keys(reportAfter.studentAssignments[0].blockAssignments)).toHaveLength(3);
  });

  it('detects teacher simultaneous class violations when concurrent department sections exceed teacherCount', () => {
    const students: AnonymizedStudent[] = [
      { anonId: 'S001', choices: ['SUB_A'] },
    ];
    // 3 과학 sections all in block 0, while 과학 teacherCount is 2
    const placements: SectionPlacement[] = [
      { sectionId: 'SUB_A-1', subjectId: 'SUB_A', sectionIndex: 1, blockIndex: 0 },
      { sectionId: 'SUB_B-1', subjectId: 'SUB_B', sectionIndex: 1, blockIndex: 0 },
      { sectionId: 'SUB_C-1', subjectId: 'SUB_C', sectionIndex: 1, blockIndex: 0 },
    ];

    const report = verifyBlockSchedule({
      subjects,
      teacherCapacities,
      students,
      placements,
      blockCount: 4,
      maxClassSize: 26,
    });

    expect(report.teacherViolations).toHaveLength(1);
    expect(report.teacherViolations[0].department).toBe('과학');
    expect(report.teacherViolations[0].concurrentSections).toBe(3);
    expect(report.teacherViolations[0].teacherCount).toBe(2);
  });
});
