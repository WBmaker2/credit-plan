import React from 'react';
import {
  FileDown,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type {
  BlockScenario,
  CommitteeReport,
  DemandAnalysisResult,
  HwpxTemplateMode,
  SimulationConfig,
} from '../../types/creditPlan';
import { getBlockLabel } from '../../types/creditPlan';

interface CommitteeReportTabProps {
  analysis: DemandAnalysisResult;
  activeScenario: BlockScenario;
  config: SimulationConfig;
  report: CommitteeReport;
  hasApiKey: boolean;
  isGenerating: boolean;
  isExportingHwpx: boolean;
  onUpdateConfig: (patch: Partial<SimulationConfig>) => void;
  onUpdateHwpxTemplateMode: (mode: HwpxTemplateMode) => void;
  onUpdateReportField: <K extends keyof CommitteeReport>(
    field: K,
    value: CommitteeReport[K]
  ) => void;
  onGenerateWithGemini: () => Promise<void>;
  onRegenerateOffline: () => void;
  onExportHwpx: (overrideMode?: HwpxTemplateMode) => Promise<void>;
}

export const CommitteeReportTab: React.FC<CommitteeReportTabProps> = ({
  analysis,
  activeScenario,
  config,
  report,
  hasApiKey,
  isGenerating,
  isExportingHwpx,
  onUpdateConfig,
  onUpdateHwpxTemplateMode,
  onUpdateReportField,
  onGenerateWithGemini,
  onRegenerateOffline,
  onExportHwpx,
}) => {
  return (
    <div className="space-y-6">
      {/* Action & Document Meta Bar */}
      <div className="no-print rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileText className="h-4 w-4 text-indigo-600" />
              교육과정위원회 심의 소견 & 학부모 수강 확정 안내문
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              채택 시나리오(<strong>{activeScenario.title}</strong>) 수치가 반영된 보고서 초안을
              편집하고 <code>.hwpx</code> 한글 공문서로 바로 내려받습니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onRegenerateOffline}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              수치 기반 기본 초안 갱신
            </button>
            <button
              type="button"
              onClick={() => void onGenerateWithGemini()}
              disabled={isGenerating}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {isGenerating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {hasApiKey ? 'Gemini 심의 소견·안내문 생성' : '오프라인 초안 자동 작성'}
            </button>
            <button
              type="button"
              onClick={() => void onExportHwpx()}
              disabled={isExportingHwpx}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              {isExportingHwpx ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileDown className="h-3.5 w-3.5" />
              )}
              심의 보고서 .hwpx 저장
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              A4 인쇄
            </button>
          </div>
        </div>

        {/* School Metadata & HWPX Official Template Mode Selector */}
        <div className="grid gap-3 sm:grid-cols-4 border-t border-slate-100 pt-3">
          <label className="text-xs">
            <span className="block font-medium text-slate-600 mb-1">학교명</span>
            <input
              type="text"
              value={config.schoolName}
              onChange={(e) => onUpdateConfig({ schoolName: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </label>
          <label className="text-xs">
            <span className="block font-medium text-slate-600 mb-1">학년도</span>
            <input
              type="text"
              value={config.academicYear}
              onChange={(e) => onUpdateConfig({ academicYear: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </label>
          <label className="text-xs">
            <span className="block font-medium text-slate-600 mb-1">대상 학년/구분</span>
            <input
              type="text"
              value={config.gradeLabel}
              onChange={(e) => onUpdateConfig({ gradeLabel: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </label>
          <label className="text-xs">
            <span className="block font-medium text-slate-600 mb-1">.hwpx 공문서 양식</span>
            <select
              aria-label="HWPX 공문서 양식 선택"
              value={config.hwpxTemplateMode ?? 'committee'}
              onChange={(e) => onUpdateHwpxTemplateMode(e.target.value as HwpxTemplateMode)}
              className="w-full rounded-lg border border-indigo-200 bg-indigo-50/50 px-2.5 py-1.5 text-xs font-semibold text-indigo-900 focus:border-indigo-500 focus:outline-none"
            >
              <option value="committee">심의 보고서 + 가정통신문</option>
              <option value="draft">행안부 표준 기안문 (K-에듀파인)</option>
            </select>
          </label>
        </div>
      </div>

      {/* Inline Editable Report & Parent Notice */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Part 1: Education Curriculum Committee Opinion */}
        <section className="print-sheet rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-5">
          <div className="border-b border-slate-200 pb-3">
            <span className="text-[11px] font-semibold text-indigo-600 uppercase">
              Part 1 · 교육과정위원회 심의 보고서
            </span>
            <h3 className="mt-1 text-lg font-bold text-slate-900">
              {config.academicYear} {config.schoolName} 선택과목 개설 심의안
            </h3>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              대상 {analysis.totalStudents}명 · {config.blockCount}개 이동수업 블록(
              {getBlockLabel(0)}~{getBlockLabel(config.blockCount - 1)}) · 총{' '}
              {analysis.totalSections}분반 (주 {analysis.totalRequiredHours}시간) · 충돌{' '}
              {activeScenario.verification.conflictStudents}명
            </p>
          </div>

          <div className="space-y-4">
            <label className="block">
              <span className="block text-xs font-bold text-slate-800 mb-1.5">
                가. 종합 심의 소견 (과목 개설 및 이동수업 블록 적정성)
              </span>
              <textarea
                rows={5}
                value={report.committeeOpinion}
                onChange={(e) => onUpdateReportField('committeeOpinion', e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-bold text-slate-800 mb-1.5">
                나. 소인수 과목({config.smallClassThreshold}명 미만) 공동교육과정·온라인학교 대책
              </span>
              <textarea
                rows={4}
                value={report.smallClassMeasures}
                onChange={(e) => onUpdateReportField('smallClassMeasures', e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-bold text-slate-800 mb-1.5">
                다. 교과별 교원 시수 과부족 및 시간강사·기간제 수급 권고
              </span>
              <textarea
                rows={4}
                value={report.teacherSupplyRecommendations}
                onChange={(e) =>
                  onUpdateReportField('teacherSupplyRecommendations', e.target.value)
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
          </div>
        </section>

        {/* Part 2: Parent & Student Confirmation Notice (가정통신문) */}
        <section className="print-sheet print-page-break rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-5">
          <div className="border-b border-slate-200 pb-3">
            <span className="text-[11px] font-semibold text-emerald-700 uppercase">
              Part 2 · 페이지 나누기 후 수록 (가정통신문 형식)
            </span>
            <h3 className="mt-1 text-lg font-bold text-slate-900">
              학생·학부모 수강신청 확정 안내문
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              .hwpx 파일 저장 시 자동 페이지 나누기 후 별도 페이지의 가정통신문으로 포함됩니다.
            </p>
          </div>

          <div className="space-y-4">
            <label className="block">
              <span className="block text-xs font-bold text-slate-800 mb-1.5">
                가정통신문 제목
              </span>
              <input
                type="text"
                value={report.parentNoticeTitle}
                onChange={(e) => onUpdateReportField('parentNoticeTitle', e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-bold text-slate-800 mb-1.5">
                안내문 본문
              </span>
              <textarea
                rows={8}
                value={report.parentNoticeBody}
                onChange={(e) => onUpdateReportField('parentNoticeBody', e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-bold text-slate-800 mb-1.5">
                향후 일정 및 유의사항
              </span>
              <textarea
                rows={4}
                value={report.parentNoticeSchedule}
                onChange={(e) => onUpdateReportField('parentNoticeSchedule', e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
          </div>
        </section>
      </div>
    </div>
  );
};
