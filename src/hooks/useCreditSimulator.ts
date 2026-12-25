import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_ROOM_CAPACITIES,
  type AnonymizedStudent,
  type BlockScenario,
  type CommitteeReport,
  type CurriculumVersion,
  type DemandSnapshot,
  type GraduationCreditBaseline,
  type HwpxTemplateMode,
  type LocalStudentMap,
  type OtherGradeWorkload,
  type RoomCapacity,
  type ScenarioKey,
  type SectionPlacement,
  type SimulationConfig,
  type StudentChoiceChangeLog,
  type SubjectMeta,
  type TeacherCapacity,
  type TeacherProfile,
  type WorkspaceDraftRecord,
} from '../types/creditPlan';
import { analyzeDemand } from '../services/analyzer/demandAnalyzer';
import { verifyBlockSchedule } from '../services/analyzer/conflictVerifier';
import {
  solveAllScenariosOffline,
  type OfflineSolverMode,
} from '../services/analyzer/localBlockSolver';
import {
  runBlockSolverAsync,
  type SolverJobHandle,
} from '../services/analyzer/solverWorkerClient';
import { deriveScenarioAnalysis } from '../services/analyzer/scenarioMetrics';
import {
  analyzeMultiGradePool,
  buildDefaultOtherGradeWorkloads,
} from '../services/analyzer/multiGradePool';
import {
  DEFAULT_GRADUATION_BASELINE,
  validateStudentGraduationCredits,
} from '../services/analyzer/graduationCreditValidator';
import { analyzeFreeBlockDistribution } from '../services/analyzer/freeBlockAnalyzer';
import {
  buildComciganBlockCsv,
  buildNeisElectiveUploadCsv,
} from '../services/export/timetableInteropExporter';
import {
  buildDefaultTeachersForSubjects,
  DEFAULT_SIMULATION_CONFIG,
  generateRealisticSampleDataset,
  parseDemandSurveyCsv,
  parseTeacherCapacityCsv,
  parseTeacherProfilesCsv,
  syncDepartmentCapacitiesFromTeachers,
  type CsvColumnMapping,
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
  buildAttendanceRosterZip,
  buildTeacherTimetableCsv,
} from '../services/export/attendanceRosterExporter';
import {
  exportZeroPiiProjectBundle,
  parseProjectBundleJson,
} from '../services/export/projectBundleIo';
import { buildIntegratedExcelWorkbook } from '../services/export/excelWorkbookIo';
import { buildStudentTimetableCardsHwpx } from '../services/export/studentCardsHwpxBuilder';
import {
  clearWorkspaceDraft,
  deleteSnapshot,
  listSnapshots,
  loadWorkspaceDraft,
  saveSnapshot,
  saveWorkspaceDraft,
} from '../services/storage/creditDb';

export interface ToastNotice {
  type: 'info' | 'success' | 'error';
  message: string;
}

export interface SolverProgressState {
  percent: number;
  stageLabel: string;
  mode: OfflineSolverMode;
}

interface EditableHistoryState {
  config: SimulationConfig;
  subjects: SubjectMeta[];
  teacherCapacities: TeacherCapacity[];
  teachers: TeacherProfile[];
  anonymizedStudents: AnonymizedStudent[];
  choiceChangeLogs: StudentChoiceChangeLog[];
  customScenarios: Record<ScenarioKey, BlockScenario> | null;
  activeScenarioKey: ScenarioKey;
}

const MAX_HISTORY = 30;

