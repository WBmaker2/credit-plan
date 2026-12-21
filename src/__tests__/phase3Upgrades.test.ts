import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { analyzeDemand } from '../services/analyzer/demandAnalyzer';
import { verifyBlockSchedule } from '../services/analyzer/conflictVerifier';
import { solveAllScenariosOffline } from '../services/analyzer/localBlockSolver';
import { runBlockSolverAsync } from '../services/analyzer/solverWorkerClient';
import {
  buildAttendanceRosterZip,
  buildTeacherTimetableCsv,
} from '../services/export/attendanceRosterExporter';
import {
  exportZeroPiiProjectBundle,
  parseProjectBundleJson,
} from '../services/export/projectBundleIo';
import {
  DEFAULT_SIMULATION_CONFIG,
  generateRealisticSampleDataset,
} from '../services/privacy/studentAnonymizer';
import type {
  AnonymizedStudent,
  SectionPlacement,
  SubjectMeta,
  TeacherCapacity,
} from '../types/creditPlan';

describe('Phase 3: Global Load Rebalancing, SA+Tabu Metaheuristic, Async Worker, Roster ZIP & Zero-PII Project JSON', () => {
  it('rebalances student assignments across multi-section blocks to eliminate avoidable overflow', () => {
    const subjects: SubjectMeta[] = [
      { id: 'A', name: '과목A', department: '수학', category: '일반선택', credits: 3 },
      { id: 'B', name: '과목B', department: '과학', category: '일반선택', credits: 3 },
    ];
    const teacherCapacities: TeacherCapacity[] = [
      { department: '수학', teacherCount: 2, standardHoursPerTeacher: 16 },
      { department: '과학', teacherCount: 2, standardHoursPerTeacher: 16 },
    ];
    // A has 2 sections (block 0 & block 1), B has 2 sections (block 0 & block 1), cap = 5 each
    // 10 students pick both A and B -> exact balanced split is 5 per section (0 overflow, stdDev = 0)
    const placements: SectionPlacement[] = [
      { sectionId: 'A-1', subjectId: 'A', sectionIndex: 1, blockIndex: 0 },
      { sectionId: 'A-2', subjectId: 'A', sectionIndex: 2, blockIndex: 1 },
      { sectionId: 'B-1', subjectId: 'B', sectionIndex: 1, blockIndex: 0 },
      { sectionId: 'B-2', subjectId: 'B', sectionIndex: 2, blockIndex: 1 },
    ];
    const students: AnonymizedStudent[] = Array.from({ length: 10 }, (_, i) => ({
      anonId: `S${String(i + 1).padStart(3, '0')}`,
      choices: ['A', 'B'],
    }));

    const report = verifyBlockSchedule({
      subjects,
      teacherCapacities,
      students,
      placements,
      blockCount: 2,
      maxClassSize: 5,
    });

    expect(report.conflictStudents).toBe(0);
    expect(report.overCapacitySections).toHaveLength(0);
    expect(report.loadStdDev).toBe(0);
    expect(report.sectionLoads['A-1']).toBe(5);
    expect(report.sectionLoads['A-2']).toBe(5);
    expect(report.sectionLoads['B-1']).toBe(5);
    expect(report.sectionLoads['B-2']).toBe(5);
  });

  it('runs SA+Tabu deep metaheuristic solver with progress callbacks and preserves locked pins', async () => {
    const ds = generateRealisticSampleDataset(160, 20260302, '2022');
    const config = { ...DEFAULT_SIMULATION_CONFIG, blockCount: 4 };
    const analysis = analyzeDemand(ds.subjects, ds.teacherCapacities, ds.anonymizedStudents, config);
    const lockedPin: SectionPlacement = {
      sectionId: 'AIBASIC-1',
      subjectId: 'AIBASIC',
      sectionIndex: 1,
      blockIndex: 2,
      locked: true,
    };

    const progressMarks: number[] = [];
    const job = runBlockSolverAsync({
      subjects: ds.subjects,
      teacherCapacities: ds.teacherCapacities,
      teachers: ds.teachers,
      students: ds.anonymizedStudents,
      analysis,
      config,
      lockedPlacements: [lockedPin],
      mode: 'deep',
      onProgress: (pct) => progressMarks.push(pct),
    });

    const scenarios = await job.promise;
    expect(progressMarks.length).toBeGreaterThanOrEqual(2);
    expect(progressMarks.at(-1)).toBe(100);
    expect(scenarios.current.verification.totalStudents).toBe(160);
    expect(scenarios.current.placements.find((p) => p.sectionId === 'AIBASIC-1')?.blockIndex).toBe(2);
    expect(scenarios.current.verification.conflictStudents).toBeLessThanOrEqual(8);
  });

  it('builds complete attendance roster ZIP with overall CSV, teacher timetable CSV, counseling CSV, and per-section rosters', async () => {
    const ds = generateRealisticSampleDataset(90, 20260302, '2022');
    const config = { ...DEFAULT_SIMULATION_CONFIG, blockCount: 4 };
    const analysis = analyzeDemand(ds.subjects, ds.teacherCapacities, ds.anonymizedStudents, config);
    const scenarios = solveAllScenariosOffline(
      ds.subjects,
      ds.teacherCapacities,
      ds.anonymizedStudents,
      analysis,
      config,
      { teachers: ds.teachers }
    );

    const teacherCsv = buildTeacherTimetableCsv({
      scenario: scenarios.current,
      subjects: ds.subjects,
      teachers: ds.teachers,
      blockCount: config.blockCount,
    });
    expect(teacherCsv).toContain('교사ID,교사명,교과');
    expect(teacherCsv).toContain('최물리');

    const built = await buildAttendanceRosterZip({
      scenario: scenarios.current,
      subjects: ds.subjects,
      teachers: ds.teachers,
      students: ds.anonymizedStudents,
      localStudentMap: ds.localStudentMap,
      config,
      includeRealIdentity: true,
    });

    expect(built.sectionRosterCount).toBe(scenarios.current.placements.length);

    const zip = await JSZip.loadAsync(built.uint8Array);
    expect(zip.file('00_전체_학생별_블록배정표.csv')).not.toBeNull();
    expect(zip.file('01_교사별_담당분반_블록시간표.csv')).not.toBeNull();
    expect(zip.file('02_충돌학생_1대1_상담대안표.csv')).not.toBeNull();

    const rosterEntries = Object.keys(zip.files).filter(
      (k) => k.startsWith('분반별_출석부/') && k.endsWith('.csv')
    );
    expect(rosterEntries).toHaveLength(scenarios.current.placements.length);

    // Real student identity re-joined locally inside attendance roster
    const firstIdentity = ds.localStudentMap.get('S001')!;
    const overallCsv = (await zip.file('00_전체_학생별_블록배정표.csv')?.async('string')) ?? '';
    expect(overallCsv).toContain(firstIdentity.name);
    expect(overallCsv).toContain(firstIdentity.studentId);
  });

  it('exports and round-trip restores Zero-PII .creditplan.json project bundle with strict Zod validation', () => {
    const ds = generateRealisticSampleDataset(60, 20260302, '2022');
    const config = {
      ...DEFAULT_SIMULATION_CONFIG,
      blockAllowedCredits: { 0: [4], 1: [3] },
    };
    const analysis = analyzeDemand(ds.subjects, ds.teacherCapacities, ds.anonymizedStudents, config);
    const scenarios = solveAllScenariosOffline(
      ds.subjects,
      ds.teacherCapacities,
      ds.anonymizedStudents,
      analysis,
      config,
      { teachers: ds.teachers }
    );
    // Lock first placement to verify round-trip preservation
    scenarios.current.placements[0].locked = true;

    const exported = exportZeroPiiProjectBundle({
      dataSourceLabel: '테스트 데이터셋',
      config,
      subjects: ds.subjects,
      teacherCapacities: ds.teacherCapacities,
      teachers: ds.teachers,
      anonymizedStudents: ds.anonymizedStudents,
      localStudentMap: ds.localStudentMap,
      scenarios,
      activeScenarioKey: 'expand',
      committeeReport: null,
    });

    // Zero-PII check: none of the real student names or student IDs appear in the exported JSON
    for (const identity of ds.localStudentMap.values()) {
      expect(exported.jsonText).not.toContain(identity.name);
      expect(exported.jsonText).not.toContain(identity.studentId);
    }

    // Round-trip Zod parse check
    const { bundle, restoredConfig } = parseProjectBundleJson(exported.jsonText);
    expect(bundle.format).toBe('credit-plan-project');
    expect(bundle.activeScenarioKey).toBe('expand');
    expect(bundle.teachers).toHaveLength(ds.teachers.length);
    expect(bundle.savedScenarios?.current.placements[0].locked).toBe(true);
    expect(restoredConfig.blockAllowedCredits).toEqual({ 0: [4], 1: [3] });

    // Invalid JSON rejected clearly
    expect(() => parseProjectBundleJson('{"format":"unknown"}')).toThrow(/스키마 검증 실패/);
  });
});
