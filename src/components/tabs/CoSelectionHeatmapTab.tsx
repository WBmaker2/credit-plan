import React, { useMemo, useState } from 'react';
import { AlertCircle, Flame, Grid3X3, Info } from 'lucide-react';
import type { DemandAnalysisResult } from '../../types/creditPlan';

interface CoSelectionHeatmapTabProps {
  analysis: DemandAnalysisResult;
}

export const CoSelectionHeatmapTab: React.FC<CoSelectionHeatmapTabProps> = ({ analysis }) => {
  const { coSelectionMatrix, subjectSummaries } = analysis;
  const [onlyActiveSubjects, setOnlyActiveSubjects] = useState(true);
  const [highlightSingleRisk, setHighlightSingleRisk] = useState(true);
  const [selectedCell, setSelectedCell] = useState<{ i: number; j: number } | null>(null);

  const summaryMap = useMemo(
    () => new Map(subjectSummaries.map((s) => [s.subject.id, s])),
    [subjectSummaries]
  );

  const visibleIndices = useMemo(() => {
    const idxs: number[] = [];
    coSelectionMatrix.subjectIds.forEach((id, idx) => {
      const sum = summaryMap.get(id);
      if (onlyActiveSubjects && sum && (sum.isJointCurriculum || sum.effectiveSections === 0)) {
        return;
      }
      idxs.push(idx);
    });
    return idxs;
  }, [coSelectionMatrix.subjectIds, onlyActiveSubjects, summaryMap]);

  const maxOffDiag = Math.max(1, coSelectionMatrix.maxOffDiagonal);

  const getCellStyle = (val: number, isDiag: boolean, isSingleRisk: boolean) => {
    if (isDiag) {
      return {
        bg: 'bg-slate-800 text-white font-bold',
        ring: '',
      };
    }
    if (val === 0) {
      return {
        bg: 'bg-slate-50 text-slate-300',
        ring: '',
      };
    }
    const ratio = val / maxOffDiag;
    let bg = 'bg-indigo-50 text-indigo-800';
    if (ratio >= 0.72) {
      bg = 'bg-rose-600 text-white font-bold';
    } else if (ratio >= 0.48) {
      bg = 'bg-rose-400 text-white font-semibold';
    } else if (ratio >= 0.28) {
      bg = 'bg-amber-200 text-amber-950 font-semibold';
    } else if (ratio >= 0.14) {
      bg = 'bg-indigo-200 text-indigo-950 font-medium';
    }

    const ring =
      highlightSingleRisk && isSingleRisk
        ? 'ring-2 ring-inset ring-rose-700'
        : '';
    return { bg, ring };
  };

  const selectedDetail = useMemo(() => {
    if (!selectedCell) return null;
    const { i, j } = selectedCell;
    const idA = coSelectionMatrix.subjectIds[i];
    const idB = coSelectionMatrix.subjectIds[j];
    const sumA = summaryMap.get(idA);
    const sumB = summaryMap.get(idB);
    const count = coSelectionMatrix.matrix[i]?.[j] ?? 0;
    return {
      isDiag: i === j,
      nameA: coSelectionMatrix.subjectNames[i],
      nameB: coSelectionMatrix.subjectNames[j],
      secA: sumA?.effectiveSections ?? 0,
      secB: sumB?.effectiveSections ?? 0,
      count,
    };
  }, [coSelectionMatrix, selectedCell, summaryMap]);

  return (
    <div className="grid gap-6 xl:grid-cols-12">
      {/* Main Heatmap Matrix */}
      <section className="xl:col-span-8 rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Grid3X3 className="h-4 w-4 text-indigo-600" />
              과목 × 과목 공선택 충돌 히트맵 (Cᵢⱼ)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              두 과목을 동시에 선택한 학생 수입니다. 단일 분반(1반) 과목끼리 공선택이 높으면 같은
              블록 배치 시 즉시 충돌이 발생합니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyActiveSubjects}
                onChange={(e) => setOnlyActiveSubjects(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              교내 개설 과목만
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={highlightSingleRisk}
                onChange={(e) => setHighlightSingleRisk(e.target.checked)}
                className="rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              />
              단일분반 위험쌍 테두리
            </label>
          </div>
        </div>

        {/* Legend & Selected Detail */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-500 font-medium">밀도 범례:</span>
            <span className="inline-flex items-center gap-1">
              <span className="h-3 w-3 rounded bg-slate-50 border border-slate-200" /> 0명
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-3 w-3 rounded bg-indigo-200" /> 낮음
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-3 w-3 rounded bg-amber-200" /> 주의
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-3 w-3 rounded bg-rose-600" /> 고밀도 충돌 위험
            </span>
            <span className="inline-flex items-center gap-1 ml-1">
              <span className="h-3 w-3 rounded ring-2 ring-rose-700 bg-white" /> 단일분반 충돌쌍
            </span>
          </div>

          {selectedDetail && (
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 border border-indigo-200 text-indigo-900 font-medium">
              <Info className="h-3.5 w-3.5 text-indigo-600" />
              {selectedDetail.isDiag ? (
                <span>
                  {selectedDetail.nameA}: 총 신청{' '}
                  <strong className="tabular-nums">{selectedDetail.count}명</strong> (
                  {selectedDetail.secA}분반)
                </span>
              ) : (
                <span>
                  {selectedDetail.nameA}({selectedDetail.secA}반) ∩ {selectedDetail.nameB}(
                  {selectedDetail.secB}반):{' '}
                  <strong className="tabular-nums text-rose-700">
                    {selectedDetail.count}명 공선택
                  </strong>
                </span>
              )}
            </div>
          )}
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="과목 간 공선택 충돌 행렬"
          className="table-scroll-region max-h-[580px] p-4"
        >
          <table className="border-separate border-spacing-0.5 text-[11px] tabular-nums">
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-20 bg-white px-2 py-1.5 text-left text-slate-400 font-medium">
                  과목 (분반)
                </th>
                {visibleIndices.map((idx) => {
                  const id = coSelectionMatrix.subjectIds[idx];
                  const name = coSelectionMatrix.subjectNames[idx];
                  const sec = summaryMap.get(id)?.effectiveSections ?? 0;
                  return (
                    <th
                      key={id}
                      title={`${name} (${sec}분반)`}
                      className="sticky top-0 z-10 bg-white px-1 py-1.5 text-center font-semibold text-slate-700 min-w-[44px] max-w-[54px]"
                    >
                      <div className="truncate">{name.slice(0, 4)}</div>
                      <div className="text-[9px] font-normal text-slate-400">{sec}반</div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visibleIndices.map((rowIdx) => {
                const rowId = coSelectionMatrix.subjectIds[rowIdx];
                const rowName = coSelectionMatrix.subjectNames[rowIdx];
                const rowSec = summaryMap.get(rowId)?.effectiveSections ?? 0;

                return (
                  <tr key={rowId}>
                    <th
                      scope="row"
                      className="sticky left-0 z-10 bg-white pr-3 pl-1 py-1 text-left font-semibold text-slate-800 whitespace-nowrap"
                    >
                      <span>{rowName}</span>
                      <span className="ml-1 text-[10px] font-normal text-slate-400">
                        ({rowSec})
                      </span>
                    </th>
                    {visibleIndices.map((colIdx) => {
                      const colId = coSelectionMatrix.subjectIds[colIdx];
                      const colSec = summaryMap.get(colId)?.effectiveSections ?? 0;
                      const val = coSelectionMatrix.matrix[rowIdx][colIdx];
                      const isDiag = rowIdx === colIdx;
                      const isSingleRisk = !isDiag && val > 0 && rowSec === 1 && colSec === 1;
                      const { bg, ring } = getCellStyle(val, isDiag, isSingleRisk);
                      const isSelected =
                        selectedCell?.i === rowIdx && selectedCell?.j === colIdx;

                      return (
                        <td key={colId} className="p-0">
                          <button
                            type="button"
                            onClick={() => setSelectedCell({ i: rowIdx, j: colIdx })}
                            title={
                              isDiag
                                ? `${rowName} 총 신청 ${val}명`
                                : `${rowName} ∩ ${coSelectionMatrix.subjectNames[colIdx]}: ${val}명`
                            }
                            className={`h-8 w-full min-w-[44px] rounded text-center transition hover:scale-105 cursor-pointer ${bg} ${ring} ${
                              isSelected ? 'outline-2 outline-slate-900' : ''
                            }`}
                          >
                            {val}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Right Panel: Top Conflict-Risk Co-Selection Pairs */}
      <section className="xl:col-span-4 rounded-2xl border border-slate-200/80 bg-white shadow-xs p-5 flex flex-col gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Flame className="h-4 w-4 text-rose-600" />
            핵심 공선택 충돌 주의 쌍 (Top 15)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            단일 분반(1반)끼리 겹치는 쌍은 반드시 서로 다른 이동수업 블록에 분리 배치해야 합니다.
          </p>
        </div>

        <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
          {coSelectionMatrix.topPairs.slice(0, 15).map((pair, idx) => (
            <div
              key={`${pair.subjectAId}-${pair.subjectBId}`}
              className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-xs ${
                pair.isSingleSectionRisk
                  ? 'border-rose-200 bg-rose-50/70'
                  : 'border-slate-100 bg-slate-50/70'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold text-slate-400 tabular-nums">
                    #{idx + 1}
                  </span>
                  <span className="font-semibold text-slate-900 truncate">
                    {pair.subjectAName} + {pair.subjectBName}
                  </span>
                </div>
                {pair.isSingleSectionRisk && (
                  <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-rose-700">
                    <AlertCircle className="h-3 w-3" />
                    단일분반 쌍 · 동일 블록 배치 시 즉시 {pair.count}명 충돌
                  </p>
                )}
              </div>
              <span
                className={`shrink-0 rounded-lg px-2.5 py-1 font-bold tabular-nums ${
                  pair.isSingleSectionRisk
                    ? 'bg-rose-600 text-white'
                    : 'bg-indigo-100 text-indigo-800'
                }`}
              >
                {pair.count}명
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
