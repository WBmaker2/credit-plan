import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  FileJson,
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
  CurriculumVersion,
  DemandSnapshot,
  LocalStudentMap,
  SubjectMeta,
  TeacherCapacity,
  TeacherProfile,
} from '../types/creditPlan';
import {
  buildSampleDemandCsvString,
  buildSampleTeacherCsvString,
  buildSampleTeacherProfilesCsvString,
  generateRealisticSampleDataset,
  inspectDemandCsvHeaders,
  type CsvColumnMapping,
  type CsvHeaderInspection,
} from '../services/privacy/studentAnonymizer';
import {
  readTextFileWithEncoding,
  type DetectedEncoding,
} from '../services/privacy/fileDecoder';
import { parseExcelToCsv } from '../services/export/excelWorkbookIo';
import { triggerFileDownload } from '../services/export/blockCsvExporter';

interface DemandImportPanelProps {
  studentCount: number;
  subjectCount: number;
  dataSourceLabel: string;
  anonymizedStudents: AnonymizedStudent[];
  localStudentMap: LocalStudentMap;
  teacherCapacities: TeacherCapacity[];
  teachers: TeacherProfile[];
  subjects: SubjectMeta[];
  snapshots: DemandSnapshot[];
  onImportDemandCsv: (
    csvText: string,
    filename: string,
    customMapping?: CsvColumnMapping,
    encoding?: string
  ) => void;
  onImportTeacherCsv: (csvText: string, filename: string) => void;
  onLoadSample: (
    studentCount: number,
    seed: number,
    label?: string,
    curriculumVersion?: CurriculumVersion
  ) => void;
  onExportProjectBundle: () => void;
  onImportProjectBundle: (jsonText: string, filename: string) => void;
  onSaveSnapshot: (label: string) => Promise<void>;
  onLoadSnapshot: (id: string) => void;
  onDeleteSnapshot: (id: string) => Promise<void>;
  onClose?: () => void;
}

interface PendingCsvImport {
  filename: string;
  csvText: string;
  encoding: DetectedEncoding | 'xlsx';
  inspection: CsvHeaderInspection;
  mapping: CsvColumnMapping;
  sourceFile?: File;
  sheetNames?: string[];
  selectedSheetName?: string;
}

