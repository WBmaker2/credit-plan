import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  GripVertical,
  Layers,
  Sparkles,
  Terminal,
} from 'lucide-react';
import type {
  BlockScenario,
  LocalStudentMap,
  ScenarioKey,
  SimulationConfig,
  SubjectMeta,
} from '../../types/creditPlan';
import { getBlockLabel } from '../../types/creditPlan';

interface BlockDragBoardTabProps {
  scenarios: Record<ScenarioKey, BlockScenario>;
  activeScenarioKey: ScenarioKey;
  onSelectScenario: (key: ScenarioKey) => void;
  subjects: SubjectMeta[];
  config: SimulationConfig;
  localStudentMap: LocalStudentMap;
  optimizationSummary: string;
  pythonLog: string;
  onMoveSectionToBlock: (sectionId: string, targetBlockIndex: number) => void;
}

const DEPT_COLORS: Record<string, string> = {
  수학: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  과학: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  사회: 'bg-amber-100 text-amber-900 border-amber-200',
  영어: 'bg-sky-100 text-sky-800 border-sky-200',
  제2외국어: 'bg-purple-100 text-purple-800 border-purple-200',
  정보: 'bg-cyan-100 text-cyan-900 border-cyan-200',
  국어: 'bg-rose-100 text-rose-800 border-rose-200',
};

