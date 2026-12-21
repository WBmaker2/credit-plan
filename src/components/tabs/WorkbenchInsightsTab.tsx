import React, { useState } from 'react';
import {
  AlertTriangle,
  Armchair,
  Award,
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileDown,
  FileSpreadsheet,
  GraduationCap,
  IdCard,
  Layers3,
  Loader2,
} from 'lucide-react';
import type {
  FreeBlockDistributionReport,
  GraduationAuditReport,
  GraduationCreditBaseline,
  HwpxTemplateMode,
  LocalStudentMap,
  MultiGradePoolReport,
  OtherGradeWorkload,
  SimulationConfig,
  TeacherProfile,
} from '../../types/creditPlan';
import { getBlockLabel } from '../../types/creditPlan';
import {
  CURRICULUM_2022_REQUIRED_GROUP_CREDITS,
  DEFAULT_GRADUATION_BASELINE,
} from '../../services/analyzer/graduationCreditValidator';

interface WorkbenchInsightsTabProps {
  config: SimulationConfig;
  teachers: TeacherProfile[];
  localStudentMap: LocalStudentMap;
  multiGradePool: MultiGradePoolReport;
  graduationAudit: GraduationAuditReport;
  freeBlockReport: FreeBlockDistributionReport;
  isExportingHwpx: boolean;
  isExportingExcel: boolean;
  onUpdateOtherGradeWorkload: (
    department: string,
    patch: Partial<Omit<OtherGradeWorkload, 'department'>>
  ) => void;
  onUpdateTeacherOtherHours: (teacherId: string, otherGradeHours: number) => void;
  onUpdateGraduationBaseline: (patch: Partial<GraduationCreditBaseline>) => void;
  onUpdateHomebaseCapacity: (capacity: number) => void;
  onToggleOptimizeHomebaseOverflow: () => void;
  onExportComciganCsv: () => void;
  onExportNeisUploadCsv: (includeRealIdentity: boolean) => void;
  onExportTeacherTimetableCsv: () => void;
  onExportIntegratedExcel: (includeRealIdentity: boolean) => Promise<void>;
  onOpenStudentCardsModal: () => void;
  onExportHwpxReport: (overrideMode?: HwpxTemplateMode) => Promise<void>;
}

