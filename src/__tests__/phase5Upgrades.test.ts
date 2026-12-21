import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { analyzeDemand } from '../services/analyzer/demandAnalyzer';
import { verifyBlockSchedule } from '../services/analyzer/conflictVerifier';
import { solveAllScenariosOffline } from '../services/analyzer/localBlockSolver';
import { suggestConflictResolutions } from '../services/analyzer/conflictAdvisor';
import { DEFAULT_GRADUATION_BASELINE } from '../services/analyzer/graduationCreditValidator';
import { buildDefaultOtherGradeWorkloads } from '../services/analyzer/multiGradePool';
import { buildAttendanceRosterZip } from '../services/export/attendanceRosterExporter';
import { buildCreditReportHwpx } from '../services/export/creditReportHwpxBuilder';
import {
  buildIntegratedExcelWorkbook,
  parseExcelToCsv,
} from '../services/export/excelWorkbookIo';
import {
  exportZeroPiiProjectBundle,
  parseProjectBundleJson,
} from '../services/export/projectBundleIo';
import {
  buildStudentTimetableCardsHwpx,
  extractHomeroomCode,
} from '../services/export/studentCardsHwpxBuilder';
import { buildOfflineCommitteeReport } from '../services/gemini/creditPlanPipeline';
import {
  DEFAULT_SIMULATION_CONFIG,
  generateRealisticSampleDataset,
} from '../services/privacy/studentAnonymizer';
import type {
  SimulationConfig,
  StudentChoiceChangeLog,
  TeacherProfile,
} from '../types/creditPlan';