export const DemandImportPanel: React.FC<DemandImportPanelProps> = ({
  studentCount,
  subjectCount,
  dataSourceLabel,
  anonymizedStudents,
  localStudentMap,
  teacherCapacities,
  teachers,
  subjects,
  snapshots,
  onImportDemandCsv,
  onImportTeacherCsv,
  onLoadSample,
  onExportProjectBundle,
  onImportProjectBundle,
  onSaveSnapshot,
  onLoadSnapshot,
  onDeleteSnapshot,
  onClose,
}) => {
  const demandInputRef = useRef<HTMLInputElement>(null);
  const teacherInputRef = useRef<HTMLInputElement>(null);
  const projectJsonInputRef = useRef<HTMLInputElement>(null);
  const [snapshotLabel, setSnapshotLabel] = useState(`${snapshots.length + 1}차 수요조사`);
  const [isDraggingCsv, setIsDraggingCsv] = useState(false);
  const [pendingCsv, setPendingCsv] = useState<PendingCsvImport | null>(null);

  const stageDemandFile = async (file: File, sheetName?: string) => {
    const isExcel = /\.xlsx$/i.test(file.name);
    if (isExcel) {
      const parsed = await parseExcelToCsv(file, sheetName);
      const inspection = inspectDemandCsvHeaders(parsed.csvText);
      setPendingCsv({
        filename: file.name,
        csvText: parsed.csvText,
        encoding: 'xlsx',
        inspection,
        mapping: {
          idHeader: inspection.suggestedMapping.idHeader ?? '',
          nameHeader: inspection.suggestedMapping.nameHeader ?? '',
          combinedChoicesHeader: inspection.suggestedMapping.combinedChoicesHeader ?? '',
          choiceColumns: [...(inspection.suggestedMapping.choiceColumns ?? [])],
        },
        sourceFile: file,
        sheetNames: parsed.sheetNames,
        selectedSheetName: parsed.selectedSheetName,
      });
      return;
    }

    const { text, encoding } = await readTextFileWithEncoding(file);
    const inspection = inspectDemandCsvHeaders(text);
    setPendingCsv({
      filename: file.name,
      csvText: text,
      encoding,
      inspection,
      mapping: {
        idHeader: inspection.suggestedMapping.idHeader ?? '',
        nameHeader: inspection.suggestedMapping.nameHeader ?? '',
        combinedChoicesHeader: inspection.suggestedMapping.combinedChoicesHeader ?? '',
        choiceColumns: [...(inspection.suggestedMapping.choiceColumns ?? [])],
      },
    });
  };

  const handleDemandFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void stageDemandFile(file);
    e.target.value = '';
  };

  const handleTeacherFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (/\.xlsx$/i.test(file.name)) {
        void parseExcelToCsv(file).then(({ csvText }) => {
          onImportTeacherCsv(csvText, file.name);
        });
      } else {
        void readTextFileWithEncoding(file).then(({ text }) => {
          onImportTeacherCsv(text, file.name);
        });
      }
    }
    e.target.value = '';
  };

  const handleProjectBundleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void readTextFileWithEncoding(file).then(({ text }) => {
        onImportProjectBundle(text, file.name);
        onClose?.();
      });
    }
    e.target.value = '';
  };

  const handleDropDemand = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingCsv(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void stageDemandFile(file);
  };

  const toggleChoiceColumn = (col: string) => {
    setPendingCsv((prev) => {
      if (!prev) return null;
      const curr = prev.mapping.choiceColumns ?? [];
      const next = curr.includes(col) ? curr.filter((c) => c !== col) : [...curr, col];
      return {
        ...prev,
        mapping: { ...prev.mapping, choiceColumns: next },
      };
    });
  };

  const confirmPendingDemandImport = () => {
    if (!pendingCsv) return;
    onImportDemandCsv(
      pendingCsv.csvText,
      pendingCsv.filename,
      pendingCsv.mapping,
      pendingCsv.encoding
    );
    setPendingCsv(null);
    onClose?.();
  };

  const downloadDemandTemplate = () => {
    const sample = generateRealisticSampleDataset(30, 20260302, '2022');
    const csv = buildSampleDemandCsvString(sample.rawRows, sample.subjects);
    triggerFileDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      '선택과목_수요조사_2022개정_템플릿.csv'
    );
  };

  const downloadTeacherTemplate = () => {
    const csv = buildSampleTeacherProfilesCsvString(teachers, subjects);
    triggerFileDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      '개별교사_담당과목매핑_템플릿.csv'
    );
  };

  const downloadDeptCapacityTemplate = () => {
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
              Zero-PII 로컬 익명화 게이트 · UTF-8 / EUC-KR 자동 감지
            </p>
            <p className="mt-1 text-emerald-800 leading-relaxed text-xs">
              나이스·리로스쿨·엑셀에서 내려받은 <code className="rounded bg-emerald-100 px-1">EUC-KR(CP949)</code> 및{' '}
              <code className="rounded bg-emerald-100 px-1">UTF-8</code> CSV를 한글 깨짐 없이 자동
              디코딩하며, <span className="font-medium">학번·성명</span>은 브라우저 로컬 메모리에만
              격리됩니다. (<code>물리1</code>→<code>물리학Ⅰ</code>, <code>확통</code>→<code>확률과 통계</code> 등 표기 흔들림 자동 통합)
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
            <span>1. 선택과목 수요조사 CSV / 엑셀(.xlsx)</span>
          </div>
          <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
            리로스쿨·나이스·구글시트 원본 <strong>.xlsx</strong> 및 CSV(UTF-8/EUC-KR) 자동 인식 ·
            업로드 시 시트 선택 및 컬럼 매핑 미리보기 후 확정할 수 있습니다.
          </p>
          <input
            ref={demandInputRef}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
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
              CSV / .xlsx 열기
            </button>
            <button
              type="button"
              onClick={downloadDemandTemplate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              2022개정 샘플 양식
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-slate-900 font-semibold">
            <Database className="h-5 w-5 text-slate-700" />
            <span>2. 개별 교사 / 교원 시수표 CSV · .xlsx</span>
          </div>
          <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
            <strong>개별 교사표</strong>(<code className="text-slate-800">교사명,교과,담당과목,최대시수</code>)
            또는 <strong>교과별 시수표</strong>(<code className="text-slate-800">교과,교사수,기준시수</code>) CSV·엑셀(.xlsx) 자동 판별.
          </p>
          <input
            ref={teacherInputRef}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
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
              교사/시수 열기
            </button>
            <button
              type="button"
              onClick={downloadTeacherTemplate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              개별교사 양식
            </button>
            <button
              type="button"
              onClick={downloadDeptCapacityTemplate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              교과표 양식
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Column Mapping Preview Step */}
      {pendingCsv && (
        <div className="rounded-xl border-2 border-indigo-300 bg-indigo-50/40 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-indigo-950">
                CSV 컬럼 매핑 미리보기 — {pendingCsv.filename}
              </h3>
              <p className="text-xs text-indigo-800">
                감지 형식: <strong className="uppercase">{pendingCsv.encoding}</strong> · 총{' '}
                <strong>{pendingCsv.inspection.rowCount}행</strong> · 자동 매핑을 확인하거나 조정한
                뒤 확정하세요.
              </p>
              {pendingCsv.sheetNames && pendingCsv.sheetNames.length > 1 && pendingCsv.sourceFile && (
                <label className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-indigo-900">
                  <span className="font-semibold">엑셀 시트 선택:</span>
                  <select
                    value={pendingCsv.selectedSheetName ?? pendingCsv.sheetNames[0]}
                    onChange={(e) => {
                      if (pendingCsv.sourceFile) {
                        void stageDemandFile(pendingCsv.sourceFile, e.target.value);
                      }
                    }}
                    className="rounded-md border border-indigo-300 bg-white px-2 py-0.5 text-xs font-semibold"
                  >
                    {pendingCsv.sheetNames.map((sn) => (
                      <option key={sn} value={sn}>
                        {sn}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPendingCsv(null)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                onClick={confirmPendingDemandImport}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                매핑 확정 및 불러오기
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 text-xs">
            <label className="block">
              <span className="block font-semibold text-slate-700 mb-1">학번 열 (로컬 격리)</span>
              <select
                value={pendingCsv.mapping.idHeader ?? ''}
                onChange={(e) =>
                  setPendingCsv((prev) =>
                    prev ? { ...prev, mapping: { ...prev.mapping, idHeader: e.target.value } } : null
                  )
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="">(자동 번호 부여)</option>
                {pendingCsv.inspection.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block font-semibold text-slate-700 mb-1">성명 열 (로컬 격리)</span>
              <select
                value={pendingCsv.mapping.nameHeader ?? ''}
                onChange={(e) =>
                  setPendingCsv((prev) =>
                    prev
                      ? { ...prev, mapping: { ...prev.mapping, nameHeader: e.target.value } }
                      : null
                  )
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="">(없음 / 익명)</option>
                {pendingCsv.inspection.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block font-semibold text-slate-700 mb-1">
                통합 선택과목 열 (쉼표 구분, 선택)
              </span>
              <select
                value={pendingCsv.mapping.combinedChoicesHeader ?? ''}
                onChange={(e) =>
                  setPendingCsv((prev) =>
                    prev
                      ? {
                          ...prev,
                          mapping: { ...prev.mapping, combinedChoicesHeader: e.target.value },
                        }
                      : null
                  )
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
              >
                <option value="">(개별 열 사용)</option>
                {pendingCsv.inspection.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="text-xs">
            <span className="block font-semibold text-slate-700 mb-1.5">
              선택과목 열 (선택1·선택2 또는 O/1 매트릭스 과목 열 체크)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {pendingCsv.inspection.headers
                .filter(
                  (h) =>
                    h !== pendingCsv.mapping.idHeader &&
                    h !== pendingCsv.mapping.nameHeader &&
                    h !== pendingCsv.mapping.combinedChoicesHeader
                )
                .map((h) => {
                  const checked = (pendingCsv.mapping.choiceColumns ?? []).includes(h);
                  return (
                    <button
                      key={h}
                      type="button"
                      onClick={() => toggleChoiceColumn(h)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                        checked
                          ? 'border-indigo-500 bg-indigo-600 text-white'
                          : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {h}
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Quick Mock Presets (2022 개정 / 2015 개정) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-slate-800">
              실사용 시뮬레이션 모의 데이터 프리셋 (2022 개정 기본 · 2015 개정 호환)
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
                onLoadSample(300, 20260302, '2022 개정 1차 수요조사 (300명 × 18과목 택3)', '2022');
                onClose?.();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              2022 개정 300명 (1차)
            </button>
            <button
              type="button"
              onClick={() => {
                onLoadSample(320, 20260515, '2022 개정 2차 변동조사 (320명 × 18과목 택3)', '2022');
                onClose?.();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              2022 개정 320명 (2차)
            </button>
            <button
              type="button"
              onClick={() => {
                onLoadSample(300, 20260302, '2015 개정 호환 샘플 (300명 × 18과목 택3)', '2015');
                onClose?.();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              2015 개정 프리셋 (300명)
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
                    {row.local ? `${row.local.studentId} · ${row.local.name}` : '(익명 스냅샷 모드)'}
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

      {/* Zero-PII Project Collaboration Bundle (.creditplan.json) */}
      <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/30 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              <FileJson className="h-4 w-4 text-indigo-600" />
              Zero-PII 협업 프로젝트 백업·공유 (<code>.creditplan.json</code>)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              학생 실명을 제외한 전체 작업(개별교사·특별실·핀 고정·3종 시나리오·심의 소견)을
              파일로 저장해 교육과정부장↔시간표 담당교사 간 공유할 수 있습니다.
            </p>
          </div>
          <input
            ref={projectJsonInputRef}
            type="file"
            accept=".json,.creditplan.json,application/json"
            onChange={handleProjectBundleFileChange}
            className="hidden"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportProjectBundle}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              프로젝트 내보내기
            </button>
            <button
              type="button"
              onClick={() => projectJsonInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              프로젝트 불러오기
            </button>
          </div>
        </div>
      </div>

      {/* IndexedDB Snapshots (1~3차 비교 보관) */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              1~3차 수요조사 비교 스냅샷 (IndexedDB · 익명 저장)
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
