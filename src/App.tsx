import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Cpu,
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  GraduationCap,
  Grid3X3,
  History,
  IdCard,
  KeyRound,
  Layers,
  Loader2,
  Redo2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  TableProperties,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { useCreditSimulator } from './hooks/useCreditSimulator';
import { DemandImportPanel } from './components/DemandImportPanel';
import { StudentTimetableCardsModal } from './components/StudentTimetableCardsModal';
import { SectionAndTeacherTab } from './components/tabs/SectionAndTeacherTab';
import { CoSelectionHeatmapTab } from './components/tabs/CoSelectionHeatmapTab';
import { BlockDragBoardTab } from './components/tabs/BlockDragBoardTab';
import { CommitteeReportTab } from './components/tabs/CommitteeReportTab';
import { WorkbenchInsightsTab } from './components/tabs/WorkbenchInsightsTab';
import { loadPublicPcMode } from './services/gemini/geminiClient';
import { getBlockLabel } from './types/creditPlan';

type ActiveTab = 'sections' | 'heatmap' | 'blocks' | 'report' | 'workbench';

const TAB_ITEMS: { id: ActiveTab; label: string; icon: React.ReactNode }[] = [
  {
    id: 'sections',
    label: '분반 · 개별교사 · 교실',
    icon: <TableProperties className="h-4 w-4" />,
  },
  {
    id: 'heatmap',
    label: '공선택 충돌 히트맵',
    icon: <Grid3X3 className="h-4 w-4" />,
  },
  {
    id: 'blocks',
    label: '이동수업 블록 드래그 보드',
    icon: <Layers className="h-4 w-4" />,
  },
  {
    id: 'workbench',
    label: '다학년 · 192학점 · 공강 · 연계',
    icon: <Compass className="h-4 w-4" />,
  },
  {
    id: 'report',
    label: '심의 소견 & 공문서 .hwpx',
    icon: <FileText className="h-4 w-4" />,
  },
];

