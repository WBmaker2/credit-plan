import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  DoorOpen,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  DEFAULT_ROOM_CAPACITIES,
  getBlockLabel,
  type BlockScenario,
  type DemandAnalysisResult,
  type DemandSnapshot,
  type SimulationConfig,
  type SubjectMeta,
  type TeacherCapacity,
  type TeacherProfile,
} from '../../types/creditPlan';
import { TrendAnalysisSection } from './TrendAnalysisSection';

interface SectionAndTeacherTabProps {
  analysis: DemandAnalysisResult;
  activeScenario: BlockScenario;
  config: SimulationConfig;
  subjects: SubjectMeta[];
  teachers: TeacherProfile[];
  snapshots: DemandSnapshot[];
  compareSnapshotId: string;
  compareAnalysis: DemandAnalysisResult | null;
  onSelectCompareSnapshot: (id: string) => void;
  onAdjustSections: (subjectId: string, delta: number) => void;
  onResetOverride: (subjectId: string) => void;
  onToggleJoint: (subjectId: string) => void;
  onUpdateCredits: (subjectId: string, credits: number) => void;
  onUpdateRoomType: (subjectId: string, roomType: string) => void;
  onUpdateTeacherCapacity: (department: string, patch: Partial<TeacherCapacity>) => void;
  onAddTeacher: (profile: Omit<TeacherProfile, 'id'>) => void;
  onUpdateTeacher: (teacherId: string, patch: Partial<Omit<TeacherProfile, 'id'>>) => void;
  onRemoveTeacher: (teacherId: string) => void;
  onUpdateRoomCapacity: (roomType: string, count: number) => void;
}

const ROOM_TYPE_OPTIONS = ['일반교실', '과학실험실', '컴퓨터실', '어학실', '음악·미술실'];