export const WorkbenchInsightsTab: React.FC<WorkbenchInsightsTabProps> = ({
  config,
  teachers,
  localStudentMap,
  multiGradePool,
  graduationAudit,
  freeBlockReport,
  isExportingHwpx,
  isExportingExcel,
  onUpdateOtherGradeWorkload,
  onUpdateTeacherOtherHours,
  onUpdateGraduationBaseline,
  onUpdateHomebaseCapacity,
  onToggleOptimizeHomebaseOverflow,
  onExportComciganCsv,
  onExportNeisUploadCsv,
  onExportTeacherTimetableCsv,
  onExportIntegratedExcel,
  onOpenStudentCardsModal,
  onExportHwpxReport,
}) => {
  const [showLocalNames, setShowLocalNames] = useState(false);
  const [showOnlyAtRisk, setShowOnlyAtRisk] = useState(true);

  const baseline = config.graduationBaseline ?? DEFAULT_GRADUATION_BASELINE;
  const visibleAudits = showOnlyAtRisk
    ? graduationAudit.studentAudits.filter((a) => a.hasRisk)
    : graduationAudit.studentAudits;

  return (
    <div className="space-y-6">
      {/* Top Row: External Interop & Official HWPX Quick Export Strip */}
      <section className="rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/70 via-white to-slate-50 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-indigo-600" />
              시간표 도구 연계(컴시간알리미 · 나이스) &amp; 행안부 공문서 기안문 출력
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              확정된 이동수업 블록군을 컴시간알리미·나이스 입력 포맷으로 내보내고, K-에듀파인
              전자결재용 행정안전부 표준 기안문(<code>.hwpx</code>)을 즉시 생성합니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void onExportIntegratedExcel(true)}
              disabled={isExportingExcel}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
            >
              {isExportingExcel ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5" />
              )}
              통합 엑셀 .xlsx (6시트)
            </button>
            <button
              type="button"
              onClick={onOpenStudentCardsModal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 cursor-pointer"
            >
              <IdCard className="h-3.5 w-3.5" />
              학생 배정표 카드(.hwpx/인쇄)
            </button>
            <button
              type="button"
              onClick={onExportComciganCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              컴시간알리미 블록군 CSV
            </button>
            <button
              type="button"
              onClick={() => onExportNeisUploadCsv(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              나이스(NEIS) 반편성 CSV
            </button>
            <button
              type="button"
              onClick={onExportTeacherTimetableCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              교사별 시간표 CSV
            </button>
            <button
              type="button"
              onClick={() => void onExportHwpxReport('draft')}
              disabled={isExportingHwpx}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              <FileDown className="h-3.5 w-3.5" />
              행안부 표준 기안문 .hwpx
            </button>
          </div>
        </div>
      </section>

      {/* Section 1: 다학년(1·2·3학년) 통합 교원 시수 풀 */}
      <section className="rounded-2xl border border-slate-200/80 bg-white shadow-xs p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Layers3 className="h-4 w-4 text-indigo-600" />
              1. 다학년(1·2·3학년) 통합 교원 시수 풀 시뮬레이션
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              1학년 공통과목 + 현재 학년 선택과목(채택 시나리오) + 타 학년 선택과목 시수를 교과별로
              합산하여 학교 전체 교원 수급과 강사 소요를 계산합니다.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs tabular-nums">
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
              전 학년 합산 {multiGradePool.totalCombinedRequiredHours}h / 가용{' '}
              {multiGradePool.totalCombinedAvailableHours}h
            </span>
            <span
              className={`rounded-lg px-2.5 py-1 font-bold ${
                multiGradePool.totalCombinedShortageHours > 0
                  ? 'bg-rose-100 text-rose-700'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {multiGradePool.totalCombinedShortageHours > 0
                ? `총 -${multiGradePool.totalCombinedShortageHours}h 부족`
                : '전 교과 충당'}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-3 py-2.5 font-semibold">교과</th>
                <th className="px-3 py-2.5 font-semibold text-center">학교 전체 교사</th>
                <th className="px-3 py-2.5 font-semibold text-center">1학년 공통(h)</th>
                <th className="px-3 py-2.5 font-semibold text-right">현재 학년 선택</th>
                <th className="px-3 py-2.5 font-semibold text-center">타 학년 선택(h)</th>
                <th className="px-3 py-2.5 font-semibold text-right">합산 필요 / 가용</th>
                <th className="px-3 py-2.5 font-semibold text-right">전 학년 과부족</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {multiGradePool.departments.map((d) => {
                const isShort = d.combinedShortageHours > 0;
                return (
                  <tr key={d.department} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2 font-bold text-slate-900">{d.department}</td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="number"
                        min={1}
                        max={30}
                        aria-label={`${d.department} 전체 교사 수`}
                        value={d.schoolTotalTeachers}
                        onChange={(e) =>
                          onUpdateOtherGradeWorkload(d.department, {
                            schoolTotalTeachers: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="w-14 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-center font-semibold"
                      />
                      <span className="ml-1 text-slate-500">명</span>
                    </td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="number"
                        min={0}
                        max={120}
                        aria-label={`${d.department} 1학년 공통 시수`}
                        value={d.grade1CommonHours}
                        onChange={(e) =>
                          onUpdateOtherGradeWorkload(d.department, {
                            grade1CommonHours: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-16 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-center font-semibold"
                      />
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-indigo-700">
                      {d.currentGradeElectiveHours}h
                    </td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="number"
                        min={0}
                        max={120}
                        aria-label={`${d.department} 타 학년 선택 시수`}
                        value={d.otherElectiveHours}
                        onChange={(e) =>
                          onUpdateOtherGradeWorkload(d.department, {
                            otherElectiveHours: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-16 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-center font-semibold"
                      />
                    </td>
                    <td className="px-3 py-2 text-right text-slate-700">
                      <strong>{d.combinedRequiredHours}h</strong> / {d.totalAvailableHours}h
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-bold ${
                          isShort
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {d.combinedBalanceHours >= 0
                          ? `+${d.combinedBalanceHours}h`
                          : `${d.combinedBalanceHours}h (강사 ${d.recommendedTotalInstructors}명)`}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* 개별 교사 타 학년 시수 입력 & 과부하 경보 */}
        {teachers.length > 0 && (
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-indigo-600" />
                개별 교사 타 학년 기배정 시수 점검 (과부하 교사{' '}
                {multiGradePool.overloadedTeachers.length}명)
              </span>
              <span className="text-[11px] text-slate-500">
                교사별 타 학년 시수 입력 시 최대 시수 초과 여부를 즉시 경보합니다.
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              {teachers.slice(0, 15).map((t) => {
                const alert = multiGradePool.overloadedTeachers.find((o) => o.teacherId === t.id);
                return (
                  <div
                    key={t.id}
                    className={`flex items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                      alert
                        ? 'border-rose-300 bg-rose-50 text-rose-900'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-bold truncate block">{t.name}</span>
                      <span className="text-[10px] text-slate-500">
                        {t.department} · 한도 {t.maxHours}h
                      </span>
                    </div>
                    <label className="inline-flex items-center gap-1 shrink-0">
                      <span className="text-[10px] text-slate-400">타학년</span>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        aria-label={`${t.name} 타학년 시수`}
                        value={t.otherGradeHours ?? 0}
                        onChange={(e) =>
                          onUpdateTeacherOtherHours(t.id, Math.max(0, Number(e.target.value) || 0))
                        }
                        className="w-11 rounded border border-slate-200 bg-white px-1 py-0.5 text-center font-semibold tabular-nums"
                      />
                    </label>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Bottom Split: Free-Block Homebase Simulator + 2022 192-Credit Graduation Validator */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Section 2: 학생 공강 분포 & 홈베이스 수용 시뮬레이터 */}
        <section className="xl:col-span-5 rounded-2xl border border-slate-200/80 bg-white shadow-xs p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Armchair className="h-4 w-4 text-indigo-600" />
                2. 학생 공강 분포 &amp; 홈베이스 수용
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                블록별 미수강(공강) 학생이 자습실·홈베이스 수용 좌석을 넘는지 점검합니다.
              </p>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                freeBlockReport.overflowBlocks.length > 0
                  ? 'bg-rose-100 text-rose-700'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {freeBlockReport.overflowBlocks.length > 0
                ? `초과 ${freeBlockReport.overflowBlocks.length}블록`
                : '수용 적정'}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs">
            <label className="flex items-center gap-2 font-semibold text-slate-700">
              <span>홈베이스·자습실 수용 좌석</span>
              <input
                type="range"
                min={30}
                max={200}
                step={5}
                value={freeBlockReport.homebaseCapacity}
                onChange={(e) => onUpdateHomebaseCapacity(Number(e.target.value))}
                className="w-28 accent-indigo-600 cursor-pointer"
              />
              <span className="font-bold tabular-nums text-indigo-700">
                {freeBlockReport.homebaseCapacity}석
              </span>
            </label>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-indigo-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(config.optimizeHomebaseOverflow)}
                  onChange={onToggleOptimizeHomebaseOverflow}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                솔버에 홈베이스 초과 회피 반영
              </label>
              <span className="text-[11px] text-slate-500 tabular-nums">
                공강 편차 σ={freeBlockReport.freeStdDev}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            {freeBlockReport.slots.map((slot) => {
              const isOver = slot.overflowCount > 0;
              const barPct = Math.min(100, slot.utilizationPct);
              return (
                <div
                  key={slot.blockIndex}
                  className={`rounded-xl border p-3 text-xs ${
                    isOver
                      ? 'border-rose-200 bg-rose-50/50'
                      : 'border-slate-100 bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-center justify-between tabular-nums">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-slate-900 text-[11px] font-bold text-white">
                        {getBlockLabel(slot.blockIndex)}
                      </span>
                      <span className="font-bold text-slate-900">
                        {getBlockLabel(slot.blockIndex)}블록 공강 {slot.freeStudentCount}명
                      </span>
                      <span className="text-[11px] text-slate-500">
                        (수업 {slot.assignedStudentCount}명)
                      </span>
                    </div>
                    <span
                      className={`font-bold ${
                        isOver ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {slot.utilizationPct}%{isOver ? ` (+${slot.overflowCount}명 초과)` : ''}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isOver ? 'bg-rose-500' : 'bg-indigo-600'
                      }`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 3: 2022 개정 192학점 및 교과군 필수이수학점 검증기 */}
        <section className="xl:col-span-7 rounded-2xl border border-slate-200/80 bg-white shadow-xs p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <GraduationCap className="h-4 w-4 text-indigo-600" />
                3. 2022 개정 192학점 · 교과군 필수이수 · 과목 위계 검증기
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                전 학생의 선택 학점 적정성, 교과군 필수 학점(국·수·영·사·과·생활교양), 선수 권장
                과목 위계를 사전 점검합니다.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowOnlyAtRisk((v) => !v)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  showOnlyAtRisk
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                지도 필요만 ({graduationAudit.atRiskStudents}명)
              </button>
              <button
                type="button"
                onClick={() => setShowLocalNames((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                {showLocalNames ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" /> 익명
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" /> 실명
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Summary KPI + Baseline Controls */}
          <div className="grid gap-3 sm:grid-cols-4 text-xs tabular-nums">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
              <span className="text-emerald-700 font-semibold flex items-center gap-1">
                <Award className="h-3.5 w-3.5" /> 기준 충족
              </span>
              <p className="mt-1 text-lg font-extrabold text-emerald-900">
                {graduationAudit.compliantStudents}명 ({graduationAudit.complianceRate}%)
              </p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
              <span className="text-amber-800 font-semibold flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5" /> 사전 지도 대상
              </span>
              <p className="mt-1 text-lg font-extrabold text-amber-900">
                {graduationAudit.atRiskStudents}명
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <span className="text-slate-600 font-semibold">위계(선수) 유의</span>
              <p className="mt-1 text-lg font-extrabold text-slate-900">
                {graduationAudit.prerequisiteWarningCount}명
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <span className="text-slate-600 font-semibold">학점 미달/초과</span>
              <p className="mt-1 text-lg font-extrabold text-slate-900">
                {graduationAudit.underCreditCount} / {graduationAudit.overCreditCount}명
              </p>
            </div>
          </div>

          {/* Editable School Baseline (기이수 학점 기준) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-bold text-slate-700">학교 기이수 기준(조정 가능):</span>
              <label className="inline-flex items-center gap-1">
                <span className="text-slate-500">선택 최소</span>
                <input
                  type="number"
                  min={3}
                  max={18}
                  value={baseline.targetMinElectiveCredits}
                  onChange={(e) =>
                    onUpdateGraduationBaseline({
                      targetMinElectiveCredits: Math.max(1, Number(e.target.value) || 9),
                    })
                  }
                  className="w-12 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-center font-semibold"
                />
                <span>학점</span>
              </label>
              <label className="inline-flex items-center gap-1">
                <span className="text-slate-500">최대</span>
                <input
                  type="number"
                  min={6}
                  max={24}
                  value={baseline.targetMaxElectiveCredits}
                  onChange={(e) =>
                    onUpdateGraduationBaseline({
                      targetMaxElectiveCredits: Math.max(1, Number(e.target.value) || 12),
                    })
                  }
                  className="w-12 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-center font-semibold"
                />
                <span>학점</span>
              </label>
              <label className="inline-flex items-center gap-1">
                <span className="text-slate-500">생활교양 기이수</span>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={baseline.completedByGroup['생활교양'] ?? 13}
                  onChange={(e) =>
                    onUpdateGraduationBaseline({
                      completedByGroup: {
                        ...baseline.completedByGroup,
                        생활교양: Math.max(0, Number(e.target.value) || 0),
                      },
                    })
                  }
                  className="w-12 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-center font-semibold"
                />
                <span>/{CURRICULUM_2022_REQUIRED_GROUP_CREDITS['생활교양']}학점</span>
              </label>
            </div>
          </div>

          {/* Student Audit List */}
          {visibleAudits.length === 0 ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>전 학생이 2022 개정 192학점 및 교과군 필수 이수 기준을 충족합니다.</span>
            </div>
          ) : (
            <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 sticky top-0">
                  <tr>
                    <th className="px-3 py-2 font-semibold">학생</th>
                    <th className="px-3 py-2 font-semibold text-center">신청/예상총학점</th>
                    <th className="px-3 py-2 font-semibold">점검 내용 (교과군 부족 · 위계 유의)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleAudits.slice(0, 60).map((au) => {
                    const id = localStudentMap.get(au.anonId);
                    const notes: string[] = [];
                    if (au.creditRangeStatus === 'under') {
                      notes.push(`선택학점 미달(${au.chosenCredits}학점)`);
                    } else if (au.creditRangeStatus === 'over') {
                      notes.push(`선택학점 초과(${au.chosenCredits}학점)`);
                    }
                    for (const sf of au.shortfallGroups) {
                      notes.push(`${sf.group} 필수학점 -${sf.gap}학점 부족`);
                    }
                    notes.push(...au.prerequisiteWarnings);

                    return (
                      <tr key={au.anonId} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-mono font-semibold text-slate-800 whitespace-nowrap">
                          {showLocalNames && id ? `${id.studentId} ${id.name}` : au.anonId}
                        </td>
                        <td className="px-3 py-2 text-center tabular-nums">
                          <span className="font-semibold text-slate-800">{au.chosenCredits}h</span>
                          <span className="text-slate-400"> / </span>
                          <span
                            className={
                              au.projectedTotalCredits < 192
                                ? 'font-bold text-rose-600'
                                : 'text-emerald-700 font-semibold'
                            }
                          >
                            {au.projectedTotalCredits}h
                          </span>
                        </td>
                        <td className="px-3 py-2 text-amber-800">
                          {notes.length > 0 ? notes.join(' · ') : '정상'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
