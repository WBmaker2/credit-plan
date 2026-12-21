import React, { useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  FileDown,
  IdCard,
  Loader2,
  Printer,
  Search,
  X,
} from 'lucide-react';
import type {
  BlockScenario,
  LocalStudentMap,
  SimulationConfig,
  SubjectMeta,
  TeacherProfile,
} from '../types/creditPlan';
import { getBlockLabel } from '../types/creditPlan';
import { extractHomeroomCode } from '../services/export/studentCardsHwpxBuilder';

interface StudentTimetableCardsModalProps {
  isOpen: boolean;
  onClose: () => void;
  scenario: BlockScenario;
  subjects: SubjectMeta[];
  teachers: TeacherProfile[];
  localStudentMap: LocalStudentMap;
  config: SimulationConfig;
  isExportingCardsHwpx: boolean;
  onExportCardsHwpx: (homeroomFilter: string, includeRealIdentity: boolean) => Promise<void>;
}

export const StudentTimetableCardsModal: React.FC<StudentTimetableCardsModalProps> = ({
  isOpen,
  onClose,
  scenario,
  subjects,
  teachers,
  localStudentMap,
  config,
  isExportingCardsHwpx,
  onExportCardsHwpx,
}) => {
  const [homeroomFilter, setHomeroomFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showRealNames, setShowRealNames] = useState<boolean>(localStudentMap.size > 0);

  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);
  const teacherMap = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);
  const placementMap = useMemo(
    () => new Map(scenario.placements.map((p) => [p.sectionId, p])),
    [scenario.placements]
  );

  const homerooms = useMemo(() => {
    const set = new Set<string>();
    for (const st of scenario.verification.studentAssignments) {
      const id = localStudentMap.get(st.anonId);
      if (id?.studentId) {
        set.add(extractHomeroomCode(id.studentId));
      }
    }
    return ['ALL', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }))];
  }, [localStudentMap, scenario.verification.studentAssignments]);

  const filteredAssignments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const useReal = showRealNames && localStudentMap.size > 0;

    return scenario.verification.studentAssignments
      .filter((st) => {
        const id = localStudentMap.get(st.anonId);
        if (homeroomFilter !== 'ALL' && localStudentMap.size > 0) {
          if (extractHomeroomCode(id?.studentId) !== homeroomFilter) return false;
        }
        if (q) {
          const haystack = `${st.anonId} ${id?.studentId ?? ''} ${id?.name ?? ''}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ka = useReal ? (localStudentMap.get(a.anonId)?.studentId ?? a.anonId) : a.anonId;
        const kb = useReal ? (localStudentMap.get(b.anonId)?.studentId ?? b.anonId) : b.anonId;
        return ka.localeCompare(kb, 'ko', { numeric: true });
      });
  }, [homeroomFilter, localStudentMap, scenario.verification.studentAssignments, searchQuery, showRealNames]);

  if (!isOpen) return null;

  const handlePrintCards = () => {
    document.body.classList.add('printing-student-cards');
    const cleanup = () => {
      document.body.classList.remove('printing-student-cards');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    // 일부 브라우저에서 afterprint 미발생 대비 안전 정리
    window.setTimeout(cleanup, 1500);
  };

  const ver = scenario.verification;
  const useReal = showRealNames && localStudentMap.size > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-cards-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-6 student-cards-overlay"
    >
      <div className="flex max-h-[92dvh] w-full max-w-6xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden student-cards-shell">
        {/* Header & Action Bar (hidden when printing) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <IdCard className="h-4 w-4" />
            </div>
            <div>
              <h2 id="student-cards-modal-title" className="text-sm font-bold text-slate-900">
                학생 개인별 이동수업 배정표 카드 ({filteredAssignments.length}명)
              </h2>
              <p className="text-[11px] text-slate-500">
                A4 4분할 바로 인쇄(PDF) 또는 한컴 한글(<code>.hwpx</code> A4 2분할 절취선)로 일괄 내려받을 수 있습니다.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void onExportCardsHwpx(homeroomFilter, useReal)}
              disabled={isExportingCardsHwpx || filteredAssignments.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              {isExportingCardsHwpx ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileDown className="h-3.5 w-3.5" />
              )}
              배정표 .hwpx 저장 ({homeroomFilter === 'ALL' ? '전체' : homeroomFilter})
            </button>

            <button
              type="button"
              onClick={handlePrintCards}
              disabled={filteredAssignments.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              A4 4분할 인쇄 / PDF
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="창 닫기"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Filter Bar (hidden when printing) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-white px-5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {homerooms.length > 1 && (
              <label className="inline-flex items-center gap-1.5">
                <span className="font-semibold text-slate-600">원적 학급:</span>
                <select
                  aria-label="원적 학급 필터"
                  value={homeroomFilter}
                  onChange={(e) => setHomeroomFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800"
                >
                  {homerooms.map((hr) => (
                    <option key={hr} value={hr}>
                      {hr === 'ALL' ? '전체 학급' : hr}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="학번·성명·코드 검색..."
                className="w-48 rounded-lg border border-slate-200 pl-8 pr-2.5 py-1 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowRealNames((v) => !v)}
            disabled={localStudentMap.size === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
          >
            {useReal ? (
              <>
                <EyeOff className="h-3.5 w-3.5" /> 익명 코드로 전환
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" /> 로컬 실명 표시
              </>
            )}
          </button>
        </div>

        {/* Printable 4-up A4 Card Grid */}
        <div
          id="student-cards-print-area"
          className="flex-1 overflow-y-auto p-5 bg-slate-100/60"
        >
          {filteredAssignments.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-xs text-slate-500">
              조건에 해당하는 학생이 없습니다.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 student-cards-grid">
              {filteredAssignments.map((st) => {
                const identity = localStudentMap.get(st.anonId);
                let totalCredits = 0;

                return (
                  <article
                    key={st.anonId}
                    className="student-card rounded-xl border border-slate-300 bg-white p-3.5 shadow-2xs flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2">
                        <div>
                          <p className="text-[10px] font-semibold text-indigo-700">
                            {config.academicYear} {config.schoolName} {config.gradeLabel}
                          </p>
                          <h3 className="text-sm font-extrabold text-slate-900 mt-0.5">
                            {useReal && identity
                              ? `${identity.studentId} ${identity.name}`
                              : st.anonId}
                            {useReal && identity && (
                              <span className="ml-1.5 text-[11px] font-medium text-slate-500">
                                ({extractHomeroomCode(identity.studentId)})
                              </span>
                            )}
                          </h3>
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            st.hasConflict
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {st.hasConflict ? '정정 상담 필요' : '배정 확정'}
                        </span>
                      </div>

                      <table className="mt-2 w-full text-left text-[11px] border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                            <th className="py-1 px-1.5 font-semibold w-12">블록</th>
                            <th className="py-1 px-1.5 font-semibold">과목 (분반)</th>
                            <th className="py-1 px-1.5 font-semibold w-14">교사</th>
                            <th className="py-1 px-1.5 font-semibold w-20">교실</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {Array.from({ length: config.blockCount }, (_, b) => {
                            const slot = st.blockAssignments[b];
                            if (!slot) {
                              return (
                                <tr key={b} className="bg-amber-50/40 text-amber-900">
                                  <td className="py-1 px-1.5 font-bold">{getBlockLabel(b)}</td>
                                  <td className="py-1 px-1.5 font-medium">공강 (자율학습)</td>
                                  <td className="py-1 px-1.5 text-slate-500">-</td>
                                  <td className="py-1 px-1.5 font-medium">홈베이스</td>
                                </tr>
                              );
                            }
                            const subj = subjectMap.get(slot.subjectId);
                            const p = placementMap.get(slot.sectionId);
                            const secIdx = p?.sectionIndex ?? (slot.sectionId.split('-').pop() || '1');
                            const credits = subj?.credits ?? 3;
                            totalCredits += credits;
                            const tid = p?.assignedTeacherId ?? ver.resolvedSectionTeachers[slot.sectionId];
                            const tName = tid ? (teacherMap.get(tid)?.name ?? tid) : '-';
                            const room = subj?.requiredRoomType ?? '일반교실';

                            return (
                              <tr key={b}>
                                <td className="py-1 px-1.5 font-bold text-indigo-700">
                                  {getBlockLabel(b)}
                                </td>
                                <td className="py-1 px-1.5 font-semibold text-slate-900">
                                  {subj?.name ?? slot.subjectId}{' '}
                                  <span className="font-normal text-slate-500">
                                    ({secIdx}반·{credits}h)
                                  </span>
                                </td>
                                <td className="py-1 px-1.5 text-slate-700">{tName}</td>
                                <td className="py-1 px-1.5 text-slate-600">{room}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5 text-[10px] text-slate-500">
                      <span>교내 선택 합계 {totalCredits}학점</span>
                      <span>
                        {st.hasConflict ? `미배정: ${st.conflictReason}` : '학생 확인 서명: (인)'}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