export function useCreditSimulator() {
  // 기본 2022 개정 교육과정 300명 × 18과목 현실 모의 데이터셋
  const initialSample = useMemo(
    () => generateRealisticSampleDataset(300, 20260302, '2022'),
    []
  );

  const [config, setConfig] = useState<SimulationConfig>(DEFAULT_SIMULATION_CONFIG);
  const [subjects, setSubjects] = useState<SubjectMeta[]>(initialSample.subjects);
  const [teacherCapacities, setTeacherCapacities] = useState<TeacherCapacity[]>(
    initialSample.teacherCapacities
  );
  const [teachers, setTeachers] = useState<TeacherProfile[]>(initialSample.teachers);
  const [anonymizedStudents, setAnonymizedStudents] = useState<AnonymizedStudent[]>(
    initialSample.anonymizedStudents
  );
  const [localStudentMap, setLocalStudentMap] = useState<LocalStudentMap>(
    initialSample.localStudentMap
  );
  const [dataSourceLabel, setDataSourceLabel] = useState<string>(
    '2022 개정 기본 샘플 (300명 × 18과목 택3)'
  );
  const [isAnonymousSnapshotLoaded, setIsAnonymousSnapshotLoaded] = useState(false);

  // API Key (BYOK)
  const [apiKey, setApiKeyState] = useState<string>(() => loadStoredApiKey());

  // Scenarios & Active Selection
  const [activeScenarioKey, setActiveScenarioKey] = useState<ScenarioKey>('current');
  const [customScenarios, setCustomScenarios] = useState<Record<
    ScenarioKey,
    BlockScenario
  > | null>(null);
  const [optimizationSummary, setOptimizationSummary] = useState<string>('');
  const [pythonLog, setPythonLog] = useState<string>('');

  // Undo / Redo Stacks
  const [undoStack, setUndoStack] = useState<EditableHistoryState[]>([]);
  const [redoStack, setRedoStack] = useState<EditableHistoryState[]>([]);

  // Report state
  const [committeeReport, setCommitteeReport] = useState<CommitteeReport | null>(null);
  // Phase 5: 폐쇄 루프 수강정정 반영 이력 & 세션 자동저장 복원 배너
  const [choiceChangeLogs, setChoiceChangeLogs] = useState<StudentChoiceChangeLog[]>([]);
  const [pendingDraft, setPendingDraft] = useState<WorkspaceDraftRecord | null>(null);

  // Snapshots (IndexedDB 1~3차 비교)
  const [snapshots, setSnapshots] = useState<DemandSnapshot[]>([]);
  const [compareSnapshotId, setCompareSnapshotId] = useState<string>('');

  // Async loading & Worker progress
  const [isOptimizingGemini, setIsOptimizingGemini] = useState(false);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [isExportingHwpx, setIsExportingHwpx] = useState(false);
  const [isExportingRosterZip, setIsExportingRosterZip] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [isExportingCardsHwpx, setIsExportingCardsHwpx] = useState(false);
  const [solverProgress, setSolverProgress] = useState<SolverProgressState | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const activeWorkerJobRef = useRef<SolverJobHandle | null>(null);
  const hasUserInteractedRef = useRef(false);

  const showToast = useCallback((type: ToastNotice['type'], message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Cleanup any in-flight worker on unmount
  useEffect(() => {
    return () => {
      activeWorkerJobRef.current?.cancel();
    };
  }, []);

  // Load saved IndexedDB snapshots & pending auto-saved workspace draft on mount
  useEffect(() => {
    void listSnapshots().then(setSnapshots);
    void loadWorkspaceDraft().then((draft) => {
      if (draft) setPendingDraft(draft);
    });
  }, []);

  const setApiKey = useCallback((key: string, publicPc?: boolean) => {
    setApiKeyState(key);
    saveStoredApiKey(key, publicPc);
  }, []);

  const pushUndoCheckpoint = useCallback(() => {
    hasUserInteractedRef.current = true;
    setUndoStack((prev) => [
      ...prev.slice(-(MAX_HISTORY - 1)),
      {
        config,
        subjects,
        teacherCapacities,
        teachers,
        anonymizedStudents,
        choiceChangeLogs,
        customScenarios,
        activeScenarioKey,
      },
    ]);
    setRedoStack([]);
  }, [
    activeScenarioKey,
    anonymizedStudents,
    choiceChangeLogs,
    config,
    customScenarios,
    subjects,
    teacherCapacities,
    teachers,
  ]);

  const undo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((rPrev) => [
        ...rPrev.slice(-(MAX_HISTORY - 1)),
        {
          config,
          subjects,
          teacherCapacities,
          teachers,
          anonymizedStudents,
          choiceChangeLogs,
          customScenarios,
          activeScenarioKey,
        },
      ]);
      setConfig(last.config);
      setSubjects(last.subjects);
      setTeacherCapacities(last.teacherCapacities);
      setTeachers(last.teachers);
      setAnonymizedStudents(last.anonymizedStudents);
      setChoiceChangeLogs(last.choiceChangeLogs);
      setCustomScenarios(last.customScenarios);
      setActiveScenarioKey(last.activeScenarioKey);
      return prev.slice(0, -1);
    });
  }, [
    activeScenarioKey,
    anonymizedStudents,
    choiceChangeLogs,
    config,
    customScenarios,
    subjects,
    teacherCapacities,
    teachers,
  ]);

  const redo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((uPrev) => [
        ...uPrev.slice(-(MAX_HISTORY - 1)),
        {
          config,
          subjects,
          teacherCapacities,
          teachers,
          anonymizedStudents,
          choiceChangeLogs,
          customScenarios,
          activeScenarioKey,
        },
      ]);
      setConfig(next.config);
      setSubjects(next.subjects);
      setTeacherCapacities(next.teacherCapacities);
      setTeachers(next.teachers);
      setAnonymizedStudents(next.anonymizedStudents);
      setChoiceChangeLogs(next.choiceChangeLogs);
      setCustomScenarios(next.customScenarios);
      setActiveScenarioKey(next.activeScenarioKey);
      return prev.slice(0, -1);
    });
  }, [
    activeScenarioKey,
    anonymizedStudents,
    choiceChangeLogs,
    config,
    customScenarios,
    subjects,
    teacherCapacities,
    teachers,
  ]);

  // Layer 1: Deterministic Demand Analysis (instantaneous)
  const analysis = useMemo(
    () => analyzeDemand(subjects, teacherCapacities, anonymizedStudents, config),
    [subjects, teacherCapacities, anonymizedStudents, config]
  );

  // 현재 활성 시나리오에 핀 고정(locked)된 분반 수집 및 최신 참조 유지 (슬라이더·구조 변경 시 핀 보존)
  const lockedPlacements = useMemo<SectionPlacement[]>(() => {
    const active = customScenarios?.[activeScenarioKey];
    if (!active) return [];
    return active.placements.filter((p) => p.locked);
  }, [activeScenarioKey, customScenarios]);

  const preservedLocksRef = useRef<SectionPlacement[]>([]);
  useEffect(() => {
    if (lockedPlacements.length > 0) {
      preservedLocksRef.current = lockedPlacements;
    } else if (customScenarios) {
      preservedLocksRef.current = [];
    }
  }, [customScenarios, lockedPlacements]);

  // Initial baseline scenarios (computed once synchronously for instant first paint)
  const [offlineScenarios, setOfflineScenarios] = useState<Record<ScenarioKey, BlockScenario>>(() =>
    solveAllScenariosOffline(
      initialSample.subjects,
      initialSample.teacherCapacities,
      initialSample.anonymizedStudents,
      analyzeDemand(
        initialSample.subjects,
        initialSample.teacherCapacities,
        initialSample.anonymizedStudents,
        DEFAULT_SIMULATION_CONFIG
      ),
      DEFAULT_SIMULATION_CONFIG,
      { teachers: initialSample.teachers, mode: 'fast' }
    )
  );

  // Background Web Worker re-computation on structural input changes (zero main-thread jank!)
  const isFirstMountRef = useRef(true);
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }

    const timer = window.setTimeout(() => {
      activeWorkerJobRef.current?.cancel();
      setSolverProgress({ percent: 5, stageLabel: '백그라운드 블록 재계산 중...', mode: 'fast' });

      const validLocks = preservedLocksRef.current
        .filter((p) => subjects.some((s) => s.id === p.subjectId))
        .map((p) => ({
          ...p,
          blockIndex: Math.max(0, Math.min(config.blockCount - 1, p.blockIndex)),
        }));

      const job = runBlockSolverAsync({
        subjects,
        teacherCapacities,
        teachers,
        students: anonymizedStudents,
        analysis,
        config,
        lockedPlacements: validLocks,
        mode: 'fast',
        onProgress: (percent, stageLabel) => {
          setSolverProgress({ percent, stageLabel, mode: 'fast' });
        },
      });
      activeWorkerJobRef.current = job;

      job.promise
        .then((solved) => {
          if (activeWorkerJobRef.current === job) {
            setOfflineScenarios(solved);
            setSolverProgress(null);
            activeWorkerJobRef.current = null;
          }
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (activeWorkerJobRef.current === job) {
            setSolverProgress(null);
            activeWorkerJobRef.current = null;
          }
        });
    }, 90);

    return () => {
      window.clearTimeout(timer);
    };
  }, [subjects, teacherCapacities, teachers, anonymizedStudents, analysis, config]);

  // Active scenarios map
  const scenarios = customScenarios ?? offlineScenarios;
  const activeScenario = scenarios[activeScenarioKey];

  // 채택된 시나리오의 실제 분반·시수·교과 과부족 지표
  const scenarioAnalysis = useMemo(
    () => deriveScenarioAnalysis(analysis, activeScenario, subjects, teacherCapacities),
    [analysis, activeScenario, subjects, teacherCapacities]
  );

  // Phase 4: 다학년 통합 시수 풀 · 2022 개정 192학점 검증 · 학생 공강/홈베이스 분포
  const multiGradePool = useMemo(
    () =>
      analyzeMultiGradePool({
        scenarioAnalysis,
        teachers,
        teacherWorkloads: activeScenario.verification.teacherWorkloads,
        otherGradeWorkloads: config.otherGradeWorkloads,
      }),
    [activeScenario.verification.teacherWorkloads, config.otherGradeWorkloads, scenarioAnalysis, teachers]
  );

  const graduationAudit = useMemo(
    () =>
      validateStudentGraduationCredits({
        students: anonymizedStudents,
        subjects,
        baseline: config.graduationBaseline ?? DEFAULT_GRADUATION_BASELINE,
      }),
    [anonymizedStudents, config.graduationBaseline, subjects]
  );

  const freeBlockReport = useMemo(
    () =>
      analyzeFreeBlockDistribution({
        scenario: activeScenario,
        blockCount: config.blockCount,
        homebaseCapacity: config.homebaseCapacity ?? 90,
      }),
    [activeScenario, config.blockCount, config.homebaseCapacity]
  );

  const effectiveReport = useMemo<CommitteeReport>(() => {
    if (committeeReport) return committeeReport;
    return buildOfflineCommitteeReport(
      analysis,
      activeScenario,
      config,
      subjects,
      teacherCapacities
    );
  }, [committeeReport, analysis, activeScenario, config, subjects, teacherCapacities]);

  const updateConfig = useCallback(
    (patch: Partial<SimulationConfig>) => {
      const isStructural =
        patch.maxClassSize !== undefined ||
        patch.smallClassThreshold !== undefined ||
        patch.blockCount !== undefined ||
        patch.blockAllowedCredits !== undefined ||
        patch.roomCapacities !== undefined ||
        patch.optimizeHomebaseOverflow !== undefined;

      if (isStructural) {
        pushUndoCheckpoint();
        setCustomScenarios(null);
      }
      setConfig((prev) => ({ ...prev, ...patch }));
    },
    [pushUndoCheckpoint]
  );

  const updateBlockAllowedCredits = useCallback(
    (blockIndex: number, credits: number[]) => {
      pushUndoCheckpoint();
      setConfig((prev) => {
        const nextMap = { ...(prev.blockAllowedCredits ?? {}) };
        if (credits.length === 0) {
          delete nextMap[blockIndex];
        } else {
          nextMap[blockIndex] = [...credits].sort((a, b) => a - b);
        }
        return { ...prev, blockAllowedCredits: nextMap };
      });
      setCustomScenarios(null);
    },
    [pushUndoCheckpoint]
  );

  const updateRoomCapacity = useCallback(
    (roomType: string, count: number) => {
      pushUndoCheckpoint();
      const safeCount = Math.max(1, Math.min(40, Math.round(count)));
      setConfig((prev) => {
        const base = prev.roomCapacities ?? DEFAULT_ROOM_CAPACITIES;
        const exists = base.some((r) => r.roomType === roomType);
        const next: RoomCapacity[] = exists
          ? base.map((r) => (r.roomType === roomType ? { ...r, count: safeCount } : r))
          : [...base, { roomType, count: safeCount }];
        return { ...prev, roomCapacities: next };
      });
      setCustomScenarios(null);
    },
    [pushUndoCheckpoint]
  );

  // Phase 4 Updaters: 다학년 시수, 192학점 기준, 홈베이스 수용량, HWPX 양식
  const updateOtherGradeWorkload = useCallback(
    (department: string, patch: Partial<Omit<OtherGradeWorkload, 'department'>>) => {
      setConfig((prev) => {
        const base =
          prev.otherGradeWorkloads && prev.otherGradeWorkloads.length > 0
            ? prev.otherGradeWorkloads
            : buildDefaultOtherGradeWorkloads(scenarioAnalysis);
        const exists = base.some((o) => o.department === department);
        const next = exists
          ? base.map((o) => (o.department === department ? { ...o, ...patch } : o))
          : [
              ...base,
              {
                department,
                grade1CommonHours: patch.grade1CommonHours ?? 0,
                otherElectiveHours: patch.otherElectiveHours ?? 0,
                schoolTotalTeachers: patch.schoolTotalTeachers,
              },
            ];
        return { ...prev, otherGradeWorkloads: next };
      });
    },
    [scenarioAnalysis]
  );

  const updateGraduationBaseline = useCallback(
    (patch: Partial<GraduationCreditBaseline>) => {
      setConfig((prev) => {
        const base = prev.graduationBaseline ?? DEFAULT_GRADUATION_BASELINE;
        return {
          ...prev,
          graduationBaseline: {
            ...base,
            ...patch,
            completedByGroup: patch.completedByGroup
              ? { ...base.completedByGroup, ...patch.completedByGroup }
              : base.completedByGroup,
          },
        };
      });
    },
    []
  );

  const updateHomebaseCapacity = useCallback((capacity: number) => {
    hasUserInteractedRef.current = true;
    setConfig((prev) => ({
      ...prev,
      homebaseCapacity: Math.max(10, Math.min(400, Math.round(capacity))),
    }));
  }, []);

  const toggleOptimizeHomebaseOverflow = useCallback(() => {
    pushUndoCheckpoint();
    setConfig((prev) => ({
      ...prev,
      optimizeHomebaseOverflow: !prev.optimizeHomebaseOverflow,
    }));
    setCustomScenarios(null);
  }, [pushUndoCheckpoint]);

  const updateHwpxTemplateMode = useCallback((mode: HwpxTemplateMode) => {
    setConfig((prev) => ({ ...prev, hwpxTemplateMode: mode }));
  }, []);

  const adjustSubjectSections = useCallback(
    (subjectId: string, delta: number) => {
      pushUndoCheckpoint();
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
    },
    [analysis.subjectSummaries, pushUndoCheckpoint]
  );

  const resetSubjectOverride = useCallback(
    (subjectId: string) => {
      pushUndoCheckpoint();
      setSubjects((prev) =>
        prev.map((s) =>
          s.id === subjectId ? { ...s, overrideSections: null, isJointCurriculum: false } : s
        )
      );
      setCustomScenarios(null);
    },
    [pushUndoCheckpoint]
  );

  const toggleJointCurriculum = useCallback(
    (subjectId: string) => {
      pushUndoCheckpoint();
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
    },
    [pushUndoCheckpoint]
  );

  const updateSubjectCredits = useCallback(
    (subjectId: string, credits: number) => {
      pushUndoCheckpoint();
      setSubjects((prev) =>
        prev.map((s) =>
          s.id === subjectId ? { ...s, credits: Math.max(1, Math.min(8, credits)) } : s
        )
      );
      setCustomScenarios(null);
    },
    [pushUndoCheckpoint]
  );

  const updateSubjectRoomType = useCallback(
    (subjectId: string, requiredRoomType: string) => {
      pushUndoCheckpoint();
      setSubjects((prev) =>
        prev.map((s) => (s.id === subjectId ? { ...s, requiredRoomType } : s))
      );
      setCustomScenarios(null);
    },
    [pushUndoCheckpoint]
  );

  const updateTeacherCapacity = useCallback(
    (department: string, patch: Partial<TeacherCapacity>) => {
      pushUndoCheckpoint();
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
    [pushUndoCheckpoint]
  );

  // --- 개별 교사(TeacherProfile) CRUD ---
  const addTeacherProfile = useCallback(
    (profile: Omit<TeacherProfile, 'id'>) => {
      pushUndoCheckpoint();
      setTeachers((prev) => {
        const maxNum = prev.reduce((m, t) => {
          const n = Number(t.id.replace(/\D/g, '')) || 0;
          return Math.max(m, n);
        }, 0);
        const nextList: TeacherProfile[] = [
          ...prev,
          { ...profile, id: `T${String(maxNum + 1).padStart(2, '0')}` },
        ];
        setTeacherCapacities((caps) => syncDepartmentCapacitiesFromTeachers(nextList, caps));
        return nextList;
      });
      setCustomScenarios(null);
      showToast('success', `교사 "${profile.name}" 프로필을 추가했습니다.`);
    },
    [pushUndoCheckpoint, showToast]
  );

  const updateTeacherProfile = useCallback(
    (teacherId: string, patch: Partial<Omit<TeacherProfile, 'id'>>) => {
      pushUndoCheckpoint();
      setTeachers((prev) => {
        const nextList = prev.map((t) => (t.id === teacherId ? { ...t, ...patch } : t));
        setTeacherCapacities((caps) => syncDepartmentCapacitiesFromTeachers(nextList, caps));
        return nextList;
      });
      setCustomScenarios(null);
    },
    [pushUndoCheckpoint]
  );

  const removeTeacherProfile = useCallback(
    (teacherId: string) => {
      pushUndoCheckpoint();
      setTeachers((prev) => {
        const nextList = prev.filter((t) => t.id !== teacherId);
        setTeacherCapacities((caps) => syncDepartmentCapacitiesFromTeachers(nextList, caps));
        return nextList;
      });
      setCustomScenarios(null);
      showToast('info', '개별 교사 프로필을 삭제했습니다.');
    },
    [pushUndoCheckpoint, showToast]
  );

  // Helper: re-verify placements in active scenario
  const commitActiveScenarioPlacements = useCallback(
    (updatedPlacements: SectionPlacement[], source: BlockScenario['source'] = 'manual') => {
      const baseMap = customScenarios ?? offlineScenarios;
      const targetScenario = baseMap[activeScenarioKey];
      const jointSet = new Set(targetScenario.jointSubjects.map((j) => j.subjectId));

      const newVerification = verifyBlockSchedule({
        subjects,
        teacherCapacities,
        teachers,
        students: anonymizedStudents,
        placements: updatedPlacements,
        blockCount: config.blockCount,
        maxClassSize: config.maxClassSize,
        jointSubjectIds: jointSet,
        blockAllowedCredits: config.blockAllowedCredits,
        roomCapacities: config.roomCapacities,
      });

      setCustomScenarios({
        ...baseMap,
        [activeScenarioKey]: {
          ...targetScenario,
          placements: updatedPlacements,
          source,
          verification: newVerification,
        },
      });
    },
    [
      activeScenarioKey,
      anonymizedStudents,
      config.blockAllowedCredits,
      config.blockCount,
      config.maxClassSize,
      config.roomCapacities,
      customScenarios,
      offlineScenarios,
      subjects,
      teacherCapacities,
      teachers,
    ]
  );

  const moveSectionToBlock = useCallback(
    (sectionId: string, targetBlockIndex: number) => {
      const clampedBlock = Math.max(0, Math.min(config.blockCount - 1, targetBlockIndex));
      const baseMap = customScenarios ?? offlineScenarios;
      const targetScenario = baseMap[activeScenarioKey];
      const existing = targetScenario.placements.find((p) => p.sectionId === sectionId);
      if (!existing || existing.blockIndex === clampedBlock) return;

      pushUndoCheckpoint();
      const updatedPlacements = targetScenario.placements.map((p) =>
        p.sectionId === sectionId ? { ...p, blockIndex: clampedBlock } : p
      );
      commitActiveScenarioPlacements(updatedPlacements, 'manual');
    },
    [
      activeScenarioKey,
      commitActiveScenarioPlacements,
      config.blockCount,
      customScenarios,
      offlineScenarios,
      pushUndoCheckpoint,
    ]
  );

  const toggleSectionLock = useCallback(
    (sectionId: string) => {
      const baseMap = customScenarios ?? offlineScenarios;
      const targetScenario = baseMap[activeScenarioKey];
      const existing = targetScenario.placements.find((p) => p.sectionId === sectionId);
      if (!existing) return;

      pushUndoCheckpoint();
      const updatedPlacements = targetScenario.placements.map((p) =>
        p.sectionId === sectionId ? { ...p, locked: !p.locked } : p
      );
      commitActiveScenarioPlacements(updatedPlacements, targetScenario.source);
    },
    [
      activeScenarioKey,
      commitActiveScenarioPlacements,
      customScenarios,
      offlineScenarios,
      pushUndoCheckpoint,
    ]
  );

  const assignSectionTeacher = useCallback(
    (sectionId: string, teacherId: string | undefined) => {
      const baseMap = customScenarios ?? offlineScenarios;
      const targetScenario = baseMap[activeScenarioKey];
      pushUndoCheckpoint();
      const updatedPlacements = targetScenario.placements.map((p) =>
        p.sectionId === sectionId ? { ...p, assignedTeacherId: teacherId || undefined } : p
      );
      commitActiveScenarioPlacements(updatedPlacements, 'manual');
    },
    [
      activeScenarioKey,
      commitActiveScenarioPlacements,
      customScenarios,
      offlineScenarios,
      pushUndoCheckpoint,
    ]
  );

  // Phase 5: 폐쇄 루프 충돌 학생 1:1 수강 정정 즉시 반영 & 되돌리기
  const applyConflictSwap = useCallback(
    (anonId: string, dropSubjectId: string, addSubjectId: string, note: string) => {
      const targetStudent = anonymizedStudents.find((s) => s.anonId === anonId);
      if (!targetStudent) return;
      if (!targetStudent.choices.includes(dropSubjectId)) return;

      pushUndoCheckpoint();
      const subjectMap = new Map(subjects.map((s) => [s.id, s]));
      const dropName = subjectMap.get(dropSubjectId)?.name ?? dropSubjectId;
      const addName = subjectMap.get(addSubjectId)?.name ?? addSubjectId;

      const updatedStudents = anonymizedStudents.map((s) => {
        if (s.anonId !== anonId) return s;
        const replaced = s.choices.map((id) => (id === dropSubjectId ? addSubjectId : id));
        return { ...s, choices: Array.from(new Set(replaced)) };
      });

      const newLog: StudentChoiceChangeLog = {
        id: `chg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toLocaleString('ko-KR'),
        anonId,
        droppedSubjectId: dropSubjectId,
        droppedSubjectName: dropName,
        addedSubjectId: addSubjectId,
        addedSubjectName: addName,
        note,
      };

      setAnonymizedStudents(updatedStudents);
      setChoiceChangeLogs((prev) => [newLog, ...prev]);

      // 현재 배치를 그대로 유지하면서 전 시나리오 즉시 재검산 (충돌 수 즉각 감소 확인)
      const baseMap = customScenarios ?? offlineScenarios;
      const reverify = (sc: BlockScenario): BlockScenario => ({
        ...sc,
        verification: verifyBlockSchedule({
          subjects,
          teacherCapacities,
          teachers,
          students: updatedStudents,
          placements: sc.placements,
          blockCount: config.blockCount,
          maxClassSize: config.maxClassSize,
          jointSubjectIds: new Set(sc.jointSubjects.map((j) => j.subjectId)),
          blockAllowedCredits: config.blockAllowedCredits,
          roomCapacities: config.roomCapacities,
        }),
      });
      const nextScenarios: Record<ScenarioKey, BlockScenario> = {
        current: reverify(baseMap.current),
        expand: reverify(baseMap.expand),
        joint: reverify(baseMap.joint),
      };
      setCustomScenarios(nextScenarios);

      const newConflicts = nextScenarios[activeScenarioKey].verification.conflictStudents;
      showToast(
        'success',
        `${anonId} 정정 반영 완료 (${dropName} → ${addName}) · 현재 충돌 ${newConflicts}명`
      );
    },
    [
      activeScenarioKey,
      anonymizedStudents,
      config.blockAllowedCredits,
      config.blockCount,
      config.maxClassSize,
      config.roomCapacities,
      customScenarios,
      offlineScenarios,
      pushUndoCheckpoint,
      showToast,
      subjects,
      teacherCapacities,
      teachers,
    ]
  );

  const revertChoiceChange = useCallback(
    (logId: string) => {
      const targetLog = choiceChangeLogs.find((l) => l.id === logId);
      if (!targetLog) return;

      pushUndoCheckpoint();
      const updatedStudents = anonymizedStudents.map((s) => {
        if (s.anonId !== targetLog.anonId) return s;
        const reverted = s.choices.map((id) =>
          id === targetLog.addedSubjectId ? targetLog.droppedSubjectId : id
        );
        return { ...s, choices: Array.from(new Set(reverted)) };
      });
      setAnonymizedStudents(updatedStudents);
      setChoiceChangeLogs((prev) => prev.filter((l) => l.id !== logId));

      const baseMap = customScenarios ?? offlineScenarios;
      const reverify = (sc: BlockScenario): BlockScenario => ({
        ...sc,
        verification: verifyBlockSchedule({
          subjects,
          teacherCapacities,
          teachers,
          students: updatedStudents,
          placements: sc.placements,
          blockCount: config.blockCount,
          maxClassSize: config.maxClassSize,
          jointSubjectIds: new Set(sc.jointSubjects.map((j) => j.subjectId)),
          blockAllowedCredits: config.blockAllowedCredits,
          roomCapacities: config.roomCapacities,
        }),
      });
      setCustomScenarios({
        current: reverify(baseMap.current),
        expand: reverify(baseMap.expand),
        joint: reverify(baseMap.joint),
      });
      showToast(
        'info',
        `${targetLog.anonId} 정정 내역(${targetLog.droppedSubjectName} → ${targetLog.addedSubjectName})을 되돌렸습니다.`
      );
    },
    [
      anonymizedStudents,
      choiceChangeLogs,
      config.blockAllowedCredits,
      config.blockCount,
      config.maxClassSize,
      config.roomCapacities,
      customScenarios,
      offlineScenarios,
      pushUndoCheckpoint,
      showToast,
      subjects,
      teacherCapacities,
      teachers,
    ]
  );

  const cancelOfflineSolver = useCallback(() => {
    activeWorkerJobRef.current?.cancel();
    activeWorkerJobRef.current = null;
    setSolverProgress(null);
    showToast('info', '백그라운드 메타휴리스틱 솔버 실행을 중단했습니다.');
  }, [showToast]);

  // Explicit Web Worker Deep Metaheuristic Solver (Simulated Annealing + Tabu + Global Rebalancing)
  const runOfflineSolver = useCallback(
    (mode: OfflineSolverMode = 'deep') => {
      pushUndoCheckpoint();
      activeWorkerJobRef.current?.cancel();

      setSolverProgress({
        percent: 5,
        stageLabel:
          mode === 'deep'
            ? 'Web Worker SA+Tabu 심층 메타휴리스틱 시작...'
            : '오프라인 제약 솔버 시작...',
        mode,
      });

      const job = runBlockSolverAsync({
        subjects,
        teacherCapacities,
        teachers,
        students: anonymizedStudents,
        analysis,
        config,
        lockedPlacements,
        mode,
        onProgress: (percent, stageLabel) => {
          setSolverProgress({ percent, stageLabel, mode });
        },
      });
      activeWorkerJobRef.current = job;

      job.promise
        .then((fresh) => {
          if (activeWorkerJobRef.current !== job) return;
          activeWorkerJobRef.current = null;
          setSolverProgress(null);
          setCustomScenarios(fresh);
          setPythonLog('');
          const lockMsg =
            lockedPlacements.length > 0 ? ` (핀 고정 ${lockedPlacements.length}반 유지)` : '';
          setOptimizationSummary(
            `SA+Tabu 메타휴리스틱 완료${lockMsg} — A 충돌 ${fresh.current.verification.conflictStudents}명(σ=${fresh.current.verification.loadStdDev}) / B 충돌 ${fresh.expand.verification.conflictStudents}명 / C 충돌 ${fresh.joint.verification.conflictStudents}명`
          );
          showToast(
            'success',
            `Web Worker SA+Tabu 심층 메타휴리스틱 최적화 완료!${lockMsg}`
          );
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (activeWorkerJobRef.current === job) {
            activeWorkerJobRef.current = null;
            setSolverProgress(null);
            showToast(
              'error',
              err instanceof Error ? err.message : '메타휴리스틱 솔버 실행에 실패했습니다.'
            );
          }
        });
    },
    [
      analysis,
      anonymizedStudents,
      config,
      lockedPlacements,
      pushUndoCheckpoint,
      showToast,
      subjects,
      teacherCapacities,
      teachers,
    ]
  );

  // Run Gemini Stage 1
  const runGeminiOptimization = useCallback(async () => {
    if (!apiKey.trim()) {
      showToast('error', '우측 상단 [API 키 설정]에서 Google AI Studio 키를 먼저 등록해 주세요.');
      return;
    }
    pushUndoCheckpoint();
    setIsOptimizingGemini(true);
    try {
      const result = await runGeminiBlockOptimization({
        apiKey,
        subjects,
        teacherCapacities,
        teachers,
        anonymizedStudents,
        localStudentMap,
        analysis,
        config,
        lockedPlacements,
      });
      setCustomScenarios(result.scenarios);
      setOptimizationSummary(result.optimizationSummary);
      setPythonLog(result.pythonExecutionLog);
      showToast('success', `Gemini 3.5 Flash-Lite Python 최적화 및 Best-of-Both 검증 완료!`);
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
    lockedPlacements,
    pushUndoCheckpoint,
    showToast,
    subjects,
    teacherCapacities,
    teachers,
  ]);

  // Run Gemini Stage 2
  const generateCommitteeReportWithGemini = useCallback(async () => {
    if (!apiKey.trim()) {
      const offlineDraft = buildOfflineCommitteeReport(
        analysis,
        activeScenario,
        config,
        subjects,
        teacherCapacities
      );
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
        subjects,
        teacherCapacities,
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
  }, [
    activeScenario,
    analysis,
    apiKey,
    config,
    localStudentMap,
    showToast,
    subjects,
    teacherCapacities,
  ]);

  const regenerateOfflineReport = useCallback(() => {
    const offlineDraft = buildOfflineCommitteeReport(
      analysis,
      activeScenario,
      config,
      subjects,
      teacherCapacities
    );
    setCommitteeReport(offlineDraft);
    showToast('success', '채택 시나리오 수치를 반영해 기본 심의 소견·안내문을 갱신했습니다.');
  }, [activeScenario, analysis, config, showToast, subjects, teacherCapacities]);

  const updateReportField = useCallback(
    <K extends keyof CommitteeReport>(field: K, value: CommitteeReport[K]) => {
      setCommitteeReport((prev) => {
        const base =
          prev ??
          buildOfflineCommitteeReport(analysis, activeScenario, config, subjects, teacherCapacities);
        return {
          ...base,
          [field]: value,
          source: 'edited',
        };
      });
    },
    [activeScenario, analysis, config, subjects, teacherCapacities]
  );

  // CSV Imports
  const importDemandCsv = useCallback(
    (csvText: string, filename: string, customMapping?: CsvColumnMapping, encoding?: string) => {
      const result = parseDemandSurveyCsv(csvText, undefined, customMapping);
      if (result.anonymizedStudents.length === 0) {
        showToast('error', '유효한 학생 선택과목 행을 찾지 못했습니다. CSV 형식을 확인해 주세요.');
        return;
      }
      const nextTeachers = buildDefaultTeachersForSubjects(result.subjects, teacherCapacities);
      setSubjects(result.subjects);
      setTeachers(nextTeachers);
      setTeacherCapacities((caps) => syncDepartmentCapacitiesFromTeachers(nextTeachers, caps));
      setAnonymizedStudents(result.anonymizedStudents);
      setLocalStudentMap(result.localStudentMap);
      setIsAnonymousSnapshotLoaded(false);
      setCustomScenarios(null);
      setCommitteeReport(null);
      setChoiceChangeLogs([]);
      setUndoStack([]);
      setRedoStack([]);
      preservedLocksRef.current = [];
      hasUserInteractedRef.current = true;
      const encTag = encoding ? ` · ${encoding.toUpperCase()}` : '';
      setDataSourceLabel(`${filename} (${result.anonymizedStudents.length}명${encTag} · 익명화)`);

      const aliasInfo =
        result.normalizedAliases.length > 0
          ? ` (과목명 표기 ${result.normalizedAliases.length}건 자동 통합)`
          : '';
      showToast(
        'success',
        `수요조사 ${result.anonymizedStudents.length}명 로드 완료!${aliasInfo} 학번·성명은 로컬 메모리로 분리되었습니다.`
      );
    },
    [showToast, teacherCapacities]
  );

  const importTeacherCsv = useCallback(
    (csvText: string, filename: string) => {
      const firstLine = csvText.replace(/^\uFEFF/, '').split(/\r?\n/)[0] ?? '';
      if (/교사명|담당과목|subjects/i.test(firstLine)) {
        const profiles = parseTeacherProfilesCsv(csvText, subjects);
        if (profiles.length === 0) {
          showToast('error', '개별 교사 CSV에서 유효한 교사 행을 찾지 못했습니다.');
          return;
        }
        setTeachers(profiles);
        setTeacherCapacities((caps) => syncDepartmentCapacitiesFromTeachers(profiles, caps));
        setCustomScenarios(null);
        showToast('success', `개별 교사 매핑(${filename}, ${profiles.length}명)을 반영했습니다.`);
        return;
      }

      const parsed = parseTeacherCapacityCsv(csvText);
      if (parsed.length === 0) {
        showToast('error', '교원 시수표 CSV에서 유효한 교과 행을 찾지 못했습니다.');
        return;
      }
      setTeacherCapacities(parsed);
      setTeachers(buildDefaultTeachersForSubjects(subjects, parsed));
      setCustomScenarios(null);
      showToast('success', `교원 시수표(${filename}, ${parsed.length}개 교과)를 반영했습니다.`);
    },
    [showToast, subjects]
  );

  const loadSampleDataset = useCallback(
    (
      studentCount = 300,
      seed = 20260302,
      label?: string,
      curriculumVersion: CurriculumVersion = config.curriculumVersion ?? '2022'
    ) => {
      const ds = generateRealisticSampleDataset(studentCount, seed, curriculumVersion);
      setConfig((prev) => ({ ...prev, curriculumVersion }));
      setSubjects(ds.subjects);
      setTeacherCapacities(ds.teacherCapacities);
      setTeachers(ds.teachers);
      setAnonymizedStudents(ds.anonymizedStudents);
      setLocalStudentMap(ds.localStudentMap);
      setIsAnonymousSnapshotLoaded(false);
      setCustomScenarios(null);
      setCommitteeReport(null);
      setChoiceChangeLogs([]);
      setUndoStack([]);
      setRedoStack([]);
      preservedLocksRef.current = [];
      hasUserInteractedRef.current = true;
      setDataSourceLabel(
        label ?? `${curriculumVersion} 개정 샘플 (${studentCount}명 × ${ds.subjects.length}과목 택3)`
      );
      showToast(
        'success',
        `${curriculumVersion} 개정 교육과정 ${studentCount}명 모의 수요조사 데이터를 불러왔습니다.`
      );
    },
    [config.curriculumVersion, showToast]
  );

  // Zero-PII Project Collaboration Bundle (.creditplan.json) Export / Import
  const exportProjectBundle = useCallback(() => {
    try {
      const built = exportZeroPiiProjectBundle({
        dataSourceLabel,
        config,
        subjects,
        teacherCapacities,
        teachers,
        anonymizedStudents,
        localStudentMap,
        scenarios,
        activeScenarioKey,
        committeeReport: effectiveReport,
        choiceChangeLogs,
        snapshots,
      });
      triggerFileDownload(built.blob, built.filename);
      showToast(
        'success',
        `Zero-PII 협업 프로젝트(${built.filename})를 저장했습니다. (학생 실명 0건 포함)`
      );
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : '프로젝트 파일 내보내기 중 오류가 발생했습니다.'
      );
    }
  }, [
    activeScenarioKey,
    anonymizedStudents,
    config,
    dataSourceLabel,
    effectiveReport,
    localStudentMap,
    scenarios,
    showToast,
    snapshots,
    subjects,
    teacherCapacities,
    teachers,
  ]);

  const importProjectBundle = useCallback(
    (jsonText: string, filename: string) => {
      try {
        const { bundle, restoredConfig } = parseProjectBundleJson(jsonText);
        const restoredTeachers =
          bundle.teachers.length > 0
            ? bundle.teachers
            : buildDefaultTeachersForSubjects(bundle.subjects, bundle.teacherCapacities);

        setConfig(restoredConfig);
        setSubjects(bundle.subjects);
        setTeacherCapacities(bundle.teacherCapacities);
        setTeachers(restoredTeachers);
        setAnonymizedStudents(bundle.anonymizedStudents);
        // Zero-PII 협업 파일은 익명 데이터이므로 실명 맵 초기화
        setLocalStudentMap(new Map());
        setIsAnonymousSnapshotLoaded(true);
        setActiveScenarioKey(bundle.activeScenarioKey);
        setCommitteeReport(bundle.committeeReport ?? null);
        setChoiceChangeLogs(bundle.choiceChangeLogs ?? []);
        setUndoStack([]);
        setRedoStack([]);
        hasUserInteractedRef.current = true;

        if (bundle.savedScenarios) {
          const buildVerified = (saved: NonNullable<typeof bundle.savedScenarios>[ScenarioKey]): BlockScenario => ({
            ...saved,
            verification: verifyBlockSchedule({
              subjects: bundle.subjects,
              teacherCapacities: bundle.teacherCapacities,
              teachers: restoredTeachers,
              students: bundle.anonymizedStudents,
              placements: saved.placements,
              blockCount: restoredConfig.blockCount,
              maxClassSize: restoredConfig.maxClassSize,
              jointSubjectIds: new Set(saved.jointSubjects.map((j) => j.subjectId)),
              blockAllowedCredits: restoredConfig.blockAllowedCredits,
              roomCapacities: restoredConfig.roomCapacities,
            }),
          });
          setCustomScenarios({
            current: buildVerified(bundle.savedScenarios.current),
            expand: buildVerified(bundle.savedScenarios.expand),
            joint: buildVerified(bundle.savedScenarios.joint),
          });
        } else {
          setCustomScenarios(null);
        }

        setDataSourceLabel(`협업 프로젝트: ${filename} (${bundle.anonymizedStudents.length}명 · 익명)`);
        showToast(
          'success',
          `협업 프로젝트(${filename})를 복원했습니다. 핀 고정·개별교사·시나리오가 그대로 적용되었습니다.`
        );
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : '프로젝트 JSON 불러오기에 실패했습니다.'
        );
      }
    },
    [showToast]
  );

  // Phase 5: IndexedDB Zero-PII 작업 세션 자동 저장 (1.5초 디바운스) & 복원
  useEffect(() => {
    if (!hasUserInteractedRef.current) return;
    const timer = window.setTimeout(() => {
      try {
        const built = exportZeroPiiProjectBundle({
          dataSourceLabel,
          config,
          subjects,
          teacherCapacities,
          teachers,
          anonymizedStudents,
          localStudentMap,
          scenarios,
          activeScenarioKey,
          committeeReport,
          choiceChangeLogs,
        });
        void saveWorkspaceDraft(dataSourceLabel, built.jsonText);
      } catch {
        // 자동저장 직렬화 실패 시 UI 방해 없이 무시
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [
    activeScenarioKey,
    anonymizedStudents,
    choiceChangeLogs,
    committeeReport,
    config,
    dataSourceLabel,
    localStudentMap,
    scenarios,
    subjects,
    teacherCapacities,
    teachers,
  ]);

  const restoreWorkspaceDraft = useCallback(() => {
    if (!pendingDraft) return;
    importProjectBundle(pendingDraft.bundleJson, `자동저장본 (${pendingDraft.dataSourceLabel})`);
    setPendingDraft(null);
  }, [importProjectBundle, pendingDraft]);

  const dismissWorkspaceDraft = useCallback(() => {
    setPendingDraft(null);
    void clearWorkspaceDraft();
  }, []);

  // IndexedDB Snapshots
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
        teachers,
        anonymizedStudents,
        config,
      };
      await saveSnapshot(snap);
      const updated = await listSnapshots();
      setSnapshots(updated);
      showToast('success', `스냅샷 "${trimmed}"을(를) 브라우저 IndexedDB에 저장했습니다.`);
    },
    [anonymizedStudents, config, showToast, snapshots.length, subjects, teacherCapacities, teachers]
  );

  const loadSnapshotById = useCallback(
    (id: string) => {
      const snap = snapshots.find((s) => s.id === id);
      if (!snap) return;
      setSubjects(snap.subjects);
      setTeacherCapacities(snap.teacherCapacities);
      setTeachers(
        snap.teachers && snap.teachers.length > 0
          ? snap.teachers
          : buildDefaultTeachersForSubjects(snap.subjects, snap.teacherCapacities)
      );
      setAnonymizedStudents(snap.anonymizedStudents);
      setLocalStudentMap(new Map());
      setIsAnonymousSnapshotLoaded(true);
      setConfig({
        ...DEFAULT_SIMULATION_CONFIG,
        ...snap.config,
      });
      setCustomScenarios(null);
      setCommitteeReport(null);
      setUndoStack([]);
      setRedoStack([]);
      setDataSourceLabel(`스냅샷: ${snap.label} (${snap.studentCount}명 · 익명 모드)`);
      showToast(
        'info',
        `스냅샷 "${snap.label}"을(를) 불러왔습니다. (Zero-PII 원칙에 따라 실명 맵은 초기화됨)`
      );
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
  const exportHwpxReport = useCallback(async (overrideMode?: HwpxTemplateMode) => {
    setIsExportingHwpx(true);
    try {
      const mode = overrideMode ?? config.hwpxTemplateMode ?? 'committee';
      const built = await buildCreditReportHwpx({
        analysis,
        scenario: activeScenario,
        allScenarios: scenarios,
        subjects,
        teacherCapacities,
        teachers,
        report: effectiveReport,
        config,
        templateMode: mode,
        multiGradePool,
        graduationAudit,
        freeBlockReport,
      });
      triggerFileDownload(built.blob, built.filename);
      showToast(
        'success',
        `${mode === 'draft' ? '행안부 표준 기안문' : '교육과정위원회 보고서'}(${built.filename})를 내려받았습니다.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '.hwpx 파일 생성 중 오류가 발생했습니다.';
      showToast('error', msg);
    } finally {
      setIsExportingHwpx(false);
    }
  }, [
    activeScenario,
    analysis,
    config,
    effectiveReport,
    freeBlockReport,
    graduationAudit,
    multiGradePool,
    scenarios,
    showToast,
    subjects,
    teacherCapacities,
    teachers,
  ]);

  const exportBlockAssignmentCsv = useCallback(
    (includeRealIdentity = true) => {
      const useReal = includeRealIdentity && localStudentMap.size > 0;
      const csvStr = buildStudentBlockAssignmentCsv({
        scenario: activeScenario,
        subjects,
        localStudentMap,
        blockCount: config.blockCount,
        includeRealIdentity: useReal,
      });
      const blob = new Blob([csvStr], { type: 'text/csv;charset=utf-8' });
      const safeSchool = config.schoolName.replace(/[^\w가-힣-]/g, '') || 'CreditPlan';
      const suffix = useReal ? '실명재결합' : '익명코드';
      const filename = `${safeSchool}_학생별_이동수업블록배정_${suffix}.csv`;
      triggerFileDownload(blob, filename);
      showToast('success', `학생별 이동수업 배정표(${filename})를 내려받았습니다.`);
    },
    [activeScenario, config.blockCount, config.schoolName, localStudentMap, showToast, subjects]
  );

  const exportTeacherTimetableCsv = useCallback(() => {
    const csvStr = buildTeacherTimetableCsv({
      scenario: activeScenario,
      subjects,
      teachers,
      blockCount: config.blockCount,
    });
    const blob = new Blob([csvStr], { type: 'text/csv;charset=utf-8' });
    const safeSchool = config.schoolName.replace(/[^\w가-힣-]/g, '') || 'CreditPlan';
    const filename = `${safeSchool}_교사별_이동수업블록시간표.csv`;
    triggerFileDownload(blob, filename);
    showToast('success', `교사별 블록 시간표(${filename})를 내려받았습니다.`);
  }, [activeScenario, config.blockCount, config.schoolName, showToast, subjects, teachers]);

  const exportAttendanceRosterZip = useCallback(
    async (includeRealIdentity = true) => {
      setIsExportingRosterZip(true);
      try {
        const built = await buildAttendanceRosterZip({
          scenario: activeScenario,
          subjects,
          teachers,
          students: anonymizedStudents,
          localStudentMap,
          config,
          choiceChangeLogs,
          includeRealIdentity,
        });
        triggerFileDownload(built.blob, built.filename);
        showToast(
          'success',
          `이동수업 출석부·교사시간표 패키지(${built.sectionRosterCount}개 분반 출석부 포함)를 내려받았습니다.`
        );
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : '출석부 ZIP 생성 중 오류가 발생했습니다.'
        );
      } finally {
        setIsExportingRosterZip(false);
      }
    },
    [activeScenario, anonymizedStudents, choiceChangeLogs, config, localStudentMap, showToast, subjects, teachers]
  );

  // Phase 5: 통합 다중 시트 엑셀(.xlsx) 내보내기
  const exportIntegratedExcel = useCallback(
    async (includeRealIdentity = true) => {
      setIsExportingExcel(true);
      try {
        const built = await buildIntegratedExcelWorkbook({
          analysis,
          scenario: activeScenario,
          subjects,
          teacherCapacities,
          teachers,
          students: anonymizedStudents,
          localStudentMap,
          config,
          choiceChangeLogs,
          includeRealIdentity,
        });
        triggerFileDownload(built.blob, built.filename);
        showToast(
          'success',
          `통합 엑셀 워크북(${built.filename}, ${built.sheetNames.length}개 시트)을 내려받았습니다.`
        );
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : '엑셀(.xlsx) 파일 생성 중 오류가 발생했습니다.'
        );
      } finally {
        setIsExportingExcel(false);
      }
    },
    [
      activeScenario,
      analysis,
      anonymizedStudents,
      choiceChangeLogs,
      config,
      localStudentMap,
      showToast,
      subjects,
      teacherCapacities,
      teachers,
    ]
  );

  // Phase 5: 학생 개인별 이동수업 배정표 카드(.hwpx) 내보내기
  const exportStudentCardsHwpx = useCallback(
    async (homeroomFilter = 'ALL', includeRealIdentity = true) => {
      setIsExportingCardsHwpx(true);
      try {
        const built = await buildStudentTimetableCardsHwpx({
          scenario: activeScenario,
          subjects,
          teachers,
          localStudentMap,
          config,
          homeroomFilter,
          includeRealIdentity,
        });
        triggerFileDownload(built.blob, built.filename);
        showToast(
          'success',
          `학생 개인별 이동수업 배정표(${built.filename}, ${built.studentCount}명)를 내려받았습니다.`
        );
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : '학생 배정표 .hwpx 생성 중 오류가 발생했습니다.'
        );
      } finally {
        setIsExportingCardsHwpx(false);
      }
    },
    [activeScenario, config, localStudentMap, showToast, subjects, teachers]
  );

  const exportComciganCsv = useCallback(() => {
    const csvStr = buildComciganBlockCsv({
      scenario: activeScenario,
      subjects,
      teachers,
      config,
    });
    const blob = new Blob([csvStr], { type: 'text/csv;charset=utf-8' });
    const safeSchool = config.schoolName.replace(/[^\w가-힣-]/g, '') || 'CreditPlan';
    const filename = `${safeSchool}_컴시간알리미_이동수업블록군.csv`;
    triggerFileDownload(blob, filename);
    showToast('success', `컴시간알리미 연계용 블록군 CSV(${filename})를 내려받았습니다.`);
  }, [activeScenario, config, showToast, subjects, teachers]);

  const exportNeisUploadCsv = useCallback(
    (includeRealIdentity = true) => {
      const useReal = includeRealIdentity && localStudentMap.size > 0;
      const csvStr = buildNeisElectiveUploadCsv({
        scenario: activeScenario,
        subjects,
        teachers,
        localStudentMap,
        config,
        includeRealIdentity: useReal,
      });
      const blob = new Blob([csvStr], { type: 'text/csv;charset=utf-8' });
      const safeSchool = config.schoolName.replace(/[^\w가-힣-]/g, '') || 'CreditPlan';
      const suffix = useReal ? '실명재결합' : '익명코드';
      const filename = `${safeSchool}_나이스_이동수업반편성_${suffix}.csv`;
      triggerFileDownload(blob, filename);
      showToast('success', `나이스(NEIS) 이동수업 반편성 CSV(${filename})를 내려받았습니다.`);
    },
    [activeScenario, config, localStudentMap, showToast, subjects, teachers]
  );

  return {
    config,
    updateConfig,
    updateBlockAllowedCredits,
    updateRoomCapacity,
    updateOtherGradeWorkload,
    updateGraduationBaseline,
    updateHomebaseCapacity,
    toggleOptimizeHomebaseOverflow,
    updateHwpxTemplateMode,
    subjects,
    teacherCapacities,
    teachers,
    anonymizedStudents,
    localStudentMap,
    isAnonymousSnapshotLoaded,
    dataSourceLabel,
    apiKey,
    setApiKey,
    analysis,
    scenarioAnalysis,
    multiGradePool,
    graduationAudit,
    freeBlockReport,
    scenarios,
    activeScenarioKey,
    setActiveScenarioKey,
    activeScenario,
    optimizationSummary,
    pythonLog,
    effectiveReport,
    choiceChangeLogs,
    pendingDraft,
    restoreWorkspaceDraft,
    dismissWorkspaceDraft,
    snapshots,
    compareSnapshot,
    compareAnalysis,
    compareSnapshotId,
    setCompareSnapshotId,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    undo,
    redo,
    isOptimizingGemini,
    isGeneratingReport,
    isExportingHwpx,
    isExportingRosterZip,
    isExportingExcel,
    isExportingCardsHwpx,
    isSolvingOffline: solverProgress !== null,
    solverProgress,
    toast,
    dismissToast: () => setToast(null),
    adjustSubjectSections,
    resetSubjectOverride,
    toggleJointCurriculum,
    updateSubjectCredits,
    updateSubjectRoomType,
    updateTeacherCapacity,
    addTeacherProfile,
    updateTeacherProfile,
    removeTeacherProfile,
    moveSectionToBlock,
    toggleSectionLock,
    assignSectionTeacher,
    applyConflictSwap,
    revertChoiceChange,
    runOfflineSolver,
    cancelOfflineSolver,
    runGeminiOptimization,
    generateCommitteeReportWithGemini,
    regenerateOfflineReport,
    updateReportField,
    importDemandCsv,
    importTeacherCsv,
    loadSampleDataset,
    exportProjectBundle,
    importProjectBundle,
    saveCurrentSnapshot,
    loadSnapshotById,
    removeSnapshotById,
    exportHwpxReport,
    exportBlockAssignmentCsv,
    exportTeacherTimetableCsv,
    exportAttendanceRosterZip,
    exportComciganCsv,
    exportNeisUploadCsv,
    exportIntegratedExcel,
    exportStudentCardsHwpx,
  };
}
