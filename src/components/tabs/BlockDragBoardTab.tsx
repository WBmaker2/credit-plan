import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  DoorOpen,
  Eye,
  EyeOff,
  GripVertical,
  History,
  Layers,
  Lightbulb,
  Pin,
  PinOff,
  RotateCcw,
  Sparkles,
  Terminal,
  UserCheck,
} from 'lucide-react';
import type {
  AnonymizedStudent,
  BlockScenario,
  LocalStudentMap,
  ScenarioKey,
  SimulationConfig,
  StudentChoiceChangeLog,
  SubjectMeta,
  TeacherProfile,
} from '../../types/creditPlan';
import { getBlockLabel } from '../../types/creditPlan';
import { suggestConflictResolutions } from '../../services/analyzer/conflictAdvisor';

interface BlockDragBoardTabProps {
  scenarios: Record<ScenarioKey, BlockScenario>;
  activeScenarioKey: ScenarioKey;
  onSelectScenario: (key: ScenarioKey) => void;
  subjects: SubjectMeta[];
  teachers: TeacherProfile[];
  anonymizedStudents: AnonymizedStudent[];
  config: SimulationConfig;
  localStudentMap: LocalStudentMap;
  choiceChangeLogs: StudentChoiceChangeLog[];
  optimizationSummary: string;
  pythonLog: string;
  onMoveSectionToBlock: (sectionId: string, targetBlockIndex: number) => void;
  onToggleSectionLock: (sectionId: string) => void;
  onAssignSectionTeacher: (sectionId: string, teacherId: string | undefined) => void;
  onUpdateBlockAllowedCredits: (blockIndex: number, credits: number[]) => void;
  onApplyConflictSwap: (
    anonId: string,
    dropSubjectId: string,
    addSubjectId: string,
    note: string
  ) => void;
  onRevertChoiceChange: (logId: string) => void;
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
  teachers,
  anonymizedStudents,
  config,
  localStudentMap,
  choiceChangeLogs,
  optimizationSummary,
  pythonLog,
  onMoveSectionToBlock,
  onToggleSectionLock,
  onAssignSectionTeacher,
  onUpdateBlockAllowedCredits,
  onApplyConflictSwap,
  onRevertChoiceChange,
}) => {
  const activeScenario = scenarios[activeScenarioKey];
  const [draggingSectionId, setDraggingSectionId] = useState<string | null>(null);
  const [dragOverBlock, setDragOverBlock] = useState<number | null>(null);
  const [showLocalNames, setShowLocalNames] = useState(false);
  const [selectedConflictAnonId, setSelectedConflictAnonId] = useState<string | null>(null);
  const [copiedAdvice, setCopiedAdvice] = useState(false);

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const teacherMap = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);
  const studentMap = useMemo(
    () => new Map(anonymizedStudents.map((s) => [s.anonId, s])),
    [anonymizedStudents]
  );

  const eligibleTeachersBySubject = useMemo(() => {
    const map = new Map<string, TeacherProfile[]>();
    for (const t of teachers) {
      for (const sid of t.subjectIds) {
        const list = map.get(sid) ?? [];
        list.push(t);
        map.set(sid, list);
      }
    }
    return map;
  }, [teachers]);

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

  const selectedAdvice = useMemo(() => {
    if (!selectedConflictAnonId) return null;
    const assignment = conflictedStudents.find((c) => c.anonId === selectedConflictAnonId);
    const student = studentMap.get(selectedConflictAnonId);
    if (!assignment || !student) return null;
    return suggestConflictResolutions({
      student,
      assignment,
      scenario: activeScenario,
      subjects,
      blockCount: config.blockCount,
      maxClassSize: config.maxClassSize,
    });
  }, [
    activeScenario,
    config.blockCount,
    config.maxClassSize,
    conflictedStudents,
    selectedConflictAnonId,
    studentMap,
    subjects,
  ]);

  const lockedCount = useMemo(
    () => activeScenario.placements.filter((p) => p.locked).length,
    [activeScenario.placements]
  );

  const scenarioKeys: ScenarioKey[] = ['current', 'expand', 'joint'];
  const ver = activeScenario.verification;
  const totalTeacherViolations =
    ver.teacherViolations.length +
    ver.individualTeacherViolations.length +
    ver.teacherUnavailableViolations.length;
  const totalRoomCreditViolations =
    ver.roomViolations.length + ver.creditBlockViolations.length;

  const handleCopyAdvice = () => {
    if (!selectedAdvice) return;
    const identity = localStudentMap.get(selectedAdvice.studentAnonId);
    const label =
      showLocalNames && identity
        ? `${identity.studentId} ${identity.name}`
        : selectedAdvice.studentAnonId;
    const lines = [
      `[수강 정정 상담 안내 - ${label}]`,
      `현재 선택: ${selectedAdvice.chosenInSchoolNames.join(', ')}`,
      `충돌(미배정): ${selectedAdvice.unassignedNames.join(', ')}`,
      ...selectedAdvice.suggestions.slice(0, 3).map((s, idx) => `${idx + 1}. ${s.counselingNote}`),
      ...(selectedAdvice.jointCurriculumOption ? [`※ ${selectedAdvice.jointCurriculumOption}`] : []),
    ];
    void navigator.clipboard?.writeText(lines.join('\n')).then(() => {
      setCopiedAdvice(true);
      setTimeout(() => setCopiedAdvice(false), 2000);
    });
  };

  return (
    <div className="space-y-6">
      {/* 3-Scenario Decision Comparison Strip */}
      <div className="grid gap-4 md:grid-cols-3">
        {scenarioKeys.map((key) => {
          const sc = scenarios[key];
          const isSelected = key === activeScenarioKey;
          const zeroConflict = sc.verification.conflictStudents === 0;
          const tViol =
            sc.verification.teacherViolations.length +
            sc.verification.individualTeacherViolations.length +
            sc.verification.teacherUnavailableViolations.length;
          const rcViol =
            sc.verification.roomViolations.length +
            sc.verification.creditBlockViolations.length;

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

              <div className="mt-3 grid grid-cols-4 gap-1.5 border-t border-slate-100 pt-2.5 text-[11px] tabular-nums">
                <div>
                  <span className="text-slate-400 block">분반</span>
                  <strong className="text-slate-800">{sc.placements.length}반</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">교사위반</span>
                  <strong className={tViol > 0 ? 'text-rose-600' : 'text-emerald-700'}>
                    {tViol}건
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block">교실/학점</span>
                  <strong className={rcViol > 0 ? 'text-rose-600' : 'text-emerald-700'}>
                    {rcViol}건
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block">정원초과</span>
                  <strong
                    className={
                      sc.verification.overCapacitySections.length > 0
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }
                  >
                    {sc.verification.overCapacitySections.length}반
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
            {ver.conflictStudents === 0 &&
            totalTeacherViolations === 0 &&
            totalRoomCreditViolations === 0 ? (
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
                {activeScenario.title} — 전수 이분매칭 · 개별교사 · 특별실 · 학점군 통합 검증
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                {activeScenario.rationale || activeScenario.description}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
              정상 {ver.conflictFreeStudents}/{ver.totalStudents}명
            </span>
            {lockedCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700">
                <Pin className="h-3 w-3" />
                고정 {lockedCount}반
              </span>
            )}
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
              편차 σ={ver.loadStdDev}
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
            분반 카드 드래그·좌우 이동 · 📌 핀 고정(재최적화 시 위치 유지) · 블록별 학점군(4학점/3학점) 제한 가능
          </span>
          {activeScenario.jointSubjects.length > 0 && (
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-600">
              공동교육과정 분리({activeScenario.jointSubjects.length}):{' '}
              {activeScenario.jointSubjects.map((j) => j.subjectName).join(', ')}
            </span>
          )}
        </div>

        <div
          className="grid gap-4 overflow-x-auto pb-1"
          style={{
            gridTemplateColumns: `repeat(${Math.min(config.blockCount, 6)}, minmax(245px, 1fr))`,
          }}
        >
          {Array.from({ length: config.blockCount }, (_, blockIdx) => {
            const items = placementsByBlock[blockIdx] ?? [];
            const deptViolations = ver.teacherViolations.filter((v) => v.blockIndex === blockIdx);
            const indViolations = ver.individualTeacherViolations.filter(
              (v) => v.blockIndex === blockIdx
            );
            const unavailViolations = ver.teacherUnavailableViolations.filter(
              (v) => v.blockIndex === blockIdx
            );
            const roomViols = ver.roomViolations.filter((v) => v.blockIndex === blockIdx);
            const creditViols = ver.creditBlockViolations.filter((v) => v.blockIndex === blockIdx);
            const hasBlockWarning =
              deptViolations.length > 0 ||
              indViolations.length > 0 ||
              unavailViolations.length > 0 ||
              roomViols.length > 0 ||
              creditViols.length > 0;

            const totalAssignedInBlock = items.reduce(
              (acc, p) => acc + (ver.sectionLoads[p.sectionId] ?? 0),
              0
            );
            const allowedCredits = config.blockAllowedCredits?.[blockIdx] ?? [];
            const creditMode =
              allowedCredits.length === 0
                ? 'ALL'
                : allowedCredits.length === 1
                  ? String(allowedCredits[0])
                  : 'ALL';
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
                className={`rounded-2xl border p-3.5 transition flex flex-col min-h-[360px] ${
                  isOver
                    ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-400/30'
                    : hasBlockWarning
                      ? 'border-rose-300 bg-rose-50/25'
                      : 'border-slate-200/80 bg-white shadow-xs'
                }`}
              >
                {/* Block Header + Allowed Credit Group Selector */}
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white">
                      {getBlockLabel(blockIdx)}
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        {getBlockLabel(blockIdx)}블록
                      </h3>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {items.length}분반 · {totalAssignedInBlock}명
                      </p>
                    </div>
                  </div>

                  {/* Block Credit Group Restriction */}
                  <select
                    aria-label={`${getBlockLabel(blockIdx)}블록 허용 학점 제한`}
                    value={creditMode}
                    onChange={(e) => {
                      const val = e.target.value;
                      onUpdateBlockAllowedCredits(blockIdx, val === 'ALL' ? [] : [Number(val)]);
                    }}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                      creditMode === 'ALL'
                        ? 'border-slate-200 bg-slate-50 text-slate-600'
                        : 'border-indigo-300 bg-indigo-50 text-indigo-800'
                    }`}
                  >
                    <option value="ALL">전체 학점</option>
                    <option value="4">4학점 전용</option>
                    <option value="3">3학점 전용</option>
                    <option value="2">2학점 전용</option>
                  </select>
                </div>

                {/* Block-level Violation Alerts */}
                {hasBlockWarning && (
                  <div className="mb-2.5 space-y-1 rounded-lg border border-rose-200 bg-rose-50 p-2 text-[11px] text-rose-800">
                    {indViolations.map((v) => (
                      <div key={`ind-${v.teacherId}`} className="font-semibold">
                        ⚠ {v.teacherName}({v.department}) 동시수업 {v.concurrentSections}반 충돌
                      </div>
                    ))}
                    {unavailViolations.map((v) => (
                      <div key={`unavail-${v.teacherId}-${v.sectionId}`} className="font-semibold">
                        ⚠ {v.teacherName}({v.department}) 불가 블록 배정 ({v.sectionId})
                      </div>
                    ))}
                    {deptViolations.map((v) => (
                      <div key={`dept-${v.department}`} className="font-semibold">
                        ⚠ {v.department} 교과 동시수업 {v.concurrentSections}반 &gt; 교사 {v.teacherCount}명
                      </div>
                    ))}
                    {roomViols.map((v) => (
                      <div key={`room-${v.roomType}`} className="font-semibold flex items-center gap-1">
                        <DoorOpen className="h-3 w-3 shrink-0" />
                        {v.roomType} 초과 ({v.usedRooms}/{v.capacity}실)
                      </div>
                    ))}
                    {creditViols.map((v) => (
                      <div key={`cred-${v.sectionId}`} className="font-semibold">
                        ⚠ {v.subjectName}({v.subjectCredits}학점) ≠ 허용({v.allowedCredits.join(',')}학점)
                      </div>
                    ))}
                  </div>
                )}

                {/* Draggable Section Chips */}
                <div className="space-y-2 flex-1">
                  {items.map((placement) => {
                    const subj = subjectMap.get(placement.subjectId);
                    const load = ver.sectionLoads[placement.sectionId] ?? 0;
                    const isOverCap = load > config.maxClassSize;
                    const loadPct = Math.min(100, Math.round((load / config.maxClassSize) * 100));
                    const deptBadge =
                      DEPT_COLORS[subj?.department ?? ''] ??
                      'bg-slate-100 text-slate-700 border-slate-200';
                    const resolvedTeacherId =
                      placement.assignedTeacherId ?? ver.resolvedSectionTeachers[placement.sectionId];
                    const resolvedTeacher = resolvedTeacherId
                      ? teacherMap.get(resolvedTeacherId)
                      : undefined;
                    const eligibleTeachers =
                      eligibleTeachersBySubject.get(placement.subjectId) ?? teachers;
                    const hasIndConflict = indViolations.some((v) =>
                      v.sectionIds.includes(placement.sectionId)
                    );
                    const hasCreditErr = creditViols.some(
                      (v) => v.sectionId === placement.sectionId
                    );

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
                            : hasIndConflict || hasCreditErr
                              ? 'border-rose-300 bg-rose-50/70'
                              : placement.locked
                                ? 'border-indigo-400 bg-indigo-50/40 ring-1 ring-indigo-300'
                                : isOverCap
                                  ? 'border-amber-300 bg-amber-50/70'
                                  : 'border-slate-200 bg-slate-50/60 hover:border-indigo-300 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div className="flex items-start gap-1.5 min-w-0">
                            <GripVertical className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1 flex-wrap">
                                <span className="text-xs font-bold text-slate-900 truncate">
                                  {subj?.name ?? placement.subjectId}
                                </span>
                                <span className="rounded bg-slate-200/80 px-1 text-[10px] font-bold text-slate-700 tabular-nums">
                                  {placement.sectionIndex}반
                                </span>
                                <span className="rounded bg-slate-100 px-1 text-[10px] font-medium text-slate-500 tabular-nums">
                                  {subj?.credits ?? 3}h
                                </span>
                              </div>
                              <div className="mt-1 flex items-center gap-1 flex-wrap">
                                <span
                                  className={`inline-block rounded border px-1.5 text-[10px] font-medium ${deptBadge}`}
                                >
                                  {subj?.department ?? '기타'}
                                </span>
                                {subj?.requiredRoomType && subj.requiredRoomType !== '일반교실' && (
                                  <span className="inline-block rounded bg-slate-200/70 px-1.5 text-[10px] font-medium text-slate-600">
                                    {subj.requiredRoomType}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Pin Lock + Left/Right Move Controls */}
                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => onToggleSectionLock(placement.sectionId)}
                              title={placement.locked ? '블록 고정 해제' : '이 블록에 고정 (재최적화 시 유지)'}
                              aria-label={`${subj?.name ?? placement.subjectId} ${placement.sectionIndex}반 블록 고정 전환`}
                              className={`rounded p-1 transition cursor-pointer ${
                                placement.locked
                                  ? 'bg-indigo-600 text-white'
                                  : 'text-slate-400 hover:bg-indigo-100 hover:text-indigo-700'
                              }`}
                            >
                              {placement.locked ? (
                                <Pin className="h-3 w-3" />
                              ) : (
                                <PinOff className="h-3 w-3" />
                              )}
                            </button>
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

                        {/* Individual Teacher Assignment Selector */}
                        {teachers.length > 0 && (
                          <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px]">
                            <span className="inline-flex items-center gap-1 text-slate-500">
                              <UserCheck className="h-3 w-3 text-slate-400" />
                              담당교사
                            </span>
                            <select
                              aria-label={`${subj?.name ?? placement.subjectId} ${placement.sectionIndex}반 담당교사`}
                              value={placement.assignedTeacherId ?? ''}
                              onChange={(e) =>
                                onAssignSectionTeacher(
                                  placement.sectionId,
                                  e.target.value || undefined
                                )
                              }
                              className={`max-w-[120px] rounded border px-1 py-0.5 text-[10px] font-semibold cursor-pointer ${
                                hasIndConflict
                                  ? 'border-rose-400 bg-rose-100 text-rose-800'
                                  : placement.assignedTeacherId
                                    ? 'border-indigo-300 bg-indigo-50 text-indigo-800'
                                    : 'border-slate-200 bg-white text-slate-700'
                              }`}
                            >
                              <option value="">
                                자동 ({resolvedTeacher ? resolvedTeacher.name : '미배정'})
                              </option>
                              {eligibleTeachers.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name} ({t.department})
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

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

      {/* Bottom: Conflict Student Inspector + 1:1 What-If Advisor & Bottleneck / Python Log */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="lg:col-span-8 rounded-2xl border border-slate-200/80 bg-white shadow-xs p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                충돌 발생 학생 상세 검증 &amp; 1:1 대체과목 What-If 상담 ({conflictedStudents.length}명)
              </h3>
              <p className="text-xs text-slate-500">
                충돌 학생 행의 <strong>[대안 추천]</strong>을 클릭하면 단 1과목 변경으로 충돌 0명이 되는
                대체 과목과 잔여 좌석을 즉시 추천합니다.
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
                <strong>수강 충돌 0명 달성!</strong> 전 학생({ver.totalStudents}
                명)이 희망한 모든 교내 선택과목을 서로 다른 이동수업 블록에서 수강할 수 있습니다.
              </span>
            </div>
          ) : (
            <>
              <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-semibold">학생</th>
                      <th className="px-3 py-2 font-semibold">배정된 블록</th>
                      <th className="px-3 py-2 font-semibold">충돌 원인(미배정 과목)</th>
                      <th className="px-3 py-2 font-semibold text-right">상담 대안</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {conflictedStudents.slice(0, 50).map((st) => {
                      const identity = localStudentMap.get(st.anonId);
                      const isSelected = selectedConflictAnonId === st.anonId;
                      const assignedDesc = Object.entries(st.blockAssignments)
                        .map(([b, slot]) => {
                          const nm = subjectMap.get(slot.subjectId)?.name ?? slot.subjectId;
                          return `${getBlockLabel(Number(b))}:${nm}`;
                        })
                        .join(', ');
                      return (
                        <tr
                          key={st.anonId}
                          className={isSelected ? 'bg-indigo-50/70' : 'hover:bg-rose-50/40'}
                        >
                          <td className="px-3 py-2 font-mono font-semibold text-slate-800 whitespace-nowrap">
                            {showLocalNames && identity
                              ? `${identity.studentId} ${identity.name}`
                              : st.anonId}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{assignedDesc || '-'}</td>
                          <td className="px-3 py-2 font-semibold text-rose-700">
                            {st.conflictReason}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedConflictAnonId(isSelected ? null : st.anonId)
                              }
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                                isSelected
                                  ? 'border-indigo-500 bg-indigo-600 text-white'
                                  : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                              }`}
                            >
                              <Lightbulb className="h-3 w-3" />
                              대안 추천
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* 1:1 What-If Counseling Card */}
              {selectedAdvice && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Lightbulb className="h-4 w-4 text-indigo-600" />
                      <h4 className="text-xs font-bold text-indigo-950">
                        {showLocalNames && localStudentMap.get(selectedAdvice.studentAnonId)
                          ? `${localStudentMap.get(selectedAdvice.studentAnonId)!.studentId} ${localStudentMap.get(selectedAdvice.studentAnonId)!.name}`
                          : selectedAdvice.studentAnonId}{' '}
                        수강 정정 1:1 대안 시뮬레이션
                      </h4>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyAdvice}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                      {copiedAdvice ? '복사 완료!' : '상담 안내 복사'}
                    </button>
                  </div>

                  {selectedAdvice.suggestions.length > 0 ? (
                    <ul className="space-y-1.5 text-xs">
                      {selectedAdvice.suggestions.map((sug, idx) => (
                        <li
                          key={`${sug.dropSubjectId}-${sug.addSubjectId}`}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white bg-white px-3 py-2 shadow-2xs"
                        >
                          <span className="text-slate-800">
                            <strong className="text-indigo-700 mr-1.5">#{idx + 1}</strong>
                            {sug.counselingNote}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {sug.sameDepartment && (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                동일 교과군
                              </span>
                            )}
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                                sug.remainingSeats > 0
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {sug.remainingSeats > 0
                                ? `여석 ${sug.remainingSeats}명`
                                : '정원 초과 주의'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                onApplyConflictSwap(
                                  selectedAdvice.studentAnonId,
                                  sug.dropSubjectId,
                                  sug.addSubjectId,
                                  sug.counselingNote
                                );
                                setSelectedConflictAnonId(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              <Check className="h-3 w-3" />
                              즉시 반영
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-slate-600">
                      단일 과목 교체만으로 즉시 해소되는 교내 대체안이 없습니다.
                    </p>
                  )}

                  {selectedAdvice.jointCurriculumOption && (
                    <p className="text-[11px] text-indigo-800 bg-white/80 rounded-lg px-3 py-2 border border-indigo-100">
                      💡 <strong>공동교육과정 연계안:</strong> {selectedAdvice.jointCurriculumOption}
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        <section className="lg:col-span-4 rounded-2xl border border-slate-200/80 bg-white shadow-xs p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Cpu className="h-4 w-4 text-indigo-600" />
              병목 과목 기여도 분석
            </h3>
            {ver.bottleneckSubjects.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                현재 시나리오에서 충돌을 유발하는 병목 과목이 없습니다.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-1.5 text-xs">
                {ver.bottleneckSubjects.slice(0, 5).map((b) => (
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

          {ver.unassignedTeacherSections.length > 0 && (
            <div className="border-t border-slate-100 pt-3">
              <h4 className="text-xs font-bold text-rose-700">
                담당 교사 미매핑 분반 ({ver.unassignedTeacherSections.length}개)
              </h4>
              <p className="mt-1 text-[11px] text-slate-600">
                탭 1 [개별 교사 매핑]에서 다음 분반의 담당 가능 교사를 지정해 주세요:{' '}
                <code className="text-rose-700">{ver.unassignedTeacherSections.join(', ')}</code>
              </p>
            </div>
          )}

          {choiceChangeLogs.length > 0 && (
            <div className="border-t border-slate-100 pt-3 space-y-2">
              <h4 className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                <History className="h-3.5 w-3.5 text-emerald-600" />
                수강 정정 반영 이력 ({choiceChangeLogs.length}건)
              </h4>
              <ul className="max-h-44 overflow-y-auto space-y-1.5 text-[11px]">
                {choiceChangeLogs.map((log) => {
                  const id = localStudentMap.get(log.anonId);
                  const who =
                    showLocalNames && id ? `${id.studentId} ${id.name}` : log.anonId;
                  return (
                    <li
                      key={log.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-slate-900">{who}</span>{' '}
                        <span className="text-slate-700">
                          {log.droppedSubjectName} → <strong>{log.addedSubjectName}</strong>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRevertChoiceChange(log.id)}
                        title="이 정정 건 되돌리기"
                        className="inline-flex shrink-0 items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                      >
                        <RotateCcw className="h-2.5 w-2.5" />
                        되돌리기
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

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
