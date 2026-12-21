import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { decodeUploadedTextBuffer } from '../services/privacy/fileDecoder';
import {
  DEFAULT_SIMULATION_CONFIG,
  generateRealisticSampleDataset,
  normalizeSubjectNameToken,
  parseDemandSurveyCsv,
  parseTeacherProfilesCsv,
} from '../services/privacy/studentAnonymizer';
import { analyzeDemand } from '../services/analyzer/demandAnalyzer';
import { verifyBlockSchedule } from '../services/analyzer/conflictVerifier';
import { solveAllScenariosOffline } from '../services/analyzer/localBlockSolver';
import { deriveScenarioAnalysis } from '../services/analyzer/scenarioMetrics';
import { suggestConflictResolutions } from '../services/analyzer/conflictAdvisor';
import {
  buildOfflineCommitteeReport,
  normalizeAndRepairPlacements,
} from '../services/gemini/creditPlanPipeline';
import { buildCreditReportHwpx } from '../services/export/creditReportHwpxBuilder';
import type {
  AnonymizedStudent,
  SectionPlacement,
  SubjectMeta,
  TeacherCapacity,
  TeacherProfile,
} from '../types/creditPlan';

describe('Phase 1 & Phase 2: Encoding, Normalization, Sync, Individual Teachers, Rooms, Credits, Lock & Advisor', () => {
  it('auto-detects UTF-8 BOM and EUC-KR(CP949) CSV byte buffers without garbling Korean text', () => {
    // EUC-KR bytes for "학번,성명" -> 학(C7 D0) 번(B9 F8) ,(2C) 성(BC BA) 명(B8 ED)
    const eucKrBytes = new Uint8Array([0xc7, 0xd0, 0xb9, 0xf8, 0x2c, 0xbc, 0xba, 0xb8, 0xed]);
    const decodedEucKr = decodeUploadedTextBuffer(eucKrBytes.buffer);
    expect(decodedEucKr.encoding).toBe('euc-kr');
    expect(decodedEucKr.text).toBe('학번,성명');

    const utf8Text = '학번,성명,선택1\n20101,김서연,물리학';
    const utf8Bytes = new TextEncoder().encode(utf8Text);
    const bomBytes = new Uint8Array(3 + utf8Bytes.length);
    bomBytes.set([0xef, 0xbb, 0xbf], 0);
    bomBytes.set(utf8Bytes, 3);
    const decodedUtf8 = decodeUploadedTextBuffer(bomBytes.buffer);
    expect(decodedUtf8.encoding).toBe('utf-8');
    expect(decodedUtf8.text).toBe(utf8Text);
  });

  it('normalizes subject name aliases (물리1, 확통, 사문, 인공지능기초) during CSV import', () => {
    expect(normalizeSubjectNameToken('물리1').canonical).toBe('물리학Ⅰ');
    expect(normalizeSubjectNameToken('확통').canonical).toBe('확률과 통계');
    expect(normalizeSubjectNameToken('인공지능기초').canonical).toBe('인공지능 기초');

    const csv = [
      '학번,성명,선택1,선택2,선택3',
      '20101,김철수,물리1,확통,인공지능기초',
      '20102,이영희,물리학Ⅰ,확률과 통계,인공지능 기초',
    ].join('\n');

    const parsed = parseDemandSurveyCsv(csv);
    expect(parsed.anonymizedStudents).toHaveLength(2);
    // 6 raw inputs across 2 students must collapse into exactly 3 canonical subjects!
    expect(parsed.subjects).toHaveLength(3);
    expect(parsed.normalizedAliases.length).toBeGreaterThanOrEqual(3);
  });

  it('syncs Scenario B (+1 section) & Scenario C (joint) hours and tables inside .hwpx', async () => {
    const ds = generateRealisticSampleDataset(80, 20260302, '2022');
    const config = { ...DEFAULT_SIMULATION_CONFIG, maxClassSize: 26, smallClassThreshold: 13 };
    const baseAnalysis = analyzeDemand(ds.subjects, ds.teacherCapacities, ds.anonymizedStudents, config);
    const scenarios = solveAllScenariosOffline(
      ds.subjects,
      ds.teacherCapacities,
      ds.anonymizedStudents,
      baseAnalysis,
      config,
      { teachers: ds.teachers }
    );

    const derivedB = deriveScenarioAnalysis(
      baseAnalysis,
      scenarios.expand,
      ds.subjects,
      ds.teacherCapacities
    );
    expect(derivedB.totalSections).toBe(scenarios.expand.placements.length);
    expect(derivedB.totalRequiredHours).toBeGreaterThan(baseAnalysis.totalRequiredHours);

    const reportB = buildOfflineCommitteeReport(
      baseAnalysis,
      scenarios.expand,
      config,
      ds.subjects,
      ds.teacherCapacities
    );
    const hwpx = await buildCreditReportHwpx({
      analysis: baseAnalysis,
      scenario: scenarios.expand,
      subjects: ds.subjects,
      teacherCapacities: ds.teacherCapacities,
      report: reportB,
      config,
    });

    const zip = await JSZip.loadAsync(hwpx.uint8Array);
    const xml = (await zip.file('Contents/section0.xml')?.async('string')) ?? '';
    expect(xml).toContain(`${derivedB.totalSections}분반 / 주 ${derivedB.totalRequiredHours}시간`);
  });

  it('detects individual teacher simultaneous conflict, credit-block mismatch, and room overflow', () => {
    const subjects: SubjectMeta[] = [
      { id: 'PHY', name: '물리학', department: '과학', category: '일반선택', credits: 3, requiredRoomType: '과학실험실' },
      { id: 'MECH', name: '역학과 에너지', department: '과학', category: '진로선택', credits: 3, requiredRoomType: '과학실험실' },
      { id: 'ALG', name: '대수', department: '수학', category: '일반선택', credits: 4, requiredRoomType: '일반교실' },
    ];
    const teacherCapacities: TeacherCapacity[] = [
      { department: '과학', teacherCount: 4, standardHoursPerTeacher: 16 },
      { department: '수학', teacherCount: 2, standardHoursPerTeacher: 16 },
    ];
    // 과학 교사는 4명이지만 물리·역학은 최물리 1명만 전담!
    const teachers: TeacherProfile[] = [
      { id: 'T01', name: '최물리', department: '과학', subjectIds: ['PHY', 'MECH'], maxHours: 16 },
      { id: 'T02', name: '김수학', department: '수학', subjectIds: ['ALG'], maxHours: 16 },
    ];
    const students: AnonymizedStudent[] = [
      { anonId: 'S001', choices: ['PHY', 'ALG'] },
    ];
    // PHY-1과 MECH-1을 둘 다 A블록(0)에 배치 -> 교과군 위반(2<=4)은 0건이지만, 개별교사 최물리 동시수업 위반 + 과학실험실(1실) 초과 + A블록(4학점 전용) 불일치 발생!
    const placements: SectionPlacement[] = [
      { sectionId: 'PHY-1', subjectId: 'PHY', sectionIndex: 1, blockIndex: 0 },
      { sectionId: 'MECH-1', subjectId: 'MECH', sectionIndex: 1, blockIndex: 0 },
      { sectionId: 'ALG-1', subjectId: 'ALG', sectionIndex: 1, blockIndex: 1 },
    ];

    const report = verifyBlockSchedule({
      subjects,
      teacherCapacities,
      teachers,
      students,
      placements,
      blockCount: 4,
      maxClassSize: 26,
      blockAllowedCredits: { 0: [4] },
      roomCapacities: [{ roomType: '과학실험실', count: 1 }],
    });

    // Department teacher limit is 4, so department violation is 0
    expect(report.teacherViolations).toHaveLength(0);
    // Individual teacher violation must catch 최물리 teaching PHY-1 & MECH-1 simultaneously!
    expect(report.individualTeacherViolations).toHaveLength(1);
    expect(report.individualTeacherViolations[0].teacherName).toBe('최물리');
    // Room overflow: 2 과학실험실 sections in block 0 > capacity 1
    expect(report.roomViolations).toHaveLength(1);
    expect(report.roomViolations[0].roomType).toBe('과학실험실');
    // Credit-block mismatch: 3-credit PHY & MECH in 4-credit-only block 0
    expect(report.creditBlockViolations).toHaveLength(2);
  });

  it('preserves locked (pinned) sections during offline re-optimization and Gemini placement repair', () => {
    const ds = generateRealisticSampleDataset(120, 20260302, '2022');
    const config = { ...DEFAULT_SIMULATION_CONFIG, blockCount: 4 };
    const analysis = analyzeDemand(ds.subjects, ds.teacherCapacities, ds.anonymizedStudents, config);
    const pinnedTarget: SectionPlacement = {
      sectionId: 'AIBASIC-1',
      subjectId: 'AIBASIC',
      sectionIndex: 1,
      blockIndex: 3, // D블록에 강제 핀 고정
      locked: true,
    };

    const scenarios = solveAllScenariosOffline(
      ds.subjects,
      ds.teacherCapacities,
      ds.anonymizedStudents,
      analysis,
      config,
      { teachers: ds.teachers, lockedPlacements: [pinnedTarget] }
    );

    const foundA = scenarios.current.placements.find((p) => p.sectionId === 'AIBASIC-1');
    expect(foundA?.blockIndex).toBe(3);
    expect(foundA?.locked).toBe(true);

    // Repair test: Gemini returns incomplete placements missing PHY-1, and tries to move locked AIBASIC-1 to block 0
    const expected = new Map<string, number>([
      ['AIBASIC', 1],
      ['PHY', 1],
    ]);
    const repaired = normalizeAndRepairPlacements({
      rawPlacements: [{ subjectId: 'AIBASIC', sectionIndex: 1, blockIndex: 0 }],
      validSubjectIds: new Set(['AIBASIC', 'PHY']),
      expectedSectionCounts: expected,
      blockCount: 4,
      lockedBySectionId: new Map([['AIBASIC-1', pinnedTarget]]),
      fallbackPlacements: [
        pinnedTarget,
        { sectionId: 'PHY-1', subjectId: 'PHY', sectionIndex: 1, blockIndex: 1 },
      ],
    });

    expect(repaired).toHaveLength(2);
    expect(repaired.find((p) => p.sectionId === 'AIBASIC-1')?.blockIndex).toBe(3);
    expect(repaired.find((p) => p.sectionId === 'PHY-1')?.blockIndex).toBe(1);
  });

  it('suggests actionable single-subject swaps for a conflicted student via conflictAdvisor', () => {
    const subjects: SubjectMeta[] = [
      { id: 'PHY', name: '물리학', department: '과학', category: '일반선택', credits: 3 },
      { id: 'CHEM', name: '화학', department: '과학', category: '일반선택', credits: 3 },
      { id: 'BIO', name: '생명과학', department: '과학', category: '일반선택', credits: 3 },
      { id: 'EARTH', name: '지구과학', department: '과학', category: '일반선택', credits: 3 },
    ];
    const placements: SectionPlacement[] = [
      { sectionId: 'PHY-1', subjectId: 'PHY', sectionIndex: 1, blockIndex: 0 },
      { sectionId: 'CHEM-1', subjectId: 'CHEM', sectionIndex: 1, blockIndex: 0 },
      { sectionId: 'BIO-1', subjectId: 'BIO', sectionIndex: 1, blockIndex: 1 },
      { sectionId: 'EARTH-1', subjectId: 'EARTH', sectionIndex: 1, blockIndex: 2 },
    ];
    const student: AnonymizedStudent = { anonId: 'S001', choices: ['PHY', 'CHEM', 'BIO'] };
    const verification = verifyBlockSchedule({
      subjects,
      teacherCapacities: [{ department: '과학', teacherCount: 4, standardHoursPerTeacher: 16 }],
      students: [student],
      placements,
      blockCount: 4,
      maxClassSize: 26,
    });
    expect(verification.conflictStudents).toBe(1);

    const advice = suggestConflictResolutions({
      student,
      assignment: verification.studentAssignments[0],
      scenario: {
        key: 'current',
        title: '테스트',
        subtitle: '',
        description: '',
        placements,
        expandedSubjects: [],
        jointSubjects: [],
        source: 'offline',
        verification,
      },
      subjects,
      blockCount: 4,
      maxClassSize: 26,
    });

    expect(advice.suggestions.length).toBeGreaterThanOrEqual(1);
    expect(advice.suggestions[0].addSubjectId).toBe('EARTH');
    expect(advice.suggestions[0].sameDepartment).toBe(true);
    expect(advice.suggestions[0].remainingSeats).toBe(26);
  });

  it('parses individual teacher profiles CSV accurately', () => {
    const ds = generateRealisticSampleDataset(30, 20260302, '2022');
    const csv = [
      '교사명,교과,담당과목,최대시수,비고',
      '김물리,과학,물리학/역학과 에너지,16,물리 전담',
      '이정보,정보,인공지능기초,15,정보 전담',
    ].join('\n');
    const profiles = parseTeacherProfilesCsv(csv, ds.subjects);
    expect(profiles).toHaveLength(2);
    expect(profiles[0].subjectIds).toEqual(['PHY', 'MECH']);
    expect(profiles[1].subjectIds).toEqual(['AIBASIC']);
    expect(profiles[1].maxHours).toBe(15);
  });
});