function attachLightDismissFallback(dialog: HTMLDialogElement | null) {
  if (!dialog) return () => {};
  if ('closedBy' in HTMLDialogElement.prototype) return () => {};

  const isOutside = (e: PointerEvent) => {
    const r = dialog.getBoundingClientRect();
    return (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };
  let pressedOutside = false;
  const onDown = (e: PointerEvent) => {
    pressedOutside = isOutside(e);
  };
  const onUp = (e: PointerEvent) => {
    if (pressedOutside && isOutside(e)) {
      dialog.close();
    }
  };
  dialog.addEventListener('pointerdown', onDown);
  dialog.addEventListener('pointerup', onUp);
  return () => {
    dialog.removeEventListener('pointerdown', onDown);
    dialog.removeEventListener('pointerup', onUp);
  };
}

export function App() {
  const sim = useCreditSimulator();
  const [activeTab, setActiveTab] = useState<ActiveTab>('sections');
  const [draftApiKey, setDraftApiKey] = useState(sim.apiKey);
  const [publicPc, setPublicPc] = useState(loadPublicPcMode);
  const [isStudentCardsOpen, setIsStudentCardsOpen] = useState(false);

  const importDialogRef = useRef<HTMLDialogElement>(null);
  const apiKeyDialogRef = useRef<HTMLDialogElement>(null);
  const tabButtonRefs = useRef<Record<ActiveTab, HTMLButtonElement | null>>({
    sections: null,
    heatmap: null,
    blocks: null,
    workbench: null,
    report: null,
  });

  useEffect(() => {
    const clean1 = attachLightDismissFallback(importDialogRef.current);
    const clean2 = attachLightDismissFallback(apiKeyDialogRef.current);
    return () => {
      clean1();
      clean2();
    };
  }, []);

  // Keyboard shortcuts: Ctrl/Cmd+Z (Undo), Ctrl/Cmd+Shift+Z (Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          if (sim.canRedo) sim.redo();
        } else {
          if (sim.canUndo) sim.undo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sim]);

  const openImportDialog = () => {
    importDialogRef.current?.showModal();
  };

  const openApiKeyDialog = () => {
    setDraftApiKey(sim.apiKey);
    setPublicPc(loadPublicPcMode());
    apiKeyDialogRef.current?.showModal();
  };

  const handleSaveApiKey = (e: React.FormEvent) => {
    e.preventDefault();
    sim.setApiKey(draftApiKey, publicPc);
    apiKeyDialogRef.current?.close();
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const nextIdx =
        e.key === 'ArrowRight'
          ? (idx + 1) % TAB_ITEMS.length
          : (idx - 1 + TAB_ITEMS.length) % TAB_ITEMS.length;
      const nextTab = TAB_ITEMS[nextIdx].id;
      setActiveTab(nextTab);
      tabButtonRefs.current[nextTab]?.focus();
    }
  };

  const ver = sim.activeScenario.verification;
  const totalTeacherViolations =
    ver.teacherViolations.length +
    ver.individualTeacherViolations.length +
    ver.teacherUnavailableViolations.length;
  const totalRoomCreditViolations =
    ver.roomViolations.length + ver.creditBlockViolations.length;
  const conflictZero =
    ver.conflictStudents === 0 &&
    totalTeacherViolations === 0 &&
    totalRoomCreditViolations === 0;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top App Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base font-extrabold tracking-tight text-slate-900">
                  CreditPlan
                </h1>
                <span className="inline-flex items-center rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                  {sim.config.curriculumVersion ?? '2022'} 개정
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                  <ShieldCheck className="h-3 w-3" />
                  Zero-PII 익명화 게이트
                </span>
                {sim.isAnonymousSnapshotLoaded && (
                  <span className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                    익명 스냅샷 모드
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                고교학점제 선택과목 분반 & 이동수업 블록 시뮬레이터 ·{' '}
                <span className="font-medium text-slate-700">{sim.dataSourceLabel}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Undo / Redo */}
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={sim.undo}
                disabled={!sim.canUndo}
                title="실행 취소 (Ctrl+Z)"
                aria-label="실행 취소"
                className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={sim.redo}
                disabled={!sim.canRedo}
                title="다시 실행 (Ctrl+Shift+Z)"
                aria-label="다시 실행"
                className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={openImportDialog}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5 text-indigo-600" />
              CSV·엑셀 업로드 · 스냅샷 ({sim.snapshots.length})
            </button>

            <button
              type="button"
              onClick={openApiKeyDialog}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                sim.apiKey
                  ? 'border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              {sim.apiKey ? 'Gemini API 연결됨' : 'API 키 설정 (선택)'}
            </button>
          </div>
        </div>

        {/* Simulation Control Bar */}
        <div className="border-t border-slate-100 bg-slate-50/80">
          <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
            {/* Live Sliders */}
            <div className="flex flex-wrap items-center gap-5 text-xs">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
                <label className="flex items-center gap-2">
                  <span className="font-semibold text-slate-700">분반 상한</span>
                  <input
                    type="range"
                    min={22}
                    max={30}
                    value={sim.config.maxClassSize}
                    onChange={(e) =>
                      sim.updateConfig({ maxClassSize: Number(e.target.value) })
                    }
                    className="w-24 accent-indigo-600 cursor-pointer"
                  />
                  <span className="w-10 font-bold tabular-nums text-indigo-700">
                    {sim.config.maxClassSize}명
                  </span>
                </label>
              </div>

              <label className="flex items-center gap-2">
                <span className="font-semibold text-slate-700">소인수 기준</span>
                <input
                  type="range"
                  min={8}
                  max={15}
                  value={sim.config.smallClassThreshold}
                  onChange={(e) =>
                    sim.updateConfig({ smallClassThreshold: Number(e.target.value) })
                  }
                  className="w-20 accent-amber-600 cursor-pointer"
                />
                <span className="w-12 font-bold tabular-nums text-amber-700">
                  {sim.config.smallClassThreshold}명 미만
                </span>
              </label>

              <label className="flex items-center gap-2">
                <span className="font-semibold text-slate-700">이동수업 블록</span>
                <input
                  type="range"
                  min={3}
                  max={6}
                  value={sim.config.blockCount}
                  onChange={(e) =>
                    sim.updateConfig({ blockCount: Number(e.target.value) })
                  }
                  className="w-20 accent-slate-800 cursor-pointer"
                />
                <span className="w-16 font-bold tabular-nums text-slate-800">
                  {sim.config.blockCount}블록 ({getBlockLabel(0)}~
                  {getBlockLabel(sim.config.blockCount - 1)})
                </span>
              </label>

              {sim.solverProgress && (
                <div className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-800">
                  <Loader2 className="h-3 w-3 animate-spin text-indigo-600" />
                  <span>
                    {sim.solverProgress.stageLabel} ({sim.solverProgress.percent}%)
                  </span>
                  <button
                    type="button"
                    onClick={sim.cancelOfflineSolver}
                    aria-label="솔버 중단"
                    className="inline-flex items-center gap-0.5 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Square className="h-2.5 w-2.5 fill-current" />
                    중단
                  </button>
                </div>
              )}
            </div>

            {/* Optimization & Export Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  sim.runOfflineSolver('deep');
                  setActiveTab('blocks');
                }}
                disabled={sim.solverProgress?.mode === 'deep'}
                title="Web Worker에서 Simulated Annealing + Tabu 심층 메타휴리스틱 실행"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60 cursor-pointer"
              >
                {sim.solverProgress?.mode === 'deep' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                ) : (
                  <Cpu className="h-3.5 w-3.5 text-slate-600" />
                )}
                SA 심층 솔버
              </button>

              <button
                type="button"
                onClick={() => {
                  void sim.runGeminiOptimization();
                  setActiveTab('blocks');
                }}
                disabled={sim.isOptimizingGemini}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
              >
                {sim.isOptimizingGemini ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Gemini 3종 최적화
              </button>

              <div className="h-4 w-px bg-slate-300 mx-0.5 hidden sm:block" />

              <button
                type="button"
                onClick={() => void sim.exportHwpxReport()}
                disabled={sim.isExportingHwpx}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                {sim.isExportingHwpx ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileDown className="h-3.5 w-3.5" />
                )}
                심의 보고서 .hwpx
              </button>

              <button
                type="button"
                onClick={() => void sim.exportAttendanceRosterZip(true)}
                disabled={sim.isExportingRosterZip}
                title="전체 배정표 + 교사별 블록 시간표 + 충돌 상담표 + 분반별 출석부 일괄 ZIP"
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-60 cursor-pointer"
              >
                {sim.isExportingRosterZip ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FolderArchive className="h-3.5 w-3.5 text-indigo-600" />
                )}
                출석부·시간표 ZIP
              </button>

              <button
                type="button"
                onClick={() => void sim.exportIntegratedExcel(true)}
                disabled={sim.isExportingExcel}
                title="전체 배정·블록·교사·교과시수·충돌상담·정정이력 6시트 통합 엑셀(.xlsx)"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 cursor-pointer"
              >
                {sim.isExportingExcel ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                )}
                통합 .xlsx
              </button>

              <button
                type="button"
                onClick={() => setIsStudentCardsOpen(true)}
                title="학생 개인별 이동수업 배정표 카드 (A4 4분할 인쇄 / .hwpx 출력)"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <IdCard className="h-3.5 w-3.5 text-indigo-600" />
                개인 배정표
              </button>

              <button
                type="button"
                onClick={() => sim.exportBlockAssignmentCsv(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-emerald-700" />
                배정 CSV
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 sm:px-6 py-6 space-y-5">
        {/* Auto-Saved Session Restore Banner */}
        {sim.pendingDraft && (
          <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 shadow-2xs">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-amber-700 shrink-0" />
              <span>
                이전 자동저장 작업본이 있습니다:{' '}
                <strong>{sim.pendingDraft.dataSourceLabel}</strong> (저장 시각:{' '}
                {new Date(sim.pendingDraft.savedAt).toLocaleString('ko-KR')})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={sim.restoreWorkspaceDraft}
                className="rounded-lg bg-amber-700 px-3 py-1 font-semibold text-white hover:bg-amber-800 cursor-pointer"
              >
                이전 작업 복원
              </button>
              <button
                type="button"
                onClick={sim.dismissWorkspaceDraft}
                className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100 cursor-pointer"
              >
                무시하고 새로 시작
              </button>
            </div>
          </div>
        )}

        {/* Toast Notification */}
        {sim.toast && (
          <div
            role="status"
            aria-live="polite"
            className={`no-print flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium shadow-xs ${
              sim.toast.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-900'
                : sim.toast.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-indigo-200 bg-indigo-50 text-indigo-900'
            }`}
          >
            <span>{sim.toast.message}</span>
            <button
              type="button"
              onClick={sim.dismissToast}
              aria-label="알림 닫기"
              className="rounded p-0.5 hover:bg-black/5 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Executive KPI Summary Strip */}
        <section
          aria-label="핵심 지표 요약"
          className="no-print grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
        >
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <span className="text-[11px] font-semibold text-slate-500">수요조사 참여 학생</span>
            <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums">
              {sim.analysis.totalStudents}
              <span className="ml-1 text-xs font-medium text-slate-500">명</span>
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
              1인 평균 {sim.analysis.avgChoicesPerStudent}과목 · 교사 {sim.teachers.length}명 매핑
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <span className="text-[11px] font-semibold text-slate-500">
              채택안 개설 분반 / 시수 ({sim.activeScenario.key.toUpperCase()})
            </span>
            <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums">
              {sim.scenarioAnalysis.totalSections}
              <span className="ml-1 text-xs font-medium text-slate-500">분반</span>
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
              주당 총 {sim.scenarioAnalysis.totalRequiredHours}시간 필요
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <span className="text-[11px] font-semibold text-slate-500">
              소인수 전환 후보 (&lt;{sim.config.smallClassThreshold}명)
            </span>
            <p className="mt-1 text-2xl font-extrabold tracking-tight text-amber-700 tabular-nums">
              {sim.analysis.smallClassSubjects.length}
              <span className="ml-1 text-xs font-medium text-amber-600">과목</span>
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400 truncate">
              {sim.analysis.smallClassSubjects.length > 0
                ? sim.analysis.smallClassSubjects.map((s) => s.subject.name).join(', ')
                : '해당 과목 없음'}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <span className="text-[11px] font-semibold text-slate-500">
              교과 시수 부족 ({sim.activeScenario.key.toUpperCase()}안)
            </span>
            <p
              className={`mt-1 text-2xl font-extrabold tracking-tight tabular-nums ${
                sim.scenarioAnalysis.totalShortageHours > 0 ? 'text-rose-600' : 'text-emerald-700'
              }`}
            >
              {sim.scenarioAnalysis.totalShortageHours > 0
                ? `-${sim.scenarioAnalysis.totalShortageHours}`
                : '0'}
              <span className="ml-1 text-xs font-medium">시간</span>
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {sim.scenarioAnalysis.totalShortageHours > 0
                ? '시간강사·순회교사 검토 필요'
                : '현행 교원 시수 내 충당'}
            </p>
          </div>

          <div
            className={`col-span-2 sm:col-span-1 rounded-2xl border p-4 shadow-xs ${
              conflictZero
                ? 'border-emerald-200 bg-emerald-50/70'
                : 'border-rose-200 bg-rose-50/70'
            }`}
          >
            <span className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
              {conflictZero ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
              )}
              수강 충돌 학생 ({sim.activeScenario.key.toUpperCase()}안)
            </span>
            <p
              className={`mt-1 text-2xl font-extrabold tracking-tight tabular-nums ${
                ver.conflictStudents === 0 ? 'text-emerald-800' : 'text-rose-700'
              }`}
            >
              {ver.conflictStudents}
              <span className="ml-1 text-xs font-medium">명</span>
            </p>
            <p className="mt-0.5 text-[11px] text-slate-600 tabular-nums">
              교사위반 {totalTeacherViolations}건 · 교실/학점 {totalRoomCreditViolations}건 · 정원초과{' '}
              {ver.overCapacitySections.length}반
            </p>
          </div>
        </section>

        {/* Accessible 4-Tab Bar */}
        <div
          role="tablist"
          aria-label="고교학점제 시뮬레이터 워크스페이스"
          className="no-print flex items-center overflow-x-auto border-b border-slate-200 bg-white rounded-t-2xl px-2 pt-1 shadow-xs"
        >
          {TAB_ITEMS.map((tab, idx) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabButtonRefs.current[tab.id] = el;
                }}
                type="button"
                role="tab"
                id={`tab-${tab.id}`}
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`flex-none inline-flex items-center gap-2 px-4 py-3 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  isSelected
                    ? 'text-indigo-700'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Active Tab Panel */}
        <div role="tabpanel" aria-labelledby={`tab-${activeTab}`} className="pb-10">
          {activeTab === 'sections' && (
            <SectionAndTeacherTab
              analysis={sim.analysis}
              activeScenario={sim.activeScenario}
              config={sim.config}
              subjects={sim.subjects}
              teachers={sim.teachers}
              snapshots={sim.snapshots}
              compareSnapshotId={sim.compareSnapshotId}
              compareAnalysis={sim.compareAnalysis}
              onSelectCompareSnapshot={sim.setCompareSnapshotId}
              onAdjustSections={sim.adjustSubjectSections}
              onResetOverride={sim.resetSubjectOverride}
              onToggleJoint={sim.toggleJointCurriculum}
              onUpdateCredits={sim.updateSubjectCredits}
              onUpdateRoomType={sim.updateSubjectRoomType}
              onUpdateTeacherCapacity={sim.updateTeacherCapacity}
              onAddTeacher={sim.addTeacherProfile}
              onUpdateTeacher={sim.updateTeacherProfile}
              onRemoveTeacher={sim.removeTeacherProfile}
              onUpdateRoomCapacity={sim.updateRoomCapacity}
            />
          )}

          {activeTab === 'heatmap' && <CoSelectionHeatmapTab analysis={sim.analysis} />}

          {activeTab === 'blocks' && (
            <BlockDragBoardTab
              scenarios={sim.scenarios}
              activeScenarioKey={sim.activeScenarioKey}
              onSelectScenario={sim.setActiveScenarioKey}
              subjects={sim.subjects}
              teachers={sim.teachers}
              anonymizedStudents={sim.anonymizedStudents}
              config={sim.config}
              localStudentMap={sim.localStudentMap}
              choiceChangeLogs={sim.choiceChangeLogs}
              optimizationSummary={sim.optimizationSummary}
              pythonLog={sim.pythonLog}
              onMoveSectionToBlock={sim.moveSectionToBlock}
              onToggleSectionLock={sim.toggleSectionLock}
              onAssignSectionTeacher={sim.assignSectionTeacher}
              onUpdateBlockAllowedCredits={sim.updateBlockAllowedCredits}
              onApplyConflictSwap={sim.applyConflictSwap}
              onRevertChoiceChange={sim.revertChoiceChange}
            />
          )}

          {activeTab === 'workbench' && (
            <WorkbenchInsightsTab
              config={sim.config}
              teachers={sim.teachers}
              localStudentMap={sim.localStudentMap}
              multiGradePool={sim.multiGradePool}
              graduationAudit={sim.graduationAudit}
              freeBlockReport={sim.freeBlockReport}
              isExportingHwpx={sim.isExportingHwpx}
              isExportingExcel={sim.isExportingExcel}
              onUpdateOtherGradeWorkload={sim.updateOtherGradeWorkload}
              onUpdateTeacherOtherHours={(teacherId, otherGradeHours) =>
                sim.updateTeacherProfile(teacherId, { otherGradeHours })
              }
              onUpdateGraduationBaseline={sim.updateGraduationBaseline}
              onUpdateHomebaseCapacity={sim.updateHomebaseCapacity}
              onToggleOptimizeHomebaseOverflow={sim.toggleOptimizeHomebaseOverflow}
              onExportComciganCsv={sim.exportComciganCsv}
              onExportNeisUploadCsv={sim.exportNeisUploadCsv}
              onExportTeacherTimetableCsv={sim.exportTeacherTimetableCsv}
              onExportIntegratedExcel={sim.exportIntegratedExcel}
              onOpenStudentCardsModal={() => setIsStudentCardsOpen(true)}
              onExportHwpxReport={sim.exportHwpxReport}
            />
          )}

          {activeTab === 'report' && (
            <CommitteeReportTab
              analysis={sim.scenarioAnalysis}
              activeScenario={sim.activeScenario}
              config={sim.config}
              report={sim.effectiveReport}
              hasApiKey={Boolean(sim.apiKey)}
              isGenerating={sim.isGeneratingReport}
              isExportingHwpx={sim.isExportingHwpx}
              onUpdateConfig={sim.updateConfig}
              onUpdateHwpxTemplateMode={sim.updateHwpxTemplateMode}
              onUpdateReportField={sim.updateReportField}
              onGenerateWithGemini={sim.generateCommitteeReportWithGemini}
              onRegenerateOffline={sim.regenerateOfflineReport}
              onExportHwpx={sim.exportHwpxReport}
            />
          )}
        </div>
      </main>

      {/* Native <dialog>: CSV Import & Snapshots Modal */}
      <dialog
        ref={importDialogRef}
        aria-labelledby="import-dialog-title"
        {...({ closedby: 'any' } as Record<string, string>)}
        className="w-full rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h1 id="import-dialog-title" className="text-base font-bold text-slate-900">
            수요조사 CSV · 엑셀(.xlsx) 업로드 &amp; 1~3차 비교 스냅샷
          </h1>
          <form method="dialog">
            <button
              type="submit"
              aria-label="창 닫기"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </form>
        </div>
        <div className="p-6 overflow-y-auto max-h-[75dvh]">
          <DemandImportPanel
            studentCount={sim.anonymizedStudents.length}
            subjectCount={sim.subjects.length}
            dataSourceLabel={sim.dataSourceLabel}
            anonymizedStudents={sim.anonymizedStudents}
            localStudentMap={sim.localStudentMap}
            teacherCapacities={sim.teacherCapacities}
            teachers={sim.teachers}
            subjects={sim.subjects}
            snapshots={sim.snapshots}
            onImportDemandCsv={sim.importDemandCsv}
            onImportTeacherCsv={sim.importTeacherCsv}
            onLoadSample={sim.loadSampleDataset}
            onExportProjectBundle={sim.exportProjectBundle}
            onImportProjectBundle={sim.importProjectBundle}
            onSaveSnapshot={sim.saveCurrentSnapshot}
            onLoadSnapshot={sim.loadSnapshotById}
            onDeleteSnapshot={sim.removeSnapshotById}
            onClose={() => importDialogRef.current?.close()}
          />
        </div>
      </dialog>

      {/* Native <dialog>: Gemini BYOK API Key Settings Modal */}
      <dialog
        ref={apiKeyDialogRef}
        aria-labelledby="apikey-dialog-title"
        {...({ closedby: 'any' } as Record<string, string>)}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h1 id="apikey-dialog-title" className="text-base font-bold text-slate-900">
            Google AI Studio API 키 설정 (BYOK)
          </h1>
          <form method="dialog">
            <button
              type="submit"
              aria-label="창 닫기"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </form>
        </div>
        <form onSubmit={handleSaveApiKey} className="p-6 space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            API 키는 이 브라우저에만 저장되며, <strong className="text-slate-800">gemini-3.5-flash-lite</strong>의{' '}
            <code>code_execution</code> 블록 최적화 및 교육과정위원회 심의 소견 생성에 사용됩니다.
            키를 입력하지 않아도 오프라인 솔버와 <code>.hwpx</code>/CSV 내보내기를 모두 사용할 수
            있습니다.
          </p>

          <label className="block text-xs">
            <span className="block font-semibold text-slate-700 mb-1.5">
              Gemini API Key
            </span>
            <input
              type="password"
              autoFocus
              value={draftApiKey}
              onChange={(e) => setDraftApiKey(e.target.value)}
              placeholder="AIza..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </label>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <input
              type="checkbox"
              checked={publicPc}
              onChange={(e) => setPublicPc(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600"
            />
            <span className="text-xs">
              <strong className="text-slate-800">공용 PC (창을 닫으면 API 키 자동 삭제)</strong>
              <span className="mt-0.5 block text-[11px] text-slate-500">
                체크하지 않으면 이 브라우저에 키를 계속 기억합니다.
              </span>
            </span>
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={sim.config.deepOptimization}
              onChange={(e) =>
                sim.updateConfig({ deepOptimization: e.target.checked })
              }
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>심층 추론 모드 사용 (thinking_level: high · 응답 시간 소폭 증가)</span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-2">
            {sim.apiKey && (
              <button
                type="button"
                onClick={() => {
                  setDraftApiKey('');
                  sim.setApiKey('');
                  apiKeyDialogRef.current?.close();
                }}
                className="mr-auto rounded-lg px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
              >
                키 삭제
              </button>
            )}
            <button
              type="button"
              onClick={() => apiKeyDialogRef.current?.close()}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              취소
            </button>
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
            >
              저장
            </button>
          </div>
        </form>
      </dialog>

      {/* Student Personal Timetable Cards Modal (A4 4-up Print + .hwpx Export) */}
      <StudentTimetableCardsModal
        isOpen={isStudentCardsOpen}
        onClose={() => setIsStudentCardsOpen(false)}
        scenario={sim.activeScenario}
        subjects={sim.subjects}
        teachers={sim.teachers}
        localStudentMap={sim.localStudentMap}
        config={sim.config}
        isExportingCardsHwpx={sim.isExportingCardsHwpx}
        onExportCardsHwpx={sim.exportStudentCardsHwpx}
      />
    </div>
  );
}

export default App;
