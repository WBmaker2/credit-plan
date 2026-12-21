import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AnonymizedStudent,
  BlockScenario,
  CommitteeReport,
  DemandSnapshot,
  LocalStudentMap,
  ScenarioKey,
  SimulationConfig,
  SubjectMeta,
  TeacherCapacity,
} from '../types/creditPlan';
import { analyzeDemand } from '../services/analyzer/demandAnalyzer';
import { verifyBlockSchedule } from '../services/analyzer/conflictVerifier';
import { solveAllScenariosOffline } from '../services/analyzer/localBlockSolver';
import {
  DEFAULT_SIMULATION_CONFIG,
  generateRealisticSampleDataset,
  parseDemandSurveyCsv,
  parseTeacherCapacityCsv,
} from '../services/privacy/studentAnonymizer';
import {
  buildOfflineCommitteeReport,
  runGeminiBlockOptimization,
  runGeminiCommitteeReport,
} from '../services/gemini/creditPlanPipeline';
import { loadStoredApiKey, saveStoredApiKey } from '../services/gemini/geminiClient';
import {
  buildStudentBlockAssignmentCsv,
  triggerFileDownload,
} from '../services/export/blockCsvExporter';
import { buildCreditReportHwpx } from '../services/export/creditReportHwpxBuilder';
import {
  deleteSnapshot,
  listSnapshots,
  saveSnapshot,
} from '../services/storage/creditDb';

export interface ToastNotice {
  type: 'info' | 'success' | 'error';
  message: string;
}

