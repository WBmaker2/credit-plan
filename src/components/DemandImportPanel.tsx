import React, { useRef, useState } from 'react';
import {
  Database,
  Download,
  FileSpreadsheet,
  Lock,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AnonymizedStudent,
  DemandSnapshot,
  LocalStudentMap,
  SubjectMeta,
  TeacherCapacity,
} from '../types/creditPlan';
import {
  buildSampleDemandCsvString,
  buildSampleTeacherCsvString,
  generateRealisticSampleDataset,
} from '../services/privacy/studentAnonymizer';
import { triggerFileDownload } from '../services/export/blockCsvExporter';

interface DemandImportPanelProps {
  studentCount: number;
  subjectCount: number;
  dataSourceLabel: string;
  anonymizedStudents: AnonymizedStudent[];
  localStudentMap: LocalStudentMap;
  teacherCapacities: TeacherCapacity[];
  subjects: SubjectMeta[];
  snapshots: DemandSnapshot[];
  onImportDemandCsv: (csvText: string, filename: string) => void;
  onImportTeacherCsv: (csvText: string, filename: string) => void;
  onLoadSample: (studentCount: number, seed: number, label?: string) => void;
  onSaveSnapshot: (label: string) => Promise<void>;
  onLoadSnapshot: (id: string) => void;
  onDeleteSnapshot: (id: string) => Promise<void>;
  onClose?: () => void;
}

