import JSZip from 'jszip';
import type {
  AnonymizedStudent,
  BlockScenario,
  LocalStudentMap,
  SimulationConfig,
  StudentChoiceChangeLog,
  SubjectMeta,
  TeacherProfile,
} from '../../types/creditPlan';
import { getBlockLabel } from '../../types/creditPlan';
import { suggestConflictResolutions } from '../analyzer/conflictAdvisor';
import { buildStudentBlockAssignmentCsv } from './blockCsvExporter';

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function sanitizeFileSegment(name: string): string {
  return name.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'item';
}

/**
 * 교사별 담당 분반·이동수업 블록 시간표 요약 UTF-8 BOM CSV 생성
 */
export function buildTeacherTimetableCsv(params: {
  scenario: BlockScenario;
  subjects: SubjectMeta[];
  teachers: TeacherProfile[];
  blockCount: number;
}): string {
  const { scenario, subjects, teachers, blockCount } = params;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const ver = scenario.verification;

  const blockHeaders = Array.from({ length: blockCount }, (_, b) => `${getBlockLabel(b)}블록`);
  const header = [
    '교사ID',
    '교사명',
    '교과',
    ...blockHeaders,
    '담당 분반 수',
    '배정 시수',
    '최대 시수',
    '시수 여유/부족',
    '동시수업 위반',
  ];

  // teacherId -> blockIndex -> section descriptions[]
  const scheduleByTeacher = new Map<string, Map<number, string[]>>();
  for (const t of teachers) {
    scheduleByTeacher.set(t.id, new Map());
  }

  for (const p of scenario.placements) {
    const resolvedTid = p.assignedTeacherId ?? ver.resolvedSectionTeachers[p.sectionId];
    if (!resolvedTid || !scheduleByTeacher.has(resolvedTid)) continue;
    const subjName = subjectMap.get(p.subjectId)?.name ?? p.subjectId;
    const load = ver.sectionLoads[p.sectionId] ?? 0;
    const byBlock = scheduleByTeacher.get(resolvedTid)!;
    const list = byBlock.get(p.blockIndex) ?? [];
    list.push(`${subjName}(${p.sectionIndex}반/${load}명)`);
    byBlock.set(p.blockIndex, list);
  }

  const workloadMap = new Map(ver.teacherWorkloads.map((w) => [w.teacherId, w]));
  const lines: string[] = [header.map(escapeCsvCell).join(',')];

  for (const t of teachers) {
    const byBlock = scheduleByTeacher.get(t.id) ?? new Map<number, string[]>();
    const wl = workloadMap.get(t.id);
    const blockCells: string[] = [];
    let conflictCount = 0;

    for (let b = 0; b < blockCount; b++) {
      const items = byBlock.get(b) ?? [];
      if (items.length > 1) conflictCount += items.length - 1;
      blockCells.push(items.length > 0 ? items.join(' + ') : '-');
    }

    const assignedSections = wl?.assignedSections ?? 0;
    const assignedHours = wl?.assignedHours ?? 0;
    const balance = t.maxHours - assignedHours;

    const row = [
      t.id,
      t.name,
      t.department,
      ...blockCells,
      String(assignedSections),
      `${assignedHours}시간`,
      `${t.maxHours}시간`,
      balance >= 0 ? `+${balance}시간` : `${balance}시간(초과)`,
      conflictCount > 0 ? `위반 ${conflictCount}건` : '정상',
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/**
 * 충돌 발생 학생별 1:1 What-If 대체과목 상담 대안표 UTF-8 BOM CSV 생성
 */
export function buildConflictCounselingCsv(params: {
  scenario: BlockScenario;
  subjects: SubjectMeta[];
  students: AnonymizedStudent[];
  localStudentMap: LocalStudentMap;
  blockCount: number;
  maxClassSize: number;
  includeRealIdentity?: boolean;
}): string {
  const {
    scenario,
    subjects,
    students,
    localStudentMap,
    blockCount,
    maxClassSize,
    includeRealIdentity = true,
  } = params;

  const studentMap = new Map(students.map((s) => [s.anonId, s]));
  const useReal = includeRealIdentity && localStudentMap.size > 0;

  const header = useReal
    ? ['학번', '성명', '익명코드', '희망 과목', '충돌 원인(미배정)', '추천 대안 1', '추천 대안 2', '공동교육과정 연계안']
    : ['익명코드', '희망 과목', '충돌 원인(미배정)', '추천 대안 1', '추천 대안 2', '공동교육과정 연계안'];

  const lines: string[] = [header.map(escapeCsvCell).join(',')];

  const conflicted = scenario.verification.studentAssignments.filter((a) => a.hasConflict);
  for (const assignment of conflicted) {
    const st = studentMap.get(assignment.anonId);
    if (!st) continue;
    const advice = suggestConflictResolutions({
      student: st,
      assignment,
      scenario,
      subjects,
      blockCount,
      maxClassSize,
    });
    const identity = localStudentMap.get(assignment.anonId);
    const sug1 = advice.suggestions[0]?.counselingNote ?? '-';
    const sug2 = advice.suggestions[1]?.counselingNote ?? '-';
    const jointOpt = advice.jointCurriculumOption ?? '-';

    const row = useReal
      ? [
          identity?.studentId ?? assignment.anonId,
          identity?.name ?? '(익명)',
          assignment.anonId,
          advice.chosenInSchoolNames.join(' / '),
          assignment.conflictReason ?? '-',
          sug1,
          sug2,
          jointOpt,
        ]
      : [
          assignment.anonId,
          advice.chosenInSchoolNames.join(' / '),
          assignment.conflictReason ?? '-',
          sug1,
          sug2,
          jointOpt,
        ];

    lines.push(row.map(escapeCsvCell).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export interface BuiltRosterZipResult {
  blob: Blob;
  uint8Array: Uint8Array;
  filename: string;
  sectionRosterCount: number;
}

/**
 * 이동수업 운영 패키지 일괄 ZIP 생성기
 * - 00_전체_학생별_블록배정표.csv
 * - 01_교사별_담당분반_블록시간표.csv
 * - 02_충돌학생_1대1_상담대안표.csv
 * - 분반별_출석부/{블록}_{과목명}_{분반}반_출석부.csv (전 분반 개별 출석부)
 */
export async function buildAttendanceRosterZip(params: {
  scenario: BlockScenario;
  subjects: SubjectMeta[];
  teachers: TeacherProfile[];
  students: AnonymizedStudent[];
  localStudentMap: LocalStudentMap;
  config: SimulationConfig;
  choiceChangeLogs?: StudentChoiceChangeLog[];
  includeRealIdentity?: boolean;
}): Promise<BuiltRosterZipResult> {
  const {
    scenario,
    subjects,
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
  const zip = new JSZip();

  // 1. 전체 학생별 블록 배정표
  const overallCsv = buildStudentBlockAssignmentCsv({
    scenario,
    subjects,
    localStudentMap,
    blockCount: config.blockCount,
    includeRealIdentity: useReal,
  });
  zip.file('00_전체_학생별_블록배정표.csv', overallCsv);

  // 2. 교사별 담당분반 블록 시간표
  const teacherCsv = buildTeacherTimetableCsv({
    scenario,
    subjects,
    teachers,
    blockCount: config.blockCount,
  });
  zip.file('01_교사별_담당분반_블록시간표.csv', teacherCsv);

  // 3. 충돌 학생 1:1 상담 대안표
  const counselingCsv = buildConflictCounselingCsv({
    scenario,
    subjects,
    students,
    localStudentMap,
    blockCount: config.blockCount,
    maxClassSize: config.maxClassSize,
    includeRealIdentity: useReal,
  });
  zip.file('02_충돌학생_1대1_상담대안표.csv', counselingCsv);

  // 3.5. 수강 정정 반영 이력 (있는 경우)
  if (choiceChangeLogs.length > 0) {
    const logHeader = useReal
      ? ['정정일시', '학번', '성명', '익명코드', '취소과목', '변경과목', '상담메모']
      : ['정정일시', '익명코드', '취소과목', '변경과목', '상담메모'];
    const logLines = [logHeader.map(escapeCsvCell).join(',')];
    for (const log of choiceChangeLogs) {
      const identity = localStudentMap.get(log.anonId);
      const row = useReal
        ? [
            log.timestamp,
            identity?.studentId ?? log.anonId,
            identity?.name ?? '(익명)',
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
      logLines.push(row.map(escapeCsvCell).join(','));
    }
    zip.file('03_수강정정_반영이력.csv', `\uFEFF${logLines.join('\r\n')}\r\n`);
  }

  // 4. 분반별 출석부 생성 (sectionId -> 학생 목록)
  const membersBySection = new Map<string, string[]>();
  for (const p of scenario.placements) {
    membersBySection.set(p.sectionId, []);
  }
  for (const assignment of scenario.verification.studentAssignments) {
    for (const slot of Object.values(assignment.blockAssignments)) {
      const arr = membersBySection.get(slot.sectionId);
      if (arr) arr.push(assignment.anonId);
    }
  }

  const rosterFolder = zip.folder('분반별_출석부');
  let sectionRosterCount = 0;

  const sortedPlacements = [...scenario.placements].sort(
    (a, b) => a.blockIndex - b.blockIndex || a.sectionId.localeCompare(b.sectionId)
  );

  for (const p of sortedPlacements) {
    const subj = subjectMap.get(p.subjectId);
    const subjName = subj?.name ?? p.subjectId;
    const blockLabel = getBlockLabel(p.blockIndex);
    const resolvedTid = p.assignedTeacherId ?? scenario.verification.resolvedSectionTeachers[p.sectionId];
    const teacherName = resolvedTid ? (teacherMap.get(resolvedTid)?.name ?? resolvedTid) : '미배정';
    const roomType = subj?.requiredRoomType ?? '일반교실';

    const anonIds = [...(membersBySection.get(p.sectionId) ?? [])];
    // 학번(또는 익명코드) 오름차순 정렬
    anonIds.sort((a, b) => {
      const idA = useReal ? (localStudentMap.get(a)?.studentId ?? a) : a;
      const idB = useReal ? (localStudentMap.get(b)?.studentId ?? b) : b;
      return idA.localeCompare(idB, 'ko', { numeric: true });
    });

    const metaRow = [
      `[${config.academicYear} ${config.schoolName}] ${blockLabel}블록 ${subjName} ${p.sectionIndex}반 출석부`,
      `담당교사: ${teacherName}`,
      `교실: ${roomType}`,
      `인원: ${anonIds.length}명`,
    ];

    const headerRow = useReal
      ? ['연번', '학번', '성명', '익명코드', '1주차', '2주차', '3주차', '4주차', '비고']
      : ['연번', '익명코드', '1주차', '2주차', '3주차', '4주차', '비고'];

    const rows: string[] = [
      metaRow.map(escapeCsvCell).join(','),
      headerRow.map(escapeCsvCell).join(','),
    ];

    anonIds.forEach((anonId, idx) => {
      const identity = localStudentMap.get(anonId);
      const r = useReal
        ? [
            String(idx + 1),
            identity?.studentId ?? anonId,
            identity?.name ?? '(익명)',
            anonId,
            '',
            '',
            '',
            '',
            '',
          ]
        : [String(idx + 1), anonId, '', '', '', '', ''];
      rows.push(r.map(escapeCsvCell).join(','));
    });

    const csvContent = `\uFEFF${rows.join('\r\n')}\r\n`;
    const fileName = `${blockLabel}블록_${sanitizeFileSegment(subjName)}_${p.sectionIndex}반_출석부.csv`;
    rosterFolder?.file(fileName, csvContent);
    sectionRosterCount += 1;
  }

  const uint8Array = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  const blob = new Blob([uint8Array as BlobPart], { type: 'application/zip' });
  const safeSchool = sanitizeFileSegment(config.schoolName);
  const idSuffix = useReal ? '실명재결합' : '익명코드';
  const filename = `${safeSchool}_이동수업_출석부및시간표패키지_${idSuffix}.zip`;

  return {
    blob,
    uint8Array,
    filename,
    sectionRosterCount,
  };
}