export function useCreditSimulator() {
  // Initial realistic 300-student × 18-subject dataset
  const initialSample = useMemo(() => generateRealisticSampleDataset(300, 20260302), []);

  const [config, setConfig] = useState<SimulationConfig>(DEFAULT_SIMULATION_CONFIG);
  const [subjects, setSubjects] = useState<SubjectMeta[]>(initialSample.subjects);
  const [teacherCapacities, setTeacherCapacities] = useState<TeacherCapacity[]>(
    initialSample.teacherCapacities
  );
  const [anonymizedStudents, setAnonymizedStudents] = useState<AnonymizedStudent[]>(
    initialSample.anonymizedStudents
  );
  const [localStudentMap, setLocalStudentMap] = useState<LocalStudentMap>(
    initialSample.localStudentMap
  );
  const [dataSourceLabel, setDataSourceLabel] = useState<string>(
    '기본 샘플 데이터 (300명 × 18과목 택3)'
  );

  // API Key (BYOK, localStorage)
  const [apiKey, setApiKeyState] = useState<string>(() => loadStoredApiKey());

  // Scenarios & Active Selection
  const [activeScenarioKey, setActiveScenarioKey] = useState<ScenarioKey>('current');
  const [customScenarios, setCustomScenarios] = useState<Record<
    ScenarioKey,
    BlockScenario
  > | null>(null);
  const [optimizationSummary, setOptimizationSummary] = useState<string>('');
  const [pythonLog, setPythonLog] = useState<string>('');

  // Report state
  const [committeeReport, setCommitteeReport] = useState<CommitteeReport | null>(null);

  // Snapshots (IndexedDB 1~3차 비교)
  const [snapshots, setSnapshots] = useState<DemandSnapshot[]>([]);
  const [compareSnapshotId, setCompareSnapshotId] = useState<string>('');

  // Async loading & toast
  const [isOptimizingGemini, setIsOptimizingGemini] = useState(false);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [isExportingHwpx, setIsExportingHwpx] = useState(false);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const showToast = useCallback((type: ToastNotice['type'], message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Load saved IndexedDB snapshots on mount
  useEffect(() => {
    void listSnapshots().then(setSnapshots);
  }, []);

  const setApiKey = useCallback((key: string) => {
    setApiKeyState(key);
    saveStoredApiKey(key);
  }, []);

  // Layer 1: Deterministic Demand Analysis (recalculates instantaneously on every slider/toggle change)
  const analysis = useMemo(
    () => analyzeDemand(subjects, teacherCapacities, anonymizedStudents, config),
    [subjects, teacherCapacities, anonymizedStudents, config]
  );

  // Offline baseline scenarios (recomputed when underlying data/config changes unless custom scenarios exist)
  const offlineScenarios = useMemo(
    () =>
      solveAllScenariosOffline(
        subjects,
        teacherCapacities,
        anonymizedStudents,
        analysis,
        config
      ),
    [subjects, teacherCapacities, anonymizedStudents, analysis, config]
  );

  // Active scenarios map: prefer custom/dragged/Gemini scenarios if present, else offline baseline
  const scenarios = customScenarios ?? offlineScenarios;
  const activeScenario = scenarios[activeScenarioKey];

  // Ensure committee report always has an up-to-date default draft
  const effectiveReport = useMemo<CommitteeReport>(() => {
    if (committeeReport) return committeeReport;
    return buildOfflineCommitteeReport(analysis, activeScenario, config);
  }, [committeeReport, analysis, activeScenario, config]);

  // Clear custom scenarios whenever core structural inputs change so sliders stay 100% live
  const updateConfig = useCallback((patch: Partial<SimulationConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
    if (
      patch.maxClassSize !== undefined ||
      patch.smallClassThreshold !== undefined ||
      patch.blockCount !== undefined
    ) {
      setCustomScenarios(null);
    }
  }, []);

  const adjustSubjectSections = useCallback((subjectId: string, delta: number) => {
    setSubjects((prev) =>
      prev.map((s) => {
        if (s.id !== subjectId) return s;
        const summary = analysis.subjectSummaries.find((x) => x.subject.id === subjectId);
        const currentEff = summary?.effectiveSections ?? 1;
        const nextVal = Math.max(0, Math.min(12, currentEff + delta));
        return {
          ...s,
          isJointCurriculum: false,
          overrideSections: nextVal,
        };
      })
    );
    setCustomScenarios(null);
  }, [analysis.subjectSummaries]);

  const resetSubjectOverride = useCallback((subjectId: string) => {
    setSubjects((prev) =>
      prev.map((s) =>
        s.id === subjectId ? { ...s, overrideSections: null, isJointCurriculum: false } : s
      )
    );
    setCustomScenarios(null);
  }, []);

  const toggleJointCurriculum = useCallback((subjectId: string) => {
    setSubjects((prev) =>
      prev.map((s) =>
        s.id === subjectId
          ? {
              ...s,
              isJointCurriculum: !s.isJointCurriculum,
              overrideSections: !s.isJointCurriculum ? null : s.overrideSections,
            }
          : s
      )
    );
    setCustomScenarios(null);
  }, []);

  const updateSubjectCredits = useCallback((subjectId: string, credits: number) => {
    setSubjects((prev) =>
      prev.map((s) => (s.id === subjectId ? { ...s, credits: Math.max(1, Math.min(8, credits)) } : s))
    );
  }, []);

  const updateTeacherCapacity = useCallback(
    (department: string, patch: Partial<TeacherCapacity>) => {
      setTeacherCapacities((prev) => {
        const exists = prev.some((t) => t.department === department);
        if (!exists) {
          return [
            ...prev,
            {
              department,
              teacherCount: patch.teacherCount ?? 1,
              standardHoursPerTeacher: patch.standardHoursPerTeacher ?? 16,
              note: patch.note,
            },
          ];
        }
        return prev.map((t) => (t.department === department ? { ...t, ...patch } : t));
      });
      setCustomScenarios(null);
    },
    []
  );

  // Drag-and-drop / keyboard block move with immediate 100% deterministic re-verification
  const moveSectionToBlock = useCallback(
    (sectionId: string, targetBlockIndex: number) => {
      const clampedBlock = Math.max(0, Math.min(config.blockCount - 1, targetBlockIndex));
      const baseMap = customScenarios ?? offlineScenarios;
      const targetScenario = baseMap[activeScenarioKey];
      const existing = targetScenario.placements.find((p) => p.sectionId === sectionId);
      if (!existing || existing.blockIndex === clampedBlock) return;

      const updatedPlacements = targetScenario.placements.map((p) =>
        p.sectionId === sectionId ? { ...p, blockIndex: clampedBlock } : p
      );

      const jointSet = new Set(targetScenario.jointSubjects.map((j) => j.subjectId));
      const newVerification = verifyBlockSchedule({
        subjects,
        teacherCapacities,
        students: anonymizedStudents,
        placements: updatedPlacements,
        blockCount: config.blockCount,
        maxClassSize: config.maxClassSize,
        jointSubjectIds: jointSet,
      });

      setCustomScenarios({
        ...baseMap,
        [activeScenarioKey]: {
          ...targetScenario,
          placements: updatedPlacements,
          source: 'manual',
          verification: newVerification,
        },
      });
    },
    [
      activeScenarioKey,
      anonymizedStudents,
      config.blockCount,
      config.maxClassSize,
      customScenarios,
      offlineScenarios,
      subjects,
      teacherCapacities,
    ]
  );

  // Re-run offline solver explicitly
  const runOfflineSolver = useCallback(() => {
    const fresh = solveAllScenariosOffline(
      subjects,
      teacherCapacities,
      anonymizedStudents,
      analysis,
      config
    );
    setCustomScenarios(fresh);
    setPythonLog('');
    setOptimizationSummary(
      `오프라인 솔버 재실행 완료 — 시나리오 A 충돌 ${fresh.current.verification.conflictStudents}명 / B 충돌 ${fresh.expand.verification.conflictStudents}명 / C 충돌 ${fresh.joint.verification.conflictStudents}명`
    );
    showToast('success', '오프라인 그래프 채색·스왑 솔버로 3종 시나리오를 갱신했습니다.');
  }, [analysis, anonymizedStudents, config, showToast, subjects, teacherCapacities]);

  // Run Gemini Stage 1 (Python code_execution)
  const runGeminiOptimization = useCallback(async () => {
    if (!apiKey.trim()) {
      showToast('error', '우측 상단 [API 키 설정]에서 Google AI Studio 키를 먼저 등록해 주세요.');
      return;
    }
    setIsOptimizingGemini(true);
    try {
      const result = await runGeminiBlockOptimization({
        apiKey,
        subjects,
        teacherCapacities,
        anonymizedStudents,
        localStudentMap,
        analysis,
        config,
      });
      setCustomScenarios(result.scenarios);
      setOptimizationSummary(result.optimizationSummary);
      setPythonLog(result.pythonExecutionLog);
      showToast(
        'success',
        `Gemini 3.5 Flash-Lite Python 최적화 완료! 전 학생 이분매칭 검증을 마쳤습니다.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini 최적화 요청에 실패했습니다.';
      showToast('error', msg);
    } finally {
      setIsOptimizingGemini(false);
    }
  }, [
    analysis,
    anonymizedStudents,
    apiKey,
    config,
    localStudentMap,
    showToast,
    subjects,
    teacherCapacities,
  ]);

  // Run Gemini Stage 2 (Committee Report)
  const generateCommitteeReportWithGemini = useCallback(async () => {
    if (!apiKey.trim()) {
      const offlineDraft = buildOfflineCommitteeReport(analysis, activeScenario, config);
      setCommitteeReport(offlineDraft);
      showToast('info', 'API 키가 없어 오프라인 기본 심의 소견·안내문 초안을 생성했습니다.');
      return;
    }
    setIsGeneratingReport(true);
    try {
      const generated = await runGeminiCommitteeReport({
        apiKey,
        analysis,
        activeScenario,
        config,
        localStudentMap,
      });
      setCommitteeReport(generated);
      showToast('success', 'Gemini 교육과정위원회 심의 소견 및 학부모 안내문을 생성했습니다.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '심의 보고서 생성 중 오류가 발생했습니다.';
      showToast('error', msg);
    } finally {
      setIsGeneratingReport(false);
    }
  }, [activeScenario, analysis, apiKey, config, localStudentMap, showToast]);

  const regenerateOfflineReport = useCallback(() => {
    const offlineDraft = buildOfflineCommitteeReport(analysis, activeScenario, config);
    setCommitteeReport(offlineDraft);
    showToast('success', '현재 시뮬레이션 수치를 반영해 기본 심의 소견·안내문을 갱신했습니다.');
  }, [activeScenario, analysis, config, showToast]);

  const updateReportField = useCallback(
    <K extends keyof CommitteeReport>(field: K, value: CommitteeReport[K]) => {
      setCommitteeReport((prev) => {
        const base = prev ?? buildOfflineCommitteeReport(analysis, activeScenario, config);
        return {
          ...base,
          [field]: value,
          source: 'edited',
        };
      });
    },
    [activeScenario, analysis, config]
  );

  // CSV Imports
  const importDemandCsv = useCallback(
    (csvText: string, filename: string) => {
      const result = parseDemandSurveyCsv(csvText);
      if (result.anonymizedStudents.length === 0) {
        showToast('error', '유효한 학생 선택과목 행을 찾지 못했습니다. CSV 형식을 확인해 주세요.');
        return;
      }
      setSubjects(result.subjects);
      setAnonymizedStudents(result.anonymizedStudents);
      setLocalStudentMap(result.localStudentMap);
      setCustomScenarios(null);
      setCommitteeReport(null);
      setDataSourceLabel(`${filename} (${result.anonymizedStudents.length}명 · 익명화 완료)`);
      showToast(
        'success',
        `수요조사 ${result.anonymizedStudents.length}명 로드 완료! 학번·성명은 로컬 메모리로 분리되었습니다.`
      );
    },
    [showToast]
  );

  const importTeacherCsv = useCallback(
    (csvText: string, filename: string) => {
      const parsed = parseTeacherCapacityCsv(csvText);
      if (parsed.length === 0) {
        showToast('error', '교원 시수표 CSV에서 유효한 교과 행을 찾지 못했습니다.');
        return;
      }
      setTeacherCapacities(parsed);
      setCustomScenarios(null);
      showToast('success', `교원 시수표(${filename}, ${parsed.length}개 교과)를 반영했습니다.`);
    },
    [showToast]
  );

  const loadSampleDataset = useCallback(
    (studentCount = 300, seed = 20260302, label?: string) => {
      const ds = generateRealisticSampleDataset(studentCount, seed);
      setSubjects(ds.subjects);
      setTeacherCapacities(ds.teacherCapacities);
      setAnonymizedStudents(ds.anonymizedStudents);
      setLocalStudentMap(ds.localStudentMap);
      setCustomScenarios(null);
      setCommitteeReport(null);
      setDataSourceLabel(label ?? `샘플 데이터 (${studentCount}명 × ${ds.subjects.length}과목 택3)`);
      showToast('success', `${studentCount}명 고교학점제 모의 수요조사 데이터를 불러왔습니다.`);
    },
    [showToast]
  );

  // IndexedDB Snapshots (1~3차 비교)
  const saveCurrentSnapshot = useCallback(
    async (label: string) => {
      const trimmed = label.trim() || `${snapshots.length + 1}차 수요조사`;
      const snap: DemandSnapshot = {
        id: `snap-${Date.now()}`,
        label: trimmed,
        createdAt: new Date().toISOString(),
        studentCount: anonymizedStudents.length,
        subjects,
        teacherCapacities,
        anonymizedStudents,
        config,
      };
      await saveSnapshot(snap);
      const updated = await listSnapshots();
      setSnapshots(updated);
      showToast('success', `스냅샷 "${trimmed}"을(를) 브라우저 IndexedDB에 저장했습니다.`);
    },
    [anonymizedStudents, config, showToast, snapshots.length, subjects, teacherCapacities]
  );

  const loadSnapshotById = useCallback(
    (id: string) => {
      const snap = snapshots.find((s) => s.id === id);
      if (!snap) return;
      setSubjects(snap.subjects);
      setTeacherCapacities(snap.teacherCapacities);
      setAnonymizedStudents(snap.anonymizedStudents);
      setConfig(snap.config);
      setCustomScenarios(null);
      setCommitteeReport(null);
      setDataSourceLabel(`스냅샷: ${snap.label} (${snap.studentCount}명)`);
      showToast('info', `스냅샷 "${snap.label}"을(를) 불러왔습니다.`);
    },
    [showToast, snapshots]
  );

  const removeSnapshotById = useCallback(
    async (id: string) => {
      await deleteSnapshot(id);
      const updated = await listSnapshots();
      setSnapshots(updated);
      if (compareSnapshotId === id) setCompareSnapshotId('');
      showToast('info', '스냅샷을 삭제했습니다.');
    },
    [compareSnapshotId, showToast]
  );

  const compareSnapshot = useMemo(
    () => snapshots.find((s) => s.id === compareSnapshotId) ?? null,
    [compareSnapshotId, snapshots]
  );

  const compareAnalysis = useMemo(() => {
    if (!compareSnapshot) return null;
    return analyzeDemand(
      compareSnapshot.subjects,
      compareSnapshot.teacherCapacities,
      compareSnapshot.anonymizedStudents,
      compareSnapshot.config
    );
  }, [compareSnapshot]);

  // Exports
  const exportHwpxReport = useCallback(async () => {
    setIsExportingHwpx(true);
    try {
      const built = await buildCreditReportHwpx({
        analysis,
        scenario: activeScenario,
        subjects,
        report: effectiveReport,
        config,
      });
      triggerFileDownload(built.blob, built.filename);
      showToast('success', `교육과정위원회 보고서(${built.filename})를 내려받았습니다.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '.hwpx 파일 생성 중 오류가 발생했습니다.';
      showToast('error', msg);
    } finally {
      setIsExportingHwpx(false);
    }
  }, [activeScenario, analysis, config, effectiveReport, showToast, subjects]);

  const exportBlockAssignmentCsv = useCallback(
    (includeRealIdentity = true) => {
      const csvStr = buildStudentBlockAssignmentCsv({
        scenario: activeScenario,
        subjects,
        localStudentMap,
        blockCount: config.blockCount,
        includeRealIdentity,
      });
      const blob = new Blob([csvStr], { type: 'text/csv;charset=utf-8' });
      const safeSchool = config.schoolName.replace(/[^\w가-힣-]/g, '') || 'CreditPlan';
      const suffix = includeRealIdentity ? '실명재결합' : '익명코드';
      const filename = `${safeSchool}_학생별_이동수업블록배정_${suffix}.csv`;
      triggerFileDownload(blob, filename);
      showToast('success', `학생별 이동수업 배정표(${filename})를 내려받았습니다.`);
    },
    [activeScenario, config.blockCount, config.schoolName, localStudentMap, showToast, subjects]
  );

  return {
    config,
    updateConfig,
    subjects,
    teacherCapacities,
    anonymizedStudents,
    localStudentMap,
    dataSourceLabel,
    apiKey,
    setApiKey,
    analysis,
    scenarios,
    activeScenarioKey,
    setActiveScenarioKey,
    activeScenario,
    optimizationSummary,
    pythonLog,
    effectiveReport,
    snapshots,
    compareSnapshot,
    compareAnalysis,
    compareSnapshotId,
    setCompareSnapshotId,
    isOptimizingGemini,
    isGeneratingReport,
    isExportingHwpx,
    toast,
    dismissToast: () => setToast(null),
    adjustSubjectSections,
    resetSubjectOverride,
    toggleJointCurriculum,
    updateSubjectCredits,
    updateTeacherCapacity,
    moveSectionToBlock,
    runOfflineSolver,
    runGeminiOptimization,
    generateCommitteeReportWithGemini,
    regenerateOfflineReport,
    updateReportField,
    importDemandCsv,
    importTeacherCsv,
    loadSampleDataset,
    saveCurrentSnapshot,
    loadSnapshotById,
    removeSnapshotById,
    exportHwpxReport,
    exportBlockAssignmentCsv,
  };
}