export const SectionAndTeacherTab: React.FC<SectionAndTeacherTabProps> = ({
  analysis,
  activeScenario,
  config,
  subjects,
  teachers,
  snapshots,
  compareSnapshotId,
  compareAnalysis,
  onSelectCompareSnapshot,
  onAdjustSections,
  onResetOverride,
  onToggleJoint,
  onUpdateCredits,
  onUpdateRoomType,
  onUpdateTeacherCapacity,
  onAddTeacher,
  onUpdateTeacher,
  onRemoveTeacher,
  onUpdateRoomCapacity,
}) => {
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [onlySmallClass, setOnlySmallClass] = useState(false);
  const [rightPanelMode, setRightPanelMode] = useState<'dept' | 'teachers' | 'rooms'>('teachers');

  // 개별 교사 추가 폼 상태
  const [newTeacherName, setNewTeacherName] = useState('');
  const [newTeacherDept, setNewTeacherDept] = useState('과학');
  const [newTeacherMaxHours, setNewTeacherMaxHours] = useState(16);
  const [teacherDeptFilter, setTeacherDeptFilter] = useState<string>('ALL');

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

  const workloadByTeacherId = useMemo(() => {
    return new Map(
      activeScenario.verification.teacherWorkloads.map((w) => [w.teacherId, w])
    );
  }, [activeScenario.verification.teacherWorkloads]);

  const filteredTeachers = useMemo(() => {
    return teachers.filter(
      (t) => teacherDeptFilter === 'ALL' || t.department === teacherDeptFilter
    );
  }, [teacherDeptFilter, teachers]);

  const roomCapacities = config.roomCapacities ?? DEFAULT_ROOM_CAPACITIES;

  const handleCreateTeacher = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTeacherName.trim();
    if (!trimmed) return;
    const defaultSubjIds = subjects
      .filter((s) => s.department === newTeacherDept)
      .slice(0, 2)
      .map((s) => s.id);
    onAddTeacher({
      name: trimmed,
      department: newTeacherDept,
      subjectIds: defaultSubjIds,
      maxHours: Math.max(4, Math.min(24, newTeacherMaxHours)),
    });
    setNewTeacherName('');
  };

  const toggleTeacherSubject = (teacher: TeacherProfile, subjectId: string) => {
    const has = teacher.subjectIds.includes(subjectId);
    const nextIds = has
      ? teacher.subjectIds.filter((id) => id !== subjectId)
      : [...teacher.subjectIds, subjectId];
    onUpdateTeacher(teacher.id, { subjectIds: nextIds });
  };

  const toggleTeacherUnavailableBlock = (teacher: TeacherProfile, blockIndex: number) => {
    const curr = teacher.unavailableBlocks ?? [];
    const next = curr.includes(blockIndex)
      ? curr.filter((b) => b !== blockIndex)
      : [...curr, blockIndex].sort((a, b) => a - b);
    onUpdateTeacher(teacher.id, { unavailableBlocks: next });
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Left: Subject Sections Table */}
        <section className="xl:col-span-7 rounded-2xl border border-slate-200/80 bg-white shadow-xs overflow-hidden flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                과목별 수요·분반·학점·특별실 관리
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                상한 {config.maxClassSize}명 기준 권장 분반 자동 산출 · 소인수{' '}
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
            className="table-scroll-region max-h-[600px]"
          >
            <table className="w-full border-separate border-spacing-0 text-left text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500">
                  <th scope="col" className="border-b border-slate-200 px-3 py-2.5 font-semibold">
                    교과
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-2.5 py-2.5 font-semibold">
                    과목명
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-2 py-2.5 font-semibold text-center">
                    학점
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-2 py-2.5 font-semibold text-center">
                    교실유형
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-2.5 py-2.5 font-semibold text-right">
                    신청
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-2.5 py-2.5 font-semibold text-center">
                    분반 수
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-2.5 py-2.5 font-semibold text-right">
                    평균/시수
                  </th>
                  <th scope="col" className="border-b border-slate-200 px-3 py-2.5 font-semibold text-center">
                    개설 구분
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
                      <td className="px-3 py-2.5">
                        <span className="inline-flex rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                          {item.subject.department}
                        </span>
                      </td>
                      <th scope="row" className="px-2.5 py-2.5 font-semibold text-slate-900">
                        <div className="flex flex-col">
                          <span className={item.isJointCurriculum ? 'line-through text-slate-400' : ''}>
                            {item.subject.name}
                          </span>
                          <span className="text-[10px] font-normal text-slate-400">
                            {item.subject.category}
                          </span>
                        </div>
                      </th>
                      <td className="px-2 py-2.5 text-center">
                        <select
                          aria-label={`${item.subject.name} 학점`}
                          value={item.subject.credits}
                          onChange={(e) =>
                            onUpdateCredits(item.subject.id, Number(e.target.value))
                          }
                          className="rounded border border-slate-200 bg-white px-1 py-0.5 text-xs tabular-nums text-slate-700"
                        >
                          {[2, 3, 4, 5].map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2.5 text-center">
                        <select
                          aria-label={`${item.subject.name} 필요 교실 유형`}
                          value={item.subject.requiredRoomType ?? '일반교실'}
                          onChange={(e) => onUpdateRoomType(item.subject.id, e.target.value)}
                          className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-700"
                        >
                          {ROOM_TYPE_OPTIONS.map((rt) => (
                            <option key={rt} value={rt}>
                              {rt}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                        <div className="inline-flex items-center justify-end gap-0.5">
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
                      <td className="px-2.5 py-2.5 text-center">
                        <div className="inline-flex items-center gap-0.5">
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
                            className={`w-8 text-center font-bold tabular-nums ${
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
                      <td className="px-2.5 py-2.5 text-right tabular-nums">
                        <div className="flex flex-col items-end">
                          {item.effectiveSections > 0 ? (
                            <span
                              className={
                                isCrowded ? 'font-bold text-rose-600' : 'font-medium text-slate-700'
                              }
                            >
                              {item.avgClassSize}명
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                          <span className="text-[10px] text-slate-400">{item.requiredHours}h</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <div className="inline-flex flex-col items-center gap-1">
                          {item.isSmallClass && !item.isJointCurriculum && (
                            <span className="rounded-full bg-amber-100 px-1.5 py-0.2 text-[10px] font-semibold text-amber-800">
                              소인수
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => onToggleJoint(item.subject.id)}
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition cursor-pointer whitespace-nowrap ${
                              item.isJointCurriculum
                                ? 'border-indigo-300 bg-indigo-600 text-white hover:bg-indigo-700'
                                : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700'
                            }`}
                          >
                            {item.isJointCurriculum ? '공동교육' : '정규 개설'}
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

        {/* Right Column: Mode Switcher (개별 교사 매핑 / 교과별 시수 / 교실·특별실) */}
        <section className="xl:col-span-5 rounded-2xl border border-slate-200/80 bg-white shadow-xs p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setRightPanelMode('teachers')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition cursor-pointer ${
                  rightPanelMode === 'teachers'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserCheck className="h-3.5 w-3.5" />
                개별 교사 매핑 ({teachers.length})
              </button>
              <button
                type="button"
                onClick={() => setRightPanelMode('dept')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition cursor-pointer ${
                  rightPanelMode === 'dept'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                교과 시수
              </button>
              <button
                type="button"
                onClick={() => setRightPanelMode('rooms')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition cursor-pointer ${
                  rightPanelMode === 'rooms'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <DoorOpen className="h-3.5 w-3.5" />
                특별실 ({roomCapacities.length})
              </button>
            </div>

            {analysis.totalShortageHours > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700">
                <AlertTriangle className="h-3 w-3" />
                교과 -{analysis.totalShortageHours}h 부족
              </span>
            ) : (
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                시수 충당 가능
              </span>
            )}
          </div>

          {/* Mode A: 개별 교사별 담당 과목 매핑 관리 */}
          {rightPanelMode === 'teachers' && (
            <div className="space-y-3 flex-1 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <p className="text-slate-500">
                  교사별 담당 가능 과목을 클릭해 매핑하면 동일 교사의 동시수업 충돌을 정밀 검증합니다.
                </p>
                <select
                  aria-label="교사 교과 필터"
                  value={teacherDeptFilter}
                  onChange={(e) => setTeacherDeptFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700"
                >
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d === 'ALL' ? '전체 교과' : d}
                    </option>
                  ))}
                </select>
              </div>

              {/* Add Individual Teacher Form */}
              <form
                onSubmit={handleCreateTeacher}
                className="flex flex-wrap items-center gap-1.5 rounded-xl border border-indigo-100 bg-indigo-50/40 p-2.5 text-xs"
              >
                <input
                  type="text"
                  value={newTeacherName}
                  onChange={(e) => setNewTeacherName(e.target.value)}
                  placeholder="교사명 (예: 김물리)"
                  aria-label="새 교사명"
                  className="w-28 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs focus:border-indigo-500 focus:outline-none"
                />
                <select
                  value={newTeacherDept}
                  onChange={(e) => setNewTeacherDept(e.target.value)}
                  aria-label="새 교사 교과"
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                >
                  {departments
                    .filter((d) => d !== 'ALL')
                    .map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                </select>
                <input
                  type="number"
                  min={4}
                  max={24}
                  value={newTeacherMaxHours}
                  onChange={(e) => setNewTeacherMaxHours(Number(e.target.value) || 16)}
                  aria-label="새 교사 최대 시수"
                  className="w-14 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center text-xs tabular-nums"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  추가
                </button>
              </form>

              {/* Individual Teacher Cards */}
              <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                {filteredTeachers.map((teacher) => {
                  const wl = workloadByTeacherId.get(teacher.id);
                  const assignedHours = wl?.assignedHours ?? 0;
                  const otherHours = teacher.otherGradeHours ?? 0;
                  const totalHours = assignedHours + otherHours;
                  const isOverHours = totalHours > teacher.maxHours;
                  const unavailBlocks = teacher.unavailableBlocks ?? [];
                  const deptSubjects = subjects.filter((s) => s.department === teacher.department);
                  const candidateSubjects =
                    deptSubjects.length > 0 ? deptSubjects : subjects;

                  return (
                    <div
                      key={teacher.id}
                      className={`rounded-xl border p-3 text-xs ${
                        isOverHours
                          ? 'border-rose-200 bg-rose-50/40'
                          : 'border-slate-200/80 bg-slate-50/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono text-[10px] font-bold text-slate-400">
                            {teacher.id}
                          </span>
                          <span className="font-bold text-slate-900 truncate">
                            {teacher.name}
                          </span>
                          <span className="rounded bg-white border border-slate-200 px-1.5 py-0.2 text-[10px] font-medium text-slate-600">
                            {teacher.department}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 tabular-nums">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              isOverHours
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-indigo-50 text-indigo-700'
                            }`}
                            title={
                              otherHours > 0
                                ? `현재 선택 ${assignedHours}h + 타학년 ${otherHours}h = 총 ${totalHours}h / 최대 ${teacher.maxHours}h`
                                : `현재 선택 ${assignedHours}h / 최대 ${teacher.maxHours}h`
                            }
                          >
                            {otherHours > 0
                              ? `${assignedHours}+${otherHours}h / ${teacher.maxHours}h`
                              : `배정 ${assignedHours}h / ${teacher.maxHours}h`}
                          </span>
                          <input
                            type="number"
                            min={4}
                            max={24}
                            value={teacher.maxHours}
                            onChange={(e) =>
                              onUpdateTeacher(teacher.id, {
                                maxHours: Math.max(4, Number(e.target.value) || 16),
                              })
                            }
                            aria-label={`${teacher.name} 최대 시수`}
                            className="w-11 rounded border border-slate-200 bg-white px-1 py-0.5 text-center text-[11px] font-semibold"
                          />
                          <button
                            type="button"
                            onClick={() => onRemoveTeacher(teacher.id)}
                            aria-label={`${teacher.name} 삭제`}
                            className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Subject Mapping Toggle Pills */}
                      <div className="mt-2 flex flex-wrap gap-1">
                        {candidateSubjects.map((subj) => {
                          const assigned = teacher.subjectIds.includes(subj.id);
                          return (
                            <button
                              key={subj.id}
                              type="button"
                              onClick={() => toggleTeacherSubject(teacher, subj.id)}
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                                assigned
                                  ? 'border-indigo-500 bg-indigo-600 text-white'
                                  : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-300'
                              }`}
                            >
                              {subj.name}
                            </button>
                          );
                        })}
                      </div>

                      {/* Unavailable Blocks Toggle Pills (순회·시간강사·타학년 고정시수 반영) */}
                      <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-slate-200/70 pt-2">
                        <span className="text-[10px] font-semibold text-slate-500 mr-1">
                          불가 블록:
                        </span>
                        {Array.from({ length: config.blockCount }, (_, b) => {
                          const isBlocked = unavailBlocks.includes(b);
                          return (
                            <button
                              key={b}
                              type="button"
                              onClick={() => toggleTeacherUnavailableBlock(teacher, b)}
                              aria-pressed={isBlocked}
                              title={`${teacher.name} ${getBlockLabel(b)}블록 배정 불가 토글`}
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-bold transition cursor-pointer ${
                                isBlocked
                                  ? 'border-rose-500 bg-rose-600 text-white'
                                  : 'border-slate-200 bg-white text-slate-500 hover:border-rose-300'
                              }`}
                            >
                              {getBlockLabel(b)}
                              {isBlocked ? ' 불가' : ''}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Mode B: 교과별 교원 시수 과부족 SVG 차트 */}
          {rightPanelMode === 'dept' && (
            <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
              <p className="text-xs text-slate-500">
                개설 필요 시수(파랑/빨강) vs 가용 시수(점선) · 개별 교사 추가/삭제 시 자동 연동됩니다.
              </p>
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
          )}

          {/* Mode C: 특별실 및 이동교실 수용 실수 설정 */}
          {rightPanelMode === 'rooms' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500 leading-relaxed">
                동일 이동수업 블록에서 동시에 사용할 수 있는 특별실·일반 이동교실 수를 설정합니다.
                블록당 배정 분반이 실수를 초과하면 탭 3에서 즉시 경고하고 솔버가 자동 분산합니다.
              </p>
              <div className="space-y-2.5">
                {roomCapacities.map((room) => (
                  <div
                    key={room.roomType}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-900">{room.roomType}</span>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        블록당 최대 {room.count}개 분반 동시 수업 가능
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onUpdateRoomCapacity(room.roomType, room.count - 1)}
                        className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                        aria-label={`${room.roomType} 실수 감소`}
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-10 text-center font-bold tabular-nums text-indigo-700">
                        {room.count}실
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateRoomCapacity(room.roomType, room.count + 1)}
                        className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 cursor-pointer"
                        aria-label={`${room.roomType} 실수 증가`}
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Multi-Round Snapshot Trend Analysis & Small-Class Boundary Alerts */}
      <TrendAnalysisSection
        currentAnalysis={analysis}
        currentConfig={config}
        snapshots={snapshots}
        compareSnapshotId={compareSnapshotId}
      />
    </div>
  );
};
