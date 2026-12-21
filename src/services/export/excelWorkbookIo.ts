import type { Row, Sheet } from 'write-excel-file/universal';
import type {
  AnonymizedStudent,
  BlockScenario,
  DemandAnalysisResult,
  LocalStudentMap,
  SimulationConfig,
  StudentChoiceChangeLog,
  SubjectMeta,
  TeacherCapacity,
  TeacherProfile,
} from '../../types/creditPlan';
import { getBlockLabel } from '../../types/creditPlan';
import { suggestConflictResolutions } from '../analyzer/conflictAdvisor';
import { deriveScenarioAnalysis } from '../analyzer/scenarioMetrics';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function cellToString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).trim();
}

export interface ParsedExcelSheetResult {
  csvText: string;
  sheetNames: string[];
  selectedSheetName: string;
  rowCount: number;
}

/**
 * .xlsx 파일(File | ArrayBuffer | Uint8Array)을 읽어 기존 CSV 파서/컬럼매핑 파이프라인과
 * 100% 호환되는 CSV 텍스트로 변환합니다. (브라우저·Node 공용)
 */
export async function parseExcelToCsv(
  input: File | ArrayBuffer | Uint8Array,
  sheetNameOrIndex?: string | number
): Promise<ParsedExcelSheetResult> {
  const normalizedInput: File | ArrayBuffer | Uint8Array =
    input instanceof Uint8Array
      ? input
      : input instanceof ArrayBuffer
        ? new Uint8Array(input)
        : input;

  const { default: readXlsxFile, readSheet } = await import('read-excel-file/universal');
  const sheets = await readXlsxFile(normalizedInput);
  const sheetNames = sheets.map((s) => s.sheet);

  let targetName = sheetNames[0] ?? 'Sheet1';
  let rows = sheets[0]?.data ?? [];

  if (typeof sheetNameOrIndex === 'string' && sheetNames.includes(sheetNameOrIndex)) {
    targetName = sheetNameOrIndex;
    rows = await readSheet(normalizedInput, sheetNameOrIndex);
  } else if (
    typeof sheetNameOrIndex === 'number' &&
    sheetNameOrIndex >= 0 &&
    sheetNameOrIndex < sheetNames.length
  ) {
    targetName = sheetNames[sheetNameOrIndex];
    rows = sheets[sheetNameOrIndex]?.data ?? [];
  }

  const nonEmptyRows = rows.filter((row) =>
    row.some((cell) => cellToString(cell).length > 0)
  );

  const csvLines = nonEmptyRows.map((row) =>
    row.map((cell) => escapeCsvCell(cellToString(cell))).join(',')
  );

  return {
    csvText: csvLines.join('\r\n'),
    sheetNames,
    selectedSheetName: targetName,
    rowCount: Math.max(0, nonEmptyRows.length - 1),
  };
}

export interface BuiltExcelWorkbookResult {
  blob: Blob;
  uint8Array: Uint8Array;
  filename: string;
  sheetNames: string[];
}

function makeHeaderRow(labels: string[]): Row {
  return labels.map((value) => ({
    type: String,
    value,
    fontWeight: 'bold' as const,
    backgroundColor: '#EEF2FF',
    color: '#1E1B4B',
    align: 'center' as const,
  }));
}

function makeTextRow(values: string[]): Row {
  return values.map((value) => ({
    type: String,
    value,
  }));
}

/**
 * 이동수업 편성 결과 6종 통합 .xlsx 워크북 생성기
 * - 시트 1: 전체학생배정표 (로컬 실명 재결합 지원)
 * - 시트 2: 이동수업블록편성
 * - 시트 3: 교사별시간표
 * - 시트 4: 교과시수및강사
 * - 시트 5: 충돌학생상담대안
 * - 시트 6: 수강정정이력
 */
