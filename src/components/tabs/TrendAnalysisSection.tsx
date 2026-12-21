import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  TrendingUp,
} from 'lucide-react';
import type {
  DemandAnalysisResult,
  DemandSnapshot,
  SimulationConfig,
} from '../../types/creditPlan';
import { analyzeDemand } from '../../services/analyzer/demandAnalyzer';

interface TrendAnalysisSectionProps {
  currentAnalysis: DemandAnalysisResult;
  currentConfig: SimulationConfig;
  snapshots: DemandSnapshot[];
  compareSnapshotId: string;
}

interface RoundSummary {
  id: string;
  label: string;
  students: number;
  totalSections: number;
  requiredHours: number;
  shortageHours: number;
  smallClassCount: number;
  isCurrent: boolean;
}

export const TrendAnalysisSection: React.FC<TrendAnalysisSectionProps> = ({
  currentAnalysis,
  currentConfig,
  snapshots,
  compareSnapshotId,
}) => {
  // 시간순 정렬된 스냅샷 + 현재 상태 시계열 구성
  const { rounds, baselineLabel, subjectDeltas, smallBoundaryAlerts } = useMemo(() => {
    const chrono = [...snapshots].reverse();
    const analyzedSnaps = chrono.map((snap) => ({
      snap,
      analysis: analyzeDemand(
        snap.subjects,
        snap.teacherCapacities,
        snap.anonymizedStudents,
        snap.config
      ),
    }));

    const roundList: RoundSummary[] = [
      ...analyzedSnaps.map(({ snap, analysis }) => ({
        id: snap.id,
        label: snap.label,
        students: analysis.totalStudents,
        totalSections: analysis.totalSections,
        requiredHours: analysis.totalRequiredHours,
        shortageHours: analysis.totalShortageHours,
        smallClassCount: analysis.smallClassSubjects.length,
        isCurrent: false,
      })),
      {
        id: 'current',
        label: '현재 작업안',
        students: currentAnalysis.totalStudents,
        totalSections: currentAnalysis.totalSections,
        requiredHours: currentAnalysis.totalRequiredHours,
        shortageHours: currentAnalysis.totalShortageHours,
        smallClassCount: currentAnalysis.smallClassSubjects.length,
        isCurrent: true,
      },
    ];

    // 기준 스냅샷: 사용자가 선택한 비교 스냅샷 또는 가장 최근 저장 스냅샷
    const baseline =
      analyzedSnaps.find((x) => x.snap.id === compareSnapshotId) ??
      analyzedSnaps[analyzedSnaps.length - 1];

    if (!baseline) {
      return {
        rounds: roundList,
        baselineLabel: '',
        subjectDeltas: [],
        smallBoundaryAlerts: [],
      };
    }

    const baseMap = new Map(
      baseline.analysis.subjectSummaries.map((s) => [s.subject.id, s])
    );

    const deltas: {
      id: string;
      name: string;
      department: string;
      prev: number;
      curr: number;
      delta: number;
    }[] = [];

    const alerts: {
      id: string;
      name: string;
      type: 'entered_small' | 'exited_small';
      prev: number;
      curr: number;
    }[] = [];

    for (const currSubj of currentAnalysis.subjectSummaries) {
      const prevSubj = baseMap.get(currSubj.subject.id);
      if (!prevSubj) continue;
      const delta = currSubj.applicantCount - prevSubj.applicantCount;
      if (delta !== 0) {
        deltas.push({
          id: currSubj.subject.id,
          name: currSubj.subject.name,
          department: currSubj.subject.department,
          prev: prevSubj.applicantCount,
          curr: currSubj.applicantCount,
          delta,
        });
      }

      if (!prevSubj.isSmallClass && currSubj.isSmallClass) {
        alerts.push({
          id: currSubj.subject.id,
          name: currSubj.subject.name,
          type: 'entered_small',
          prev: prevSubj.applicantCount,
          curr: currSubj.applicantCount,
        });
      } else if (prevSubj.isSmallClass && !currSubj.isSmallClass) {
        alerts.push({
          id: currSubj.subject.id,
          name: currSubj.subject.name,
          type: 'exited_small',
          prev: prevSubj.applicantCount,
          curr: currSubj.applicantCount,
        });
      }
    }

    deltas.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

    return {
      rounds: roundList,
      baselineLabel: baseline.snap.label,
      subjectDeltas: deltas.slice(0, 8),
      smallBoundaryAlerts: alerts,
    };
  }, [compareSnapshotId, currentAnalysis, snapshots]);

  if (snapshots.length === 0) return null;

  const maxHours = Math.max(16, ...rounds.map((r) => r.requiredHours));

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white shadow-xs p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-indigo-600" />
            차수별(1~3차) 수요조사 변동 추이 &amp; 소인수 경계 경보
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            기준 스냅샷(<strong>{baselineLabel}</strong>) 대비 현재 작업안의 과목별 인원 증감 및
            소인수({currentConfig.smallClassThreshold}명 미만) 진입·이탈 현황입니다.
          </p>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Multi-round Timeline Table + SVG Hours Trend */}
        <div className="lg:col-span-6 space-y-3">
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">차수 / 구분</th>
                  <th className="px-3 py-2 font-semibold text-right">학생</th>
                  <th className="px-3 py-2 font-semibold text-right">분반</th>
                  <th className="px-3 py-2 font-semibold text-right">필요 시수</th>
                  <th className="px-3 py-2 font-semibold text-right">부족 시수</th>
                  <th className="px-3 py-2 font-semibold text-right">소인수</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rounds.map((r) => (
                  <tr
                    key={r.id}
                    className={r.isCurrent ? 'bg-indigo-50/60 font-semibold' : 'hover:bg-slate-50'}
                  >
                    <td className="px-3 py-2 text-slate-900">{r.label}</td>
                    <td className="px-3 py-2 text-right text-slate-700">{r.students}명</td>
                    <td className="px-3 py-2 text-right text-slate-700">{r.totalSections}반</td>
                    <td className="px-3 py-2 text-right text-indigo-700 font-semibold">
                      {r.requiredHours}h
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-semibold ${
                        r.shortageHours > 0 ? 'text-rose-600' : 'text-emerald-700'
                      }`}
                    >
                      {r.shortageHours > 0 ? `-${r.shortageHours}h` : '0h'}
                    </td>
                    <td className="px-3 py-2 text-right text-amber-700">{r.smallClassCount}과목</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mini SVG Bar Comparison of Required Hours */}
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
            <p className="text-[11px] font-semibold text-slate-600 mb-2">차수별 총 필요 시수 추이</p>
            <div className="space-y-1.5">
              {rounds.map((r) => {
                const pct = Math.min(100, Math.round((r.requiredHours / maxHours) * 100));
                return (
                  <div key={`bar-${r.id}`} className="flex items-center gap-2 text-[11px]">
                    <span className="w-24 truncate font-medium text-slate-700">{r.label}</span>
                    <div className="flex-1 h-2.5 rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          r.isCurrent ? 'bg-indigo-600' : 'bg-slate-500'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-12 text-right font-bold tabular-nums text-slate-800">
                      {r.requiredHours}h
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Top Subject Fluctuations & Small-Class Boundary Alerts */}
        <div className="lg:col-span-6 space-y-3">
          {smallBoundaryAlerts.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-1.5">
              <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                소인수 경계({currentConfig.smallClassThreshold}명 미만) 변동 과목
              </p>
              <ul className="space-y-1 text-xs">
                {smallBoundaryAlerts.map((al) => (
                  <li key={al.id} className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{al.name}</span>
                    <span
                      className={
                        al.type === 'entered_small'
                          ? 'font-semibold text-rose-700'
                          : 'font-semibold text-emerald-700'
                      }
                    >
                      {al.prev}명 → {al.curr}명 (
                      {al.type === 'entered_small' ? '소인수 신규 진입 ⚠' : '정규 개설 복귀 ✓'})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 p-3">
            <p className="text-xs font-bold text-slate-800 mb-2">
              과목별 신청 인원 변동 Top ({baselineLabel} → 현재)
            </p>
            {subjectDeltas.length === 0 ? (
              <p className="text-xs text-slate-400">
                기준 스냅샷과 동일한 과목 신청 분포입니다.
              </p>
            ) : (
              <div className="grid gap-1.5 sm:grid-cols-2">
                {subjectDeltas.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs tabular-nums"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900 truncate block">{d.name}</span>
                      <span className="text-[10px] text-slate-400">
                        {d.prev}명 → {d.curr}명
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-bold ${
                        d.delta > 0
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {d.delta > 0 ? (
                        <ArrowUpRight className="h-3 w-3" />
                      ) : (
                        <ArrowDownRight className="h-3 w-3" />
                      )}
                      {Math.abs(d.delta)}명
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
