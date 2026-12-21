import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  Minus,
  Plus,
  RotateCcw,
  Users,
} from 'lucide-react';
import type {
  DemandAnalysisResult,
  DemandSnapshot,
  SimulationConfig,
  TeacherCapacity,
} from '../../types/creditPlan';

interface SectionAndTeacherTabProps {
  analysis: DemandAnalysisResult;
  config: SimulationConfig;
  snapshots: DemandSnapshot[];
  compareSnapshotId: string;
  compareAnalysis: DemandAnalysisResult | null;
  onSelectCompareSnapshot: (id: string) => void;
  onAdjustSections: (subjectId: string, delta: number) => void;
  onResetOverride: (subjectId: string) => void;
  onToggleJoint: (subjectId: string) => void;
  onUpdateCredits: (subjectId: string, credits: number) => void;
  onUpdateTeacherCapacity: (department: string, patch: Partial<TeacherCapacity>) => void;
}

export const SectionAndTeacherTab: React.FC<SectionAndTeacherTabProps> = ({
  analysis,
  config,
  snapshots,
  compareSnapshotId,
  compareAnalysis,
  onSelectCompareSnapshot,
  onAdjustSections,
  onResetOverride,
  onToggleJoint,
  onUpdateCredits,
  onUpdateTeacherCapacity,
}) => {
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [onlySmallClass, setOnlySmallClass] = useState(false);

  const departments = useMemo(() => {
    const set = new Set(analysis.subjectSummaries.map((s) => s.subject.department));
    return ['ALL', ...Array.from(set)];
  }, [analysis.subjectSummaries]);

  const compareCountBySubjectId = useMemo(() => {
    const map = new Map<string, number>();
    if (compareAnalysis) {
      for (const s of compareAnalysis.subjectSummaries) {
        map.set(s.subject.id, s.applicantCount);
      }
    }
    return map;
  }, [compareAnalysis]);

  const filteredSummaries = useMemo(() => {
    return analysis.subjectSummaries.filter((s) => {
      if (deptFilter !== 'ALL' && s.subject.department !== deptFilter) return false;
      if (onlySmallClass && !s.isSmallClass) return false;
      return true;
    });
  }, [analysis.subjectSummaries, deptFilter, onlySmallClass]);

  const maxChartHours = useMemo(() => {
    return Math.max(
      16,
      ...analysis.departmentWorkloads.map((d) => Math.max(d.requiredHours, d.availableHours))
    );
  }, [analysis.departmentWorkloads]);

  return (
    <div className="space-y-6">
      {/* Top Split: Subject Table + Department Workload Chart */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Subject Sections Table */}
        <section className="xl:col-span-8 rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                과목별 수요·분반 수 및 소인수 전환 관리
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                상한 {config.maxClassSize}명 기준 권장 분반 자동 산출 · 소인수 기준{' '}
                {config.smallClassThreshold}명 미만
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {snapshots.length > 0 && (
                <select
                  aria-label="비교 스냅샷 선택"
                  value={compareSnapshotId}
                  onChange={(e) => onSelectCompareSnapshot(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">스냅샷 비교 안 함</option>
                  {snapshots.map((snap) => (
                    <option key={snap.id} value={snap.id}>
                      비교: {snap.label} ({snap.studentCount}명)
                    </option>
                  ))}
                </select>
              )}

              <select
                aria-label="교과군 필터"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d === 'ALL' ? '전체 교과' : d}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setOnlySmallClass((v) => !v)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                  onlySmallClass
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                소인수만 ({analysis.smallClassSubjects.length})
              </button>
            </div>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-label="과목별 분반 및 소인수 테이블"
            className="table-scroll-region max-h-[560px]"
          >
            <table className="w-full border-separate border-spacing-0 text-left text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500">
                  <th scope="col" className="border-b border-slate-200 px-4 py-2.5 font-semibold">
                    교과
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-3 py-2.5 font-semibold">
                    과목명
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-2.5 py-2.5 font-semibold text-center">
                    학점
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-3 py-2.5 font-semibold text-right">
                    신청 인원
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-3 py-2.5 font-semibold text-center">
                    개설 분반 수
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-3 py-2.5 font-semibold text-right">
                    분반 평균
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-3 py-2.5 font-semibold text-right">
                    필요 시수
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-4 py-2.5 font-semibold text-center">
                    소인수 / 공동교육과정
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSummaries.map((item) => {
                  const prevCount = compareCountBySubjectId.get(item.subject.id);
                  const delta =
                    prevCount !== undefined ? item.applicantCount - prevCount : null;
                  const isOverridden =
                    item.subject.overrideSections !== null &&
                    item.subject.overrideSections !== undefined &&
                    !item.isJointCurriculum;
                  const isCrowded =
                    item.effectiveSections > 0 && item.avgClassSize > config.maxClassSize;

                  return (
                    <tr
                      key={item.subject.id}
                      className={`transition-colors hover:bg-slate-50/90 ${
                        item.isJointCurriculum ? 'bg-slate-50/50 text-slate-400' : ''
                      }`}
                    >
                      <td className="px-4 py-2.5">
                        <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                          {item.subject.department}
                        </span>
                      </td>
                      <th scope="row" className="px-3 py-2.5 font-semibold text-slate-900">
                        <div className="flex items-center gap-1.5">
                          <span className={item.isJointCurriculum ? 'line-through text-slate-400' : ''}>
                            {item.subject.name}
                          </span>
                          <span className="text-[10px] font-normal text-slate-400">
                            {item.subject.category}
                          </span>
                        </div>
                      </th>
                      <td className="px-2.5 py-2.5 text-center">
                        <select
                          aria-label={`${item.subject.name} 학점`}
                          value={item.subject.credits}
                          onChange={(e) =>
                            onUpdateCredits(item.subject.id, Number(e.target.value))
                          }
                          className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-xs tabular-nums text-slate-700"
                        >
                          {[2, 3, 4, 5].map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                        <div className="inline-flex items-center justify-end gap-1">
                          <span>{item.applicantCount}명</span>
                          {delta !== null && delta !== 0 && (
                            <span
                              className={`inline-flex items-center text-[10px] font-semibold ${
                                delta > 0 ? 'text-indigo-600' : 'text-rose-600'
                              }`}
                            >
                              {delta > 0 ? (
                                <ArrowUpRight className="h-3 w-3" />
                              ) : (
                                <ArrowDownRight className="h-3 w-3" />
                              )}
                              {Math.abs(delta)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onAdjustSections(item.subject.id, -1)}
                            disabled={item.effectiveSections <= 0}
                            aria-label={`${item.subject.name} 분반 1 감소`}
                            className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span
                            className={`w-9 text-center font-bold tabular-nums ${
                              isOverridden ? 'text-indigo-700' : 'text-slate-900'
                            }`}
                          >
                            {item.effectiveSections}반
                          </span>
                          <button
                            type="button"
                            onClick={() => onAdjustSections(item.subject.id, 1)}
                            aria-label={`${item.subject.name} 분반 1 증가`}
                            className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          {isOverridden && (
                            <button
                              type="button"
                              onClick={() => onResetOverride(item.subject.id)}
                              title={`권장 ${item.recommendedSections}분반으로 초기화`}
                              aria-label={`${item.subject.name} 분반 초기화`}
                              className="ml-0.5 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {item.effectiveSections > 0 ? (
                          <span
                            className={
                              isCrowded ? 'font-bold text-rose-600' : 'text-slate-700'
                            }
                          >
                            {item.avgClassSize}명
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-medium tabular-nums text-slate-700">
                        {item.requiredHours}시간
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          {item.isSmallClass && !item.isJointCurriculum && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              소인수 후보
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => onToggleJoint(item.subject.id)}
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                              item.isJointCurriculum
                                ? 'border-indigo-300 bg-indigo-600 text-white hover:bg-indigo-700'
                                : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700'
                            }`}
                          >
                            {item.isJointCurriculum ? '공동교육과정 전환됨' : '공동교육 전환'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right Column: Department Teacher Workload SVG Chart & Inline Editor */}
        <section className="xl:col-span-4 rounded-2xl border border-slate-200/80 bg-white shadow-xs p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Users className="h-4 w-4 text-indigo-600" />
                교과별 교원 시수 과부족
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                개설 필요 시수(파랑/빨강) vs 가용 시수(회색 점선)
              </p>
            </div>
            {analysis.totalShortageHours > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">
                <AlertTriangle className="h-3.5 w-3.5" />
                총 -{analysis.totalShortageHours}시간 부족
              </span>
            ) : (
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                전 교과 충당 가능
              </span>
            )}
          </div>

          {/* SVG Horizontal Bar Chart */}
          <div className="space-y-3">
            {analysis.departmentWorkloads.map((dept) => {
              const reqPct = Math.min(100, (dept.requiredHours / maxChartHours) * 100);
              const availPct = Math.min(100, (dept.availableHours / maxChartHours) * 100);
              const isShort = dept.shortageHours > 0;

              return (
                <div
                  key={dept.department}
                  className="rounded-xl border border-slate-100 bg-slate-50/70 p-3"
                >
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">{dept.department}</span>
                      <span className="text-slate-500 tabular-nums">
                        {dept.totalSections}분반
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 tabular-nums">
                      <span className="font-semibold text-slate-800">
                        {dept.requiredHours}h
                      </span>
                      <span className="text-slate-400">/</span>
                      <span className="text-slate-600">{dept.availableHours}h</span>
                      <span
                        className={`ml-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          isShort
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {dept.balanceHours >= 0
                          ? `+${dept.balanceHours}h`
                          : `${dept.balanceHours}h`}
                      </span>
                    </div>
                  </div>

                  {/* SVG Bar */}
                  <div className="mt-2">
                    <svg
                      viewBox="0 0 240 16"
                      className="h-4 w-full overflow-visible"
                      role="img"
                      aria-label={`${dept.department} 교과 필요 ${dept.requiredHours}시간, 가용 ${dept.availableHours}시간`}
                    >
                      <rect
                        x="0"
                        y="3"
                        width="240"
                        height="10"
                        rx="5"
                        className="fill-slate-200/70"
                      />
                      <rect
                        x="0"
                        y="3"
                        width={(reqPct / 100) * 240}
                        height="10"
                        rx="5"
                        className={isShort ? 'fill-rose-500' : 'fill-indigo-600'}
                      />
                      {/* Available capacity marker line */}
                      <line
                        x1={(availPct / 100) * 240}
                        y1="0"
                        x2={(availPct / 100) * 240}
                        y2="16"
                        stroke="#0f172a"
                        strokeWidth="2"
                        strokeDasharray="2 2"
                      />
                    </svg>
                  </div>

                  {/* Inline Teacher Count & Standard Hours Controls */}
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1">
                        <span>교사</span>
                        <input
                          type="number"
                          min={0}
                          max={20}
                          value={dept.teacherCount}
                          onChange={(e) =>
                            onUpdateTeacherCapacity(dept.department, {
                              teacherCount: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-12 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-center font-semibold tabular-nums text-slate-800"
                        />
                        <span>명</span>
                      </label>
                      <label className="inline-flex items-center gap-1">
                        <span>기준</span>
                        <input
                          type="number"
                          min={4}
                          max={24}
                          value={dept.standardHoursPerTeacher}
                          onChange={(e) =>
                            onUpdateTeacherCapacity(dept.department, {
                              standardHoursPerTeacher: Math.max(
                                4,
                                Number(e.target.value) || 16
                              ),
                            })
                          }
                          className="w-12 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-center font-semibold tabular-nums text-slate-800"
                        />
                        <span>h</span>
                      </label>
                    </div>
                    {isShort && (
                      <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
                        <Building2 className="h-3 w-3" />
                        강사 약 {dept.recommendedInstructors}명 필요
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