export const DemandImportPanel: React.FC<DemandImportPanelProps> = ({
  studentCount,
  subjectCount,
  dataSourceLabel,
  anonymizedStudents,
  localStudentMap,
  teacherCapacities,
  snapshots,
  onImportDemandCsv,
  onImportTeacherCsv,
  onLoadSample,
  onSaveSnapshot,
  onLoadSnapshot,
  onDeleteSnapshot,
  onClose,
}) => {
  const demandInputRef = useRef<HTMLInputElement>(null);
  const teacherInputRef = useRef<HTMLInputElement>(null);
  const [snapshotLabel, setSnapshotLabel] = useState(`${snapshots.length + 1}차 수요조사`);
  const [isDraggingCsv, setIsDraggingCsv] = useState(false);

  const readFileText = (file: File, handler: (text: string, name: string) => void) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handler(reader.result, file.name);
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleDemandFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) readFileText(file, onImportDemandCsv);
    e.target.value = '';
  };

  const handleTeacherFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) readFileText(file, onImportTeacherCsv);
    e.target.value = '';
  };

  const handleDropDemand = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingCsv(false);
    const file = e.dataTransfer.files?.[0];
    if (file) readFileText(file, onImportDemandCsv);
  };

  const downloadDemandTemplate = () => {
    const sample = generateRealisticSampleDataset(30, 20260302);
    const csv = buildSampleDemandCsvString(sample.rawRows, sample.subjects);
    triggerFileDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      '선택과목_수요조사_샘플템플릿.csv'
    );
  };

  const downloadTeacherTemplate = () => {
    const csv = buildSampleTeacherCsvString(teacherCapacities);
    triggerFileDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      '교과별_교원시수표_템플릿.csv'
    );
  };

  const previewEntries = anonymizedStudents.slice(0, 4).map((st) => ({
    anonId: st.anonId,
    local: localStudentMap.get(st.anonId),
    choices: st.choices.join(', '),
  }));

  return (
    <div className="space-y-6">
      {/* Zero-PII Gate Banner */}
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-lg bg-emerald-100 p-2 text-emerald-700">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="flex-1 text-sm">
            <p className="font-semibold text-emerald-950">
              Zero-PII 로컬 익명화 게이트 활성화됨
            </p>
            <p className="mt-1 text-emerald-800 leading-relaxed">
              CSV 업로드 직후 <span className="font-medium">학번·성명</span>은 브라우저 로컬
              메모리(<code className="rounded bg-emerald-100 px-1 py-0.5 text-xs">LocalStudentMap</code>)에만
              격리 보관됩니다. Gemini API 호출 시에는 오직{' '}
              <code className="rounded bg-emerald-100 px-1 py-0.5 text-xs">S001~S{String(studentCount).padStart(3, '0')}</code>{' '}
              익명 코드와 과목 코드만 전송됩니다.
            </p>
          </div>
        </div>
      </div>

      {/* Upload Dropzone & Teacher CSV */}
      <div className="grid gap-4 md:grid-cols-2">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingCsv(true);
          }}
          onDragLeave={() => setIsDraggingCsv(false)}
          onDrop={handleDropDemand}
          className={`rounded-xl border-2 border-dashed p-5 transition-colors ${
            isDraggingCsv
              ? 'border-indigo-500 bg-indigo-50/70'
              : 'border-slate-300 bg-slate-50/60 hover:border-indigo-400'
          }`}
        >
          <div className="flex items-center gap-2 text-slate-900 font-semibold">
            <FileSpreadsheet className="h-5 w-5 text-indigo-600" />
            <span>1. 선택과목 수요조사 CSV</span>
          </div>
          <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
            리로스쿨·나이스·구글폼 CSV 지원 (예:{' '}
            <code className="text-slate-800">학번,성명,선택1,선택2,선택3</code> 또는 과목별 O/1
            매트릭스)
          </p>
          <input
            ref={demandInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleDemandFileChange}
            className="hidden"
          />
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => demandInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              수요조사 CSV 열기
            </button>
            <button
              type="button"
              onClick={downloadDemandTemplate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              샘플 CSV 양식
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-slate-900 font-semibold">
            <Database className="h-5 w-5 text-slate-700" />
            <span>2. 교과별 교원 시수표 CSV (선택)</span>
          </div>
          <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
            컬럼 형식: <code className="text-slate-800">교과,교사수,기준시수,비고</code>
            <br />
            미업로드 시에도 탭 1에서 교과별 교사 수·기준 시수를 직접 수정할 수 있습니다.
          </p>
          <input
            ref={teacherInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleTeacherFileChange}
            className="hidden"
          />
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => teacherInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              교원 시수표 CSV 열기
            </button>
            <button
              type="button"
              onClick={downloadTeacherTemplate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              교원표 양식
            </button>
          </div>
        </div>
      </div>

      {/* Quick Mock Presets */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-slate-800">
              실사용 시뮬레이션 모의 데이터 프리셋
            </p>
            <p className="text-xs text-slate-500">
              현재 활성 데이터: <span className="font-medium text-slate-800">{dataSourceLabel}</span>{' '}
              ({studentCount}명 · {subjectCount}과목)
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                onLoadSample(300, 20260302, '1차 모의 수요조사 (300명 × 18과목 택3)');
                onClose?.();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              300명 1차 수요조사
            </button>
            <button
              type="button"
              onClick={() => {
                onLoadSample(320, 20260515, '2차 변동 수요조사 (320명 × 18과목 택3)');
                onClose?.();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              320명 2차 수요조사
            </button>
          </div>
        </div>
      </div>

      {/* Zero-PII Split Preview */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          <Lock className="h-3.5 w-3.5 text-emerald-600" />
          <span>익명화 게이트 분리 미리보기 (상위 4명)</span>
        </div>
        <div className="mt-2.5 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-1.5 pr-3 font-medium">로컬 메모리 전용 (미전송)</th>
                <th className="py-1.5 pr-3 font-medium">API·엔진 전달 익명 코드</th>
                <th className="py-1.5 font-medium">선택 과목 코드</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {previewEntries.map((row) => (
                <tr key={row.anonId}>
                  <td className="py-1.5 pr-3 text-slate-500 tabular-nums">
                    {row.local ? `${row.local.studentId} · ${row.local.name}` : '-'}
                  </td>
                  <td className="py-1.5 pr-3 font-mono font-semibold text-emerald-700">
                    {row.anonId}
                  </td>
                  <td className="py-1.5 font-mono text-slate-700">{row.choices}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* IndexedDB Snapshots (1~3차 비교 보관) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              1~3차 수요조사 비교 스냅샷 (IndexedDB)
            </h2>
            <p className="text-xs text-slate-500">
              차수별 수요조사 결과를 저장해 두면 탭 1에서 과목별 인원 증감을 비교할 수 있습니다.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void onSaveSnapshot(snapshotLabel).then(() =>
                setSnapshotLabel(`${snapshots.length + 2}차 수요조사`)
              );
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={snapshotLabel}
              onChange={(e) => setSnapshotLabel(e.target.value)}
              placeholder="예: 1차 수요조사"
              aria-label="스냅샷 이름"
              className="w-36 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              현재 상태 저장
            </button>
          </form>
        </div>

        {snapshots.length > 0 ? (
          <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
            {snapshots.map((snap) => (
              <li
                key={snap.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900">{snap.label}</span>
                  <span className="ml-2 text-slate-500 tabular-nums">
                    {snap.studentCount}명 · {snap.subjects.length}과목 ·{' '}
                    {new Date(snap.createdAt).toLocaleString('ko-KR', {
                      month: 'numeric',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onLoadSnapshot(snap.id);
                      onClose?.();
                    }}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    불러오기
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteSnapshot(snap.id)}
                    aria-label={`${snap.label} 삭제`}
                    className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-xs text-slate-400">
            아직 저장된 스냅샷이 없습니다. 위 버튼으로 현재 수요조사 데이터를 저장해 보세요.
          </p>
        )}
      </div>
    </div>
  );
};