export async function buildIntegratedExcelWorkbook(params: {
  analysis: DemandAnalysisResult;
  scenario: BlockScenario;
  subjects: SubjectMeta[];
  teacherCapacities: TeacherCapacity[];
  teachers: TeacherProfile[];
  students: AnonymizedStudent[];
  localStudentMap: LocalStudentMap;
  config: SimulationConfig;
  choiceChangeLogs?: StudentChoiceChangeLog[];
  includeRealIdentity?: boolean;
}): Promise<BuiltExcelWorkbookResult> {
  const {
    analysis,
    scenario,
    subjects,
    teacherCapacities,
    teachers,
    students,
    localStudentMap,
    config,
    choiceChangeLogs = [],
    includeRealIdentity = true,
  } = params;

  const useReal = includeRealIdentity && localStudentMap.size > 0;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const teacherMap = new Map(teachers.map((t) => [t.id, t]));
  const studentMap = new Map(students.map((s) => [s.anonId, s]));
  const placementMap = new Map(scenario.placements.map((p) => [p.sectionId, p]));
  const ver = scenario.verification;
  const scenarioAnalysis = deriveScenarioAnalysis(
    analysis,
    scenario,
    subjects,
    teacherCapacities
  );

  // Sheet 1: 전체학생배정표
  const blockLabels = Array.from({ length: config.blockCount }, (_, b) => `${getBlockLabel(b)}블록`);
  const s1Headers = useReal
    ? ['학번', '성명', '익명코드', ...blockLabels, '공강블록', '충돌여부', '미배정/사유']
    : ['익명코드', ...blockLabels, '공강블록', '충돌여부', '미배정/사유'];

  const s1Rows: Row[] = [makeHeaderRow(s1Headers)];
  for (const st of ver.studentAssignments) {
    const id = localStudentMap.get(st.anonId);
    const freeBlocks: string[] = [];
    const blockCells: string[] = [];

    for (let b = 0; b < config.blockCount; b++) {
      const slot = st.blockAssignments[b];
      if (!slot) {
        freeBlocks.push(`${getBlockLabel(b)}블록`);
        blockCells.push('공강(홈베이스)');
      } else {
        const subj = subjectMap.get(slot.subjectId);
        const p = placementMap.get(slot.sectionId);
        const secNo = p?.sectionIndex ?? (slot.sectionId.split('-').pop() || '1');
        const room = subj?.requiredRoomType ?? '일반교실';
        blockCells.push(`${subj?.name ?? slot.subjectId}(${secNo}반/${room})`);
      }
    }

    const rowVals = useReal
      ? [
          id?.studentId ?? st.anonId,
          id?.name ?? '(익명)',
          st.anonId,
          ...blockCells,
          freeBlocks.length > 0 ? freeBlocks.join(', ') : '-',
          st.hasConflict ? '충돌' : '정상',
          st.conflictReason ?? '-',
        ]
      : [
          st.anonId,
          ...blockCells,
          freeBlocks.length > 0 ? freeBlocks.join(', ') : '-',
          st.hasConflict ? '충돌' : '정상',
          st.conflictReason ?? '-',
        ];
    s1Rows.push(makeTextRow(rowVals));
  }

  // Sheet 2: 이동수업블록편성
  const s2Rows: Row[] = [
    makeHeaderRow([
      '블록',
      '교과',
      '과목명',
      '분반',
      '분반코드',
      '학점',
      '담당교사',
      '배정교실',
      '배정인원',
      '정원상한',
      '핀고정',
    ]),
  ];
  const sortedPlacements = [...scenario.placements].sort(
    (a, b) => a.blockIndex - b.blockIndex || a.sectionId.localeCompare(b.sectionId)
  );
  for (const p of sortedPlacements) {
    const subj = subjectMap.get(p.subjectId);
    const tid = p.assignedTeacherId ?? ver.resolvedSectionTeachers[p.sectionId];
    const tName = tid ? (teacherMap.get(tid)?.name ?? tid) : '미배정';
    const load = ver.sectionLoads[p.sectionId] ?? 0;
    s2Rows.push(
      makeTextRow([
        `${getBlockLabel(p.blockIndex)}블록`,
        subj?.department ?? '기타',
        subj?.name ?? p.subjectId,
        `${p.sectionIndex}반`,
        p.sectionId,
        `${subj?.credits ?? 3}학점`,
        tName,
        subj?.requiredRoomType ?? '일반교실',
        `${load}명`,
        `${config.maxClassSize}명`,
        p.locked ? '고정' : '유연',
      ])
    );
  }

  // Sheet 3: 교사별시간표
  const s3Rows: Row[] = [
    makeHeaderRow([
      '교사ID',
      '교사명',
      '교과',
      ...blockLabels,
      '현재선택시수',
      '타학년시수',
      '합산시수',
      '최대시수',
      '불가블록',
      '점검상태',
    ]),
  ];
  const scheduleByTeacher = new Map<string, Map<number, string[]>>();
  for (const t of teachers) scheduleByTeacher.set(t.id, new Map());
  for (const p of scenario.placements) {
    const tid = p.assignedTeacherId ?? ver.resolvedSectionTeachers[p.sectionId];
    if (!tid || !scheduleByTeacher.has(tid)) continue;
    const subjName = subjectMap.get(p.subjectId)?.name ?? p.subjectId;
    const load = ver.sectionLoads[p.sectionId] ?? 0;
    const byBlock = scheduleByTeacher.get(tid)!;
    const arr = byBlock.get(p.blockIndex) ?? [];
    arr.push(`${subjName}(${p.sectionIndex}반/${load}명)`);
    byBlock.set(p.blockIndex, arr);
  }
  const wlMap = new Map(ver.teacherWorkloads.map((w) => [w.teacherId, w]));
  for (const t of teachers) {
    const byBlock = scheduleByTeacher.get(t.id) ?? new Map<number, string[]>();
    const wl = wlMap.get(t.id);
    const assignedH = wl?.assignedHours ?? 0;
    const otherH = t.otherGradeHours ?? 0;
    const totalH = assignedH + otherH;
    const unavail = (t.unavailableBlocks ?? []).map((b) => `${getBlockLabel(b)}블록`);
    const issues: string[] = [];
    const blockCells: string[] = [];
    for (let b = 0; b < config.blockCount; b++) {
      const items = byBlock.get(b) ?? [];
      if (items.length > 1) issues.push(`${getBlockLabel(b)}동시수업`);
      if (items.length > 0 && t.unavailableBlocks?.includes(b)) {
        issues.push(`${getBlockLabel(b)}불가위반`);
      }
      blockCells.push(items.length > 0 ? items.join(' + ') : '-');
    }
    if (totalH > t.maxHours) issues.push(`시수초과(+${totalH - t.maxHours}h)`);
    s3Rows.push(
      makeTextRow([
        t.id,
        t.name,
        t.department,
        ...blockCells,
        `${assignedH}h`,
        `${otherH}h`,
        `${totalH}h`,
        `${t.maxHours}h`,
        unavail.length > 0 ? unavail.join(', ') : '-',
        issues.length > 0 ? issues.join(', ') : '정상',
      ])
    );
  }

  // Sheet 4: 교과시수및강사
  const s4Rows: Row[] = [
    makeHeaderRow([
      '교과',
      '교사수',
      '기준시수',
      '가용시수',
      '총분반',
      '필요시수',
      '시수과부족',
      '강사권고',
    ]),
  ];
  for (const d of scenarioAnalysis.departmentWorkloads) {
    s4Rows.push(
      makeTextRow([
        d.department,
        `${d.teacherCount}명`,
        `${d.standardHoursPerTeacher}h`,
        `${d.availableHours}h`,
        `${d.totalSections}분반`,
        `${d.requiredHours}h`,
        d.balanceHours >= 0 ? `+${d.balanceHours}h(여유)` : `${d.balanceHours}h(부족)`,
        d.shortageHours > 0 ? `약 ${d.recommendedInstructors}명` : '추가 소요 없음',
      ])
    );
  }

  // Sheet 5: 충돌학생상담대안
  const s5Headers = useReal
    ? ['학번', '성명', '익명코드', '희망과목', '충돌원인', '추천대안1', '추천대안2', '공동교육과정']
    : ['익명코드', '희망과목', '충돌원인', '추천대안1', '추천대안2', '공동교육과정'];
  const s5Rows: Row[] = [makeHeaderRow(s5Headers)];
  const conflicted = ver.studentAssignments.filter((a) => a.hasConflict);
  for (const st of conflicted) {
    const rawStudent = studentMap.get(st.anonId);
    if (!rawStudent) continue;
    const advice = suggestConflictResolutions({
      student: rawStudent,
      assignment: st,
      scenario,
      subjects,
      blockCount: config.blockCount,
      maxClassSize: config.maxClassSize,
    });
    const id = localStudentMap.get(st.anonId);
    const vals = useReal
      ? [
          id?.studentId ?? st.anonId,
          id?.name ?? '(익명)',
          st.anonId,
          advice.chosenInSchoolNames.join(' / '),
          st.conflictReason ?? '-',
          advice.suggestions[0]?.counselingNote ?? '-',
          advice.suggestions[1]?.counselingNote ?? '-',
          advice.jointCurriculumOption ?? '-',
        ]
      : [
          st.anonId,
          advice.chosenInSchoolNames.join(' / '),
          st.conflictReason ?? '-',
          advice.suggestions[0]?.counselingNote ?? '-',
          advice.suggestions[1]?.counselingNote ?? '-',
          advice.jointCurriculumOption ?? '-',
        ];
    s5Rows.push(makeTextRow(vals));
  }

  // Sheet 6: 수강정정이력
  const s6Headers = useReal
    ? ['정정일시', '학번', '성명', '익명코드', '취소과목', '변경과목', '상담메모']
    : ['정정일시', '익명코드', '취소과목', '변경과목', '상담메모'];
  const s6Rows: Row[] = [makeHeaderRow(s6Headers)];
  for (const log of choiceChangeLogs) {
    const id = localStudentMap.get(log.anonId);
    const vals = useReal
      ? [
          log.timestamp,
          id?.studentId ?? log.anonId,
          id?.name ?? '(익명)',
          log.anonId,
          log.droppedSubjectName,
          log.addedSubjectName,
          log.note,
        ]
      : [
          log.timestamp,
          log.anonId,
          log.droppedSubjectName,
          log.addedSubjectName,
          log.note,
        ];
    s6Rows.push(makeTextRow(vals));
  }

  const sheets: Sheet<ArrayBuffer>[] = [
    {
      sheet: '전체학생배정표',
      data: s1Rows,
      columns: s1Headers.map((h) => ({ width: h.includes('블록') ? 24 : 15 })),
    },
    {
      sheet: '이동수업블록편성',
      data: s2Rows,
      columns: [
        { width: 10 },
        { width: 12 },
        { width: 22 },
        { width: 10 },
        { width: 14 },
        { width: 10 },
        { width: 14 },
        { width: 14 },
        { width: 12 },
        { width: 12 },
        { width: 10 },
      ],
    },
    {
      sheet: '교사별시간표',
      data: s3Rows,
      columns: [
        { width: 10 },
        { width: 14 },
        { width: 12 },
        ...blockLabels.map(() => ({ width: 22 })),
        { width: 12 },
        { width: 12 },
        { width: 12 },
        { width: 12 },
        { width: 16 },
        { width: 20 },
      ],
    },
    {
      sheet: '교과시수및강사',
      data: s4Rows,
      columns: [
        { width: 14 },
        { width: 10 },
        { width: 10 },
        { width: 12 },
        { width: 10 },
        { width: 12 },
        { width: 18 },
        { width: 18 },
      ],
    },
    {
      sheet: '충돌학생상담대안',
      data: s5Rows,
      columns: s5Headers.map((h) => ({ width: h.includes('대안') || h.includes('공동') ? 38 : 16 })),
    },
    {
      sheet: '수강정정이력',
      data: s6Rows,
      columns: s6Headers.map((h) => ({ width: h.includes('메모') ? 38 : 16 })),
    },
  ];

  const { default: writeXlsxFile } = await import('write-excel-file/universal');
  const arrayBuffer = await writeXlsxFile(sheets).toArrayBuffer();
  const uint8Array = new Uint8Array(arrayBuffer);
  const blob = new Blob([uint8Array as BlobPart], { type: XLSX_MIME });
  const safeSchool = config.schoolName.replace(/[^\w가-힣-]/g, '') || 'CreditPlan';
  const suffix = useReal ? '실명재결합' : '익명코드';
  const filename = `${safeSchool}_고교학점제_통합편성패키지_${suffix}.xlsx`;

  return {
    blob,
    uint8Array,
    filename,
    sheetNames: sheets.map((s) => s.sheet ?? ''),
  };
}