describe('Phase 5 Upgrades: Bundle v4, Teacher Unavailable/Overload, Closed-Loop Swap, Excel(.xlsx) & Student Cards HWPX', () => {
  it('preserves all Phase 4/5 fields in .creditplan.json v4 without leaking PII', () => {
    const ds = generateRealisticSampleDataset(60, 20260501, '2022');
    const analysis = analyzeDemand(
      ds.subjects,
      ds.teacherCapacities,
      ds.anonymizedStudents,
      DEFAULT_SIMULATION_CONFIG
    );
    const otherGradeWorkloads = buildDefaultOtherGradeWorkloads(analysis);
    const config: SimulationConfig = {
      ...DEFAULT_SIMULATION_CONFIG,
      homebaseCapacity: 75,
      optimizeHomebaseOverflow: true,
      otherGradeWorkloads,
      graduationBaseline: {
        ...DEFAULT_GRADUATION_BASELINE,
        targetMinElectiveCredits: 10,
      },
      hwpxTemplateMode: 'draft',
    };
    const teachers: TeacherProfile[] = ds.teachers.map((t, idx) =>
      idx === 0 ? { ...t, otherGradeHours: 6, unavailableBlocks: [0, 2] } : t
    );
    const scenarios = solveAllScenariosOffline(
      ds.subjects,
      ds.teacherCapacities,
      ds.anonymizedStudents,
      analysis,
      config,
      { teachers, mode: 'fast' }
    );
    const logs: StudentChoiceChangeLog[] = [
      {
        id: 'chg-1',
        timestamp: '2026. 12. 21. 오후 10:30:00',
        anonId: 'S001',
        droppedSubjectId: 'PHY',
        droppedSubjectName: '물리학',
        addedSubjectId: 'BIO',
        addedSubjectName: '생명과학',
        note: '충돌 해소 1:1 정정',
      },
    ];

    const exported = exportZeroPiiProjectBundle({
      dataSourceLabel: 'Phase5 테스트셋',
      config,
      subjects: ds.subjects,
      teacherCapacities: ds.teacherCapacities,
      teachers,
      anonymizedStudents: ds.anonymizedStudents,
      localStudentMap: ds.localStudentMap,
      scenarios,
      activeScenarioKey: 'current',
      committeeReport: null,
      choiceChangeLogs: logs,
    });

    const { bundle, restoredConfig } = parseProjectBundleJson(exported.jsonText);
    expect(bundle.version).toBe('4.0');
    expect(restoredConfig.homebaseCapacity).toBe(75);
    expect(restoredConfig.optimizeHomebaseOverflow).toBe(true);
    expect(restoredConfig.hwpxTemplateMode).toBe('draft');
    expect(restoredConfig.otherGradeWorkloads?.length).toBe(otherGradeWorkloads.length);
    expect(restoredConfig.graduationBaseline?.targetMinElectiveCredits).toBe(10);
    expect(bundle.teachers[0].otherGradeHours).toBe(6);
    expect(bundle.teachers[0].unavailableBlocks).toEqual([0, 2]);
    expect(bundle.choiceChangeLogs).toHaveLength(1);
    expect(bundle.choiceChangeLogs[0].addedSubjectId).toBe('BIO');

    // Zero-PII 확인
    const firstIdentity = ds.localStudentMap.get('S001');
    if (firstIdentity) {
      expect(exported.jsonText).not.toContain(firstIdentity.name);
      expect(exported.jsonText).not.toContain(firstIdentity.studentId);
    }
  });

  it('detects and avoids teacher unavailable blocks and combined-grade hour overloads', () => {
    const subjects = [
      { id: 'PHY', name: '물리학', department: '과학', category: '일반선택' as const, credits: 3 },
      { id: 'CHEM', name: '화학', department: '과학', category: '일반선택' as const, credits: 3 },
    ];
    const teacherCapacities = [
      { department: '과학', teacherCount: 2, standardHoursPerTeacher: 16 },
    ];
    const teachers: TeacherProfile[] = [
      {
        id: 'T01',
        name: '김물리',
        department: '과학',
        subjectIds: ['PHY'],
        maxHours: 16,
        otherGradeHours: 14, // +3학점 배정 시 17h -> 1h 초과 탐지되어야 함
        unavailableBlocks: [0, 1], // A, B블록 불가 -> C 또는 D블록 배치 필요
      },
      {
        id: 'T02',
        name: '이화학',
        department: '과학',
        subjectIds: ['CHEM'],
        maxHours: 16,
        otherGradeHours: 6,
      },
    ];
    const students = [
      { anonId: 'S001', choices: ['PHY', 'CHEM'] },
      { anonId: 'S002', choices: ['PHY', 'CHEM'] },
    ];
    const config: SimulationConfig = {
      ...DEFAULT_SIMULATION_CONFIG,
      blockCount: 4,
    };

    // 강제로 불가 블록(A=0)에 배치 시 위반 탐지 검증
    const badVer = verifyBlockSchedule({
      subjects,
      teacherCapacities,
      teachers,
      students,
      placements: [
        { sectionId: 'PHY-1', subjectId: 'PHY', sectionIndex: 1, blockIndex: 0 },
        { sectionId: 'CHEM-1', subjectId: 'CHEM', sectionIndex: 1, blockIndex: 1 },
      ],
      blockCount: 4,
      maxClassSize: 26,
    });
    expect(badVer.teacherUnavailableViolations).toHaveLength(1);
    expect(badVer.teacherUnavailableViolations[0].teacherId).toBe('T01');
    expect(badVer.teacherOverloadViolations).toHaveLength(1);
    expect(badVer.teacherOverloadViolations[0].excessHours).toBe(1);

    // 솔버 실행 시 T01의 불가 블록(0, 1)을 회피해 C(2) 또는 D(3)에 배치하는지 검증
    const analysis = analyzeDemand(subjects, teacherCapacities, students, config);
    const solved = solveAllScenariosOffline(
      subjects,
      teacherCapacities,
      students,
      analysis,
      config,
      { teachers, mode: 'fast' }
    );
    const phyPlacement = solved.current.placements.find((p) => p.subjectId === 'PHY');
    expect(phyPlacement).toBeDefined();
    expect([2, 3]).toContain(phyPlacement!.blockIndex);
    expect(solved.current.verification.teacherUnavailableViolations).toHaveLength(0);
    expect(solved.current.verification.conflictStudents).toBe(0);
  });

  it('supports closed-loop 1:1 conflict swap that immediately resolves a student conflict', () => {
    const subjects = [
      { id: 'A', name: '과목A', department: '수학', category: '일반선택' as const, credits: 3 },
      { id: 'B', name: '과목B', department: '수학', category: '일반선택' as const, credits: 3 },
      { id: 'C', name: '과목C', department: '수학', category: '일반선택' as const, credits: 3 },
    ];
    const teacherCapacities = [{ department: '수학', teacherCount: 3, standardHoursPerTeacher: 16 }];
    const students = [{ anonId: 'S001', choices: ['A', 'B'] }];
    // A와 B가 둘 다 0블록에 몰려 충돌, C는 1블록에 개설
    const placements = [
      { sectionId: 'A-1', subjectId: 'A', sectionIndex: 1, blockIndex: 0 },
      { sectionId: 'B-1', subjectId: 'B', sectionIndex: 1, blockIndex: 0 },
      { sectionId: 'C-1', subjectId: 'C', sectionIndex: 1, blockIndex: 1 },
    ];
    const before = verifyBlockSchedule({
      subjects,
      teacherCapacities,
      students,
      placements,
      blockCount: 3,
      maxClassSize: 26,
    });
    expect(before.conflictStudents).toBe(1);

    const advice = suggestConflictResolutions({
      student: students[0],
      assignment: before.studentAssignments[0],
      scenario: {
        key: 'current',
        title: '테스트',
        subtitle: '',
        description: '',
        placements,
        expandedSubjects: [],
        jointSubjects: [],
        source: 'offline',
        verification: before,
      },
      subjects,
      blockCount: 3,
      maxClassSize: 26,
    });
    expect(advice.suggestions.length).toBeGreaterThan(0);

    // 1순위 대안 즉시 적용
    const top = advice.suggestions[0];
    const updatedStudents = [
      {
        anonId: 'S001',
        choices: students[0].choices.map((id) =>
          id === top.dropSubjectId ? top.addSubjectId : id
        ),
      },
    ];
    const after = verifyBlockSchedule({
      subjects,
      teacherCapacities,
      students: updatedStudents,
      placements,
      blockCount: 3,
      maxClassSize: 26,
    });
    expect(after.conflictStudents).toBe(0);
  });

  it('builds a 6-sheet integrated .xlsx workbook and round-trips it cleanly via parseExcelToCsv', async () => {
    const ds = generateRealisticSampleDataset(40, 20260502, '2022');
    const analysis = analyzeDemand(
      ds.subjects,
      ds.teacherCapacities,
      ds.anonymizedStudents,
      DEFAULT_SIMULATION_CONFIG
    );
    const scenarios = solveAllScenariosOffline(
      ds.subjects,
      ds.teacherCapacities,
      ds.anonymizedStudents,
      analysis,
      DEFAULT_SIMULATION_CONFIG,
      { teachers: ds.teachers, mode: 'fast' }
    );

    const built = await buildIntegratedExcelWorkbook({
      analysis,
      scenario: scenarios.current,
      subjects: ds.subjects,
      teacherCapacities: ds.teacherCapacities,
      teachers: ds.teachers,
      students: ds.anonymizedStudents,
      localStudentMap: ds.localStudentMap,
      config: DEFAULT_SIMULATION_CONFIG,
      choiceChangeLogs: [
        {
          id: 'log-1',
          timestamp: '2026-12-21',
          anonId: 'S001',
          droppedSubjectId: 'PHY',
          droppedSubjectName: '물리학',
          addedSubjectId: 'BIO',
          addedSubjectName: '생명과학',
          note: '테스트 정정',
        },
      ],
      includeRealIdentity: true,
    });

    expect(built.filename.endsWith('.xlsx')).toBe(true);
    expect(built.sheetNames).toEqual([
      '전체학생배정표',
      '이동수업블록편성',
      '교사별시간표',
      '교과시수및강사',
      '충돌학생상담대안',
      '수강정정이력',
    ]);
    expect(built.uint8Array.byteLength).toBeGreaterThan(2000);

    // parseExcelToCsv 왕복 읽기 검증
    const parsedDefault = await parseExcelToCsv(built.uint8Array);
    expect(parsedDefault.sheetNames).toHaveLength(6);
    expect(parsedDefault.selectedSheetName).toBe('전체학생배정표');
    expect(parsedDefault.csvText).toContain('학번,성명,익명코드');
    expect(parsedDefault.rowCount).toBe(40);

    const parsedLogs = await parseExcelToCsv(built.uint8Array, '수강정정이력');
    expect(parsedLogs.selectedSheetName).toBe('수강정정이력');
    expect(parsedLogs.csvText).toContain('물리학');
    expect(parsedLogs.csvText).toContain('생명과학');
  });

  it('builds student personal timetable cards .hwpx with homeroom filtering & OCF mimetype STORE', async () => {
    const ds = generateRealisticSampleDataset(45, 20260503, '2022');
    const analysis = analyzeDemand(
      ds.subjects,
      ds.teacherCapacities,
      ds.anonymizedStudents,
      DEFAULT_SIMULATION_CONFIG
    );
    const scenarios = solveAllScenariosOffline(
      ds.subjects,
      ds.teacherCapacities,
      ds.anonymizedStudents,
      analysis,
      DEFAULT_SIMULATION_CONFIG,
      { teachers: ds.teachers, mode: 'fast' }
    );

    const sampleId = ds.localStudentMap.get('S001')?.studentId;
    const hr = extractHomeroomCode(sampleId);
    expect(hr).toMatch(/^\d+-\d+반$/);

    const built = await buildStudentTimetableCardsHwpx({
      scenario: scenarios.current,
      subjects: ds.subjects,
      teachers: ds.teachers,
      localStudentMap: ds.localStudentMap,
      config: DEFAULT_SIMULATION_CONFIG,
      homeroomFilter: hr,
      includeRealIdentity: true,
    });

    expect(built.filename).toContain('.hwpx');
    expect(built.studentCount).toBeGreaterThan(0);
    expect(built.studentCount).toBeLessThanOrEqual(45);

    const zip = await JSZip.loadAsync(built.uint8Array);
    const mimetype = await zip.file('mimetype')?.async('string');
    expect(mimetype).toBe('application/hwp+zip');
    const sectionXml = await zip.file('Contents/section0.xml')?.async('string');
    expect(sectionXml).toContain('개인별 이동수업 시간표 확인서');
    expect(sectionXml).toContain('홈베이스');
    expect(sectionXml).toContain('절 취 선');
  });

  it('includes 3-scenario comparison table & teacher names in report .hwpx and change logs in roster ZIP', async () => {
    const ds = generateRealisticSampleDataset(50, 20260504, '2022');
    const analysis = analyzeDemand(
      ds.subjects,
      ds.teacherCapacities,
      ds.anonymizedStudents,
      DEFAULT_SIMULATION_CONFIG
    );
    const scenarios = solveAllScenariosOffline(
      ds.subjects,
      ds.teacherCapacities,
      ds.anonymizedStudents,
      analysis,
      DEFAULT_SIMULATION_CONFIG,
      { teachers: ds.teachers, mode: 'fast' }
    );
    const report = buildOfflineCommitteeReport(
      analysis,
      scenarios.current,
      DEFAULT_SIMULATION_CONFIG,
      ds.subjects,
      ds.teacherCapacities
    );

    const hwpx = await buildCreditReportHwpx({
      analysis,
      scenario: scenarios.current,
      allScenarios: scenarios,
      subjects: ds.subjects,
      teacherCapacities: ds.teacherCapacities,
      teachers: ds.teachers,
      report,
      config: DEFAULT_SIMULATION_CONFIG,
      templateMode: 'committee',
    });

    const hwpxZip = await JSZip.loadAsync(hwpx.uint8Array);
    const sectionXml = await hwpxZip.file('Contents/section0.xml')?.async('string');
    expect(sectionXml).toContain('4-1. 3종 편성 시나리오 의사결정 비교 요약');
    expect(sectionXml).toContain('(채택)');
    expect(sectionXml).toContain(ds.teachers[0].name);

    const rosterZipResult = await buildAttendanceRosterZip({
      scenario: scenarios.current,
      subjects: ds.subjects,
      teachers: ds.teachers,
      students: ds.anonymizedStudents,
      localStudentMap: ds.localStudentMap,
      config: DEFAULT_SIMULATION_CONFIG,
      choiceChangeLogs: [
        {
          id: 'c1',
          timestamp: '2026-12-21',
          anonId: 'S001',
          droppedSubjectId: 'PHY',
          droppedSubjectName: '물리학',
          addedSubjectId: 'CHEM',
          addedSubjectName: '화학',
          note: '상담 정정',
        },
      ],
    });
    const rZip = await JSZip.loadAsync(rosterZipResult.uint8Array);
    const logCsv = await rZip.file('03_수강정정_반영이력.csv')?.async('string');
    expect(logCsv).toContain('물리학');
    expect(logCsv).toContain('화학');
  });
});