export const BlockDragBoardTab: React.FC<BlockDragBoardTabProps> = ({
  scenarios,
  activeScenarioKey,
  onSelectScenario,
  subjects,
  config,
  localStudentMap,
  optimizationSummary,
  pythonLog,
  onMoveSectionToBlock,
}) => {
  const activeScenario = scenarios[activeScenarioKey];
  const [draggingSectionId, setDraggingSectionId] = useState<string | null>(null);
  const [dragOverBlock, setDragOverBlock] = useState<number | null>(null);
  const [showLocalNames, setShowLocalNames] = useState(false);

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const placementsByBlock = useMemo(() => {
    const grouped: Record<number, typeof activeScenario.placements> = {};
    for (let b = 0; b < config.blockCount; b++) grouped[b] = [];
    for (const p of activeScenario.placements) {
      if (grouped[p.blockIndex]) {
        grouped[p.blockIndex].push(p);
      }
    }
    for (let b = 0; b < config.blockCount; b++) {
      grouped[b].sort((a, c) => {
        const deptA = subjectMap.get(a.subjectId)?.department ?? '';
        const deptC = subjectMap.get(c.subjectId)?.department ?? '';
        if (deptA !== deptC) return deptA.localeCompare(deptC);
        return a.sectionId.localeCompare(c.sectionId);
      });
    }
    return grouped;
  }, [activeScenario.placements, config.blockCount, subjectMap]);

  const conflictedStudents = useMemo(
    () => activeScenario.verification.studentAssignments.filter((a) => a.hasConflict),
    [activeScenario.verification.studentAssignments]
  );

  const scenarioKeys: ScenarioKey[] = ['current', 'expand', 'joint'];

  return (
    <div className="space-y-6">
      {/* 3-Scenario Decision Comparison Strip */}
      <div className="grid gap-4 md:grid-cols-3">
        {scenarioKeys.map((key) => {
          const sc = scenarios[key];
          const isSelected = key === activeScenarioKey;
          const zeroConflict = sc.verification.conflictStudents === 0;

          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectScenario(key)}
              className={`text-left rounded-2xl border p-4 transition cursor-pointer ${
                isSelected
                  ? 'border-indigo-600 bg-indigo-50/40 ring-2 ring-indigo-600/20 shadow-xs'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">
                    {sc.source === 'gemini'
                      ? '⚡ Gemini Python'
                      : sc.source === 'manual'
                        ? '✋ 수동 미세조정'
                        : '🔌 오프라인 솔버'}
                  </span>
                  <h3 className="mt-0.5 text-sm font-bold text-slate-900">{sc.title}</h3>
                  <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{sc.subtitle}</p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${
                    zeroConflict
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-700'
                  }`}
                >
                  충돌 {sc.verification.conflictStudents}명
                </span>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-2.5 text-[11px] tabular-nums">
                <div>
                  <span className="text-slate-400 block">총 분반</span>
                  <strong className="text-slate-800">{sc.placements.length}반</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">교사 위반</span>
                  <strong
                    className={
                      sc.verification.teacherViolations.length > 0
                        ? 'text-rose-600'
                        : 'text-emerald-700'
                    }
                  >
                    {sc.verification.teacherViolations.length}건
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block">정원 초과</span>
                  <strong
                    className={
                      sc.verification.overCapacitySections.length > 0
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }
                  >
                    {sc.verification.overCapacitySections.length}분반
                  </strong>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Scenario Summary & Verification Status Banner */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            {activeScenario.verification.conflictStudents === 0 &&
            activeScenario.verification.teacherViolations.length === 0 ? (
              <div className="rounded-xl bg-emerald-100 p-2 text-emerald-700">
                <CheckCircle2 className="h-5 w-5" />
              </div>
            ) : (
              <div className="rounded-xl bg-amber-100 p-2 text-amber-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
            )}
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {activeScenario.title} — 결정론적 이분매칭 100% 전수 검증 결과
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                {activeScenario.rationale || activeScenario.description}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
              정상 배정 {activeScenario.verification.conflictFreeStudents}/
              {activeScenario.verification.totalStudents}명
            </span>
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
              분반 인원 표준편차 σ={activeScenario.verification.loadStdDev}
            </span>
          </div>
        </div>

        {optimizationSummary && (
          <div className="mt-3 rounded-xl border border-indigo-100 bg-indigo-50/60 px-3.5 py-2.5 text-xs text-indigo-900 flex items-start gap-2">
            <Sparkles className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
            <span>{optimizationSummary}</span>
          </div>
        )}
      </div>

      {/* Interactive Drag-and-Drop Block Columns */}
      <section aria-label="이동수업 블록 드래그 보드">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
            <Layers className="h-4 w-4 text-indigo-600" />
            과목 분반 카드를 다른 블록으로 드래그하거나 좌/우 버튼으로 이동하면 충돌 수·교사 위반·정원 초과가 즉시 재계산됩니다.
          </span>
          {activeScenario.jointSubjects.length > 0 && (
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600">
              공동교육과정 분리({activeScenario.jointSubjects.length}):{' '}
              {activeScenario.jointSubjects.map((j) => j.subjectName).join(', ')}
            </span>
          )}
        </div>

        <div
          className="grid gap-4"
          style={{
            gridTemplateColumns: `repeat(${Math.min(config.blockCount, 6)}, minmax(220px, 1fr))`,
          }}
        >
          {Array.from({ length: config.blockCount }, (_, blockIdx) => {
            const items = placementsByBlock[blockIdx] ?? [];
            const violations = activeScenario.verification.teacherViolations.filter(
              (v) => v.blockIndex === blockIdx
            );
            const totalAssignedInBlock = items.reduce(
              (acc, p) => acc + (activeScenario.verification.sectionLoads[p.sectionId] ?? 0),
              0
            );
            const isOver = dragOverBlock === blockIdx;

            return (
              <div
                key={blockIdx}
                data-block-index={blockIdx}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverBlock(blockIdx);
                }}
                onDragLeave={() => setDragOverBlock((prev) => (prev === blockIdx ? null : prev))}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverBlock(null);
                  const secId = e.dataTransfer.getData('text/plain') || draggingSectionId;
                  if (secId) {
                    onMoveSectionToBlock(secId, blockIdx);
                  }
                  setDraggingSectionId(null);
                }}
                className={`rounded-2xl border p-3.5 transition flex flex-col min-h-[340px] ${
                  isOver
                    ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-400/30'
                    : violations.length > 0
                      ? 'border-rose-300 bg-rose-50/30'
                      : 'border-slate-200/80 bg-white shadow-xs'
                }`}
              >
                {/* Block Header */}
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white">
                      {getBlockLabel(blockIdx)}
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        {getBlockLabel(blockIdx)}블록
                      </h3>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {items.length}분반 · {totalAssignedInBlock}명 배정
                      </p>
                    </div>
                  </div>
                </div>

                {/* Teacher Violation Warning inside Block */}
                {violations.length > 0 && (
                  <div className="mb-2.5 rounded-lg border border-rose-200 bg-rose-50 p-2 text-[11px] text-rose-800">
                    {violations.map((v) => (
                      <div key={v.department} className="font-semibold">
                        ⚠ {v.department} 동시수업 {v.concurrentSections}반 &gt; 교사{' '}
                        {v.teacherCount}명
                      </div>
                    ))}
                  </div>
                )}

                {/* Draggable Section Chips */}
                <div className="space-y-2 flex-1">
                  {items.map((placement) => {
                    const subj = subjectMap.get(placement.subjectId);
                    const load =
                      activeScenario.verification.sectionLoads[placement.sectionId] ?? 0;
                    const isOverCap = load > config.maxClassSize;
                    const loadPct = Math.min(100, Math.round((load / config.maxClassSize) * 100));
                    const deptBadge =
                      DEPT_COLORS[subj?.department ?? ''] ??
                      'bg-slate-100 text-slate-700 border-slate-200';

                    return (
                      <div
                        key={placement.sectionId}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/plain', placement.sectionId);
                          e.dataTransfer.effectAllowed = 'move';
                          setDraggingSectionId(placement.sectionId);
                        }}
                        onDragEnd={() => {
                          setDraggingSectionId(null);
                          setDragOverBlock(null);
                        }}
                        className={`group rounded-xl border p-2.5 transition cursor-grab active:cursor-grabbing ${
                          draggingSectionId === placement.sectionId
                            ? 'opacity-40 border-indigo-400'
                            : isOverCap
                              ? 'border-amber-300 bg-amber-50/70'
                              : 'border-slate-200 bg-slate-50/60 hover:border-indigo-300 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="flex items-start gap-1.5 min-w-0">
                            <GripVertical className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-bold text-slate-900 truncate">
                                  {subj?.name ?? placement.subjectId}
                                </span>
                                <span className="rounded bg-slate-200/80 px-1 py-0.2 text-[10px] font-bold text-slate-700 tabular-nums">
                                  {placement.sectionIndex}반
                                </span>
                              </div>
                              <span
                                className={`mt-1 inline-block rounded border px-1.5 py-0.2 text-[10px] font-medium ${deptBadge}`}
                              >
                                {subj?.department ?? '기타'}
                              </span>
                            </div>
                          </div>

                          {/* Accessible left/right block shift controls */}
                          <div className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                            <button
                              type="button"
                              disabled={blockIdx === 0}
                              onClick={() =>
                                onMoveSectionToBlock(placement.sectionId, blockIdx - 1)
                              }
                              aria-label={`${subj?.name ?? placement.subjectId} ${placement.sectionIndex}반을 이전 블록으로 이동`}
                              className="rounded p-1 text-slate-500 hover:bg-indigo-100 hover:text-indigo-700 disabled:opacity-25 cursor-pointer"
                            >
                              <ArrowLeft className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={blockIdx === config.blockCount - 1}
                              onClick={() =>
                                onMoveSectionToBlock(placement.sectionId, blockIdx + 1)
                              }
                              aria-label={`${subj?.name ?? placement.subjectId} ${placement.sectionIndex}반을 다음 블록으로 이동`}
                              className="rounded p-1 text-slate-500 hover:bg-indigo-100 hover:text-indigo-700 disabled:opacity-25 cursor-pointer"
                            >
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        {/* Section Load Bar */}
                        <div className="mt-2">
                          <div className="flex items-center justify-between text-[10px] tabular-nums">
                            <span className="text-slate-500">배정 인원</span>
                            <span
                              className={
                                isOverCap
                                  ? 'font-bold text-amber-800'
                                  : 'font-semibold text-slate-700'
                              }
                            >
                              {load} / {config.maxClassSize}명
                              {isOverCap ? ` (+${load - config.maxClassSize})` : ''}
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                isOverCap ? 'bg-amber-500' : 'bg-indigo-500'
                              }`}
                              style={{ width: `${loadPct}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bottom: Conflict Student Inspector & Bottleneck / Python Log */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="lg:col-span-8 rounded-2xl border border-slate-200/80 bg-white shadow-xs p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                충돌 발생 학생 상세 검증 ({conflictedStudents.length}명)
              </h3>
              <p className="text-xs text-slate-500">
                실명 보기는 브라우저 로컬 메모리(LocalStudentMap)에서만 표시되며 외부로 전송되지 않습니다.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowLocalNames((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              {showLocalNames ? (
                <>
                  <EyeOff className="h-3.5 w-3.5" /> 익명 코드로 가리기
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" /> 로컬 실명 확인
                </>
              )}
            </button>
          </div>

          {conflictedStudents.length === 0 ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-900 flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <span>
                <strong>수강 충돌 0명 달성!</strong> 전 학생({activeScenario.verification.totalStudents}
                명)이 희망한 모든 교내 선택과목을 서로 다른 이동수업 블록에서 수강할 수 있습니다.
              </span>
            </div>
          ) : (
            <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-semibold">학생</th>
                    <th className="px-3 py-2 font-semibold">배정된 블록</th>
                    <th className="px-3 py-2 font-semibold">충돌 원인(미배정 과목)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {conflictedStudents.slice(0, 50).map((st) => {
                    const identity = localStudentMap.get(st.anonId);
                    const assignedDesc = Object.entries(st.blockAssignments)
                      .map(([b, slot]) => {
                        const nm = subjectMap.get(slot.subjectId)?.name ?? slot.subjectId;
                        return `${getBlockLabel(Number(b))}:${nm}`;
                      })
                      .join(', ');
                    return (
                      <tr key={st.anonId} className="hover:bg-rose-50/40">
                        <td className="px-3 py-2 font-mono font-semibold text-slate-800 whitespace-nowrap">
                          {showLocalNames && identity
                            ? `${identity.studentId} ${identity.name}`
                            : st.anonId}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{assignedDesc || '-'}</td>
                        <td className="px-3 py-2 font-semibold text-rose-700">
                          {st.conflictReason}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="lg:col-span-4 rounded-2xl border border-slate-200/80 bg-white shadow-xs p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Cpu className="h-4 w-4 text-indigo-600" />
              병목 과목 기여도 분석
            </h3>
            {activeScenario.verification.bottleneckSubjects.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                현재 시나리오에서 충돌을 유발하는 병목 과목이 없습니다.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-1.5 text-xs">
                {activeScenario.verification.bottleneckSubjects.slice(0, 5).map((b) => (
                  <li
                    key={b.subjectId}
                    className="flex items-center justify-between rounded-lg bg-rose-50/70 px-3 py-1.5"
                  >
                    <span className="font-semibold text-slate-800">{b.subjectName}</span>
                    <span className="font-mono font-bold text-rose-700 tabular-nums">
                      가중치 {b.conflictContribution}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {pythonLog && (
            <div className="border-t border-slate-100 pt-3">
              <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5 text-indigo-600" />
                Gemini Python Code Execution 출력 로그
              </h4>
              <pre className="mt-2 max-h-36 overflow-auto rounded-lg bg-slate-900 p-2.5 text-[11px] text-emerald-300 font-mono whitespace-pre-wrap">
                {pythonLog}
              </pre>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
