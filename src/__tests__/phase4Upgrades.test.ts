import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { analyzeDemand } from '../services/analyzer/demandAnalyzer';
import { solveAllScenariosOffline } from '../services/analyzer/localBlockSolver';
import { deriveScenarioAnalysis } from '../services/analyzer/scenarioMetrics';
import { analyzeMultiGradePool } from '../services/analyzer/multiGradePool';
import {
  DEFAULT_GRADUATION_BASELINE,
  validateStudentGraduationCredits,
} from '../services/analyzer/graduationCreditValidator';
import { analyzeFreeBlockDistribution } from '../services/analyzer/freeBlockAnalyzer';
import {
  buildComciganBlockCsv,
  buildNeisElectiveUploadCsv,
} from '../services/export/timetableInteropExporter';
import { buildOfflineCommitteeReport } from '../services/gemini/creditPlanPipeline';
import { buildCreditReportHwpx } from '../services/export/creditReportHwpxBuilder';
import {
  DEFAULT_SIMULATION_CONFIG,
  generateRealisticSampleDataset,
} from '../services/privacy/studentAnonymizer';
import type { AnonymizedStudent, SubjectMeta } from '../types/creditPlan';

describe('Phase 4: Multi-Grade Pool, 2022 192-Credit Audit, Free-Block Homebase, Comcigan/NEIS & Official Draft HWPX', () => {
  it('computes multi-grade combined teacher pool shortage and detects overloaded individual teachers', () => {
    const ds = generateRealisticSampleDataset(120, 20260302, '2022');
    const config = { ...DEFAULT_SIMULATION_CONFIG, blockCount: 4 };
    const baseAnalysis = analyzeDemand(ds.subjects, ds.teacherCapacities, ds.anonymizedStudents, config);
    const scenarios = solveAllScenariosOffline(
      ds.subjects,
      ds.teacherCapacities,
      ds.anonymizedStudents,
      baseAnalysis,
      config,
      { teachers: ds.teachers }
    );
    const scenAnalysis = deriveScenarioAnalysis(
      baseAnalysis,
      scenarios.current,
      ds.subjects,
      ds.teacherCapacities
    );

    // Give T04 (최물리) 15 hours of other-grade classes -> guaranteed overload!
    const teachersWithOther = ds.teachers.map((t) =>
      t.id === 'T04' ? { ...t, otherGradeHours: 15 } : t
    );

    const pool = analyzeMultiGradePool({
      scenarioAnalysis: scenAnalysis,
      teachers: teachersWithOther,
      teacherWorkloads: scenarios.current.verification.teacherWorkloads,
      otherGradeWorkloads: [
        { department: '수학', grade1CommonHours: 40, otherElectiveHours: 32, schoolTotalTeachers: 4 },
      ],
    });

    const mathPool = pool.departments.find((d) => d.department === '수학')!;
    expect(mathPool.combinedRequiredHours).toBe(40 + 32 + mathPool.currentGradeElectiveHours);
    expect(mathPool.combinedShortageHours).toBeGreaterThan(0);

    const overloadedT04 = pool.overloadedTeachers.find((o) => o.teacherId === 'T04');
    expect(overloadedT04).toBeDefined();
    expect(overloadedT04!.excessHours).toBeGreaterThan(0);
  });

  it('validates 2022 192-credit baseline, required group credits, and subject prerequisites per student', () => {
    const subjects: SubjectMeta[] = [
      { id: 'PHY', name: '물리학', department: '과학', category: '일반선택', credits: 3 },
      { id: 'MECH', name: '역학과 에너지', department: '과학', category: '진로선택', credits: 3 },
      { id: 'ALG', name: '대수', department: '수학', category: '일반선택', credits: 4 },
      { id: 'AI', name: '인공지능 기초', department: '정보', category: '진로선택', credits: 3 },
    ];
    const students: AnonymizedStudent[] = [
      // S001: 10학점(적정), 생활교양 +3학점(13+3=16 충족), 물리학+역학 병행(위계 OK) -> 완전 충족!
      { anonId: 'S001', choices: ['PHY', 'MECH', 'AI'] },
      // S002: 역학과 에너지를 물리학 없이 선택 + 생활교양 미선택 + 7학점(최소 9학점 미달) -> 다중 위험 탐지!
      { anonId: 'S002', choices: ['MECH', 'ALG'] },
    ];

    const audit = validateStudentGraduationCredits({
      students,
      subjects,
      baseline: DEFAULT_GRADUATION_BASELINE,
    });

    expect(audit.totalStudents).toBe(2);
    expect(audit.compliantStudents).toBe(1);
    expect(audit.atRiskStudents).toBe(1);

    const s1 = audit.studentAudits.find((a) => a.anonId === 'S001')!;
    const s2 = audit.studentAudits.find((a) => a.anonId === 'S002')!;

    expect(s1.hasRisk).toBe(false);
    expect(s1.projectedTotalCredits).toBe(192);

    expect(s2.hasRisk).toBe(true);
    expect(s2.creditRangeStatus).toBe('under');
    expect(s2.shortfallGroups.some((g) => g.group === '생활교양')).toBe(true);
    expect(s2.prerequisiteWarnings.length).toBe(1);
  });

  it('analyzes student free-block distribution and detects homebase overflow blocks', () => {
    const ds = generateRealisticSampleDataset(120, 20260302, '2022');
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

    // 120명 학생이 4블록 중 택3 → 전 학생에게 정확히 1개 공강 블록 발생 (총 공강 슬롯 합 >= 120)
    const freeTight = analyzeFreeBlockDistribution({
      scenario: scenarios.current,
      blockCount: 4,
      homebaseCapacity: 20, // 의도적으로 작은 홈베이스 좌석 → 초과 블록 탐지
    });

    const totalFreeSlots = freeTight.slots.reduce((s, x) => s + x.freeStudentCount, 0);
    expect(totalFreeSlots).toBeGreaterThanOrEqual(120);
    expect(freeTight.overflowBlocks.length).toBeGreaterThanOrEqual(1);
    expect(freeTight.peakFreeCount).toBeGreaterThan(20);
  });

  it('exports Comcigan block CSV, NEIS elective upload CSV, and K-Edufine official draft HWPX', async () => {
    const ds = generateRealisticSampleDataset(60, 20260302, '2022');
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

    const comciganCsv = buildComciganBlockCsv({
      scenario: scenarios.current,
      subjects: ds.subjects,
      teachers: ds.teachers,
      config,
    });
    expect(comciganCsv).toContain('이동수업군,교과,과목명,분반');
    expect(comciganCsv).toContain('A군');

    const neisCsv = buildNeisElectiveUploadCsv({
      scenario: scenarios.current,
      subjects: ds.subjects,
      teachers: ds.teachers,
      localStudentMap: ds.localStudentMap,
      config,
      includeRealIdentity: true,
    });
    expect(neisCsv).toContain('학년도,대상학년,이동수업블록,교과,과목명,분반');
    expect(neisCsv).toContain(ds.localStudentMap.get('S001')!.name);

    const report = buildOfflineCommitteeReport(
      analysis,
      scenarios.current,
      config,
      ds.subjects,
      ds.teacherCapacities
    );
    const freeReport = analyzeFreeBlockDistribution({
      scenario: scenarios.current,
      blockCount: 4,
      homebaseCapacity: 90,
    });
    const gradAudit = validateStudentGraduationCredits({
      students: ds.anonymizedStudents,
      subjects: ds.subjects,
    });

    const draftHwpx = await buildCreditReportHwpx({
      analysis,
      scenario: scenarios.current,
      subjects: ds.subjects,
      teacherCapacities: ds.teacherCapacities,
      report,
      config,
      templateMode: 'draft',
      freeBlockReport: freeReport,
      graduationAudit: gradAudit,
    });

    expect(draftHwpx.filename).toContain('편성확정_기안문.hwpx');
    const zip = await JSZip.loadAsync(draftHwpx.uint8Array);
    const headerXml = (await zip.file('Contents/header.xml')?.async('string')) ?? '';
    const sectionXml = (await zip.file('Contents/section0.xml')?.async('string')) ?? '';

    expect(headerXml).toContain('paraPr id="5"');
    expect(headerXml).toContain('paraPr id="6"');
    expect(sectionXml).toContain('수신  내부결재');
    expect(sectionXml).toContain('붙임  1.');
    expect(sectionXml).toContain('끝.');
  });
});
