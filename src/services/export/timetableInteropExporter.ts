import type {
  BlockScenario,
  LocalStudentMap,
  SimulationConfig,
  SubjectMeta,
  TeacherProfile,
} from '../../types/creditPlan';
import { getBlockLabel } from '../../types/creditPlan';

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * 컴시간알리미(Comcigan) 이동수업 블록군 입력 연계용 정규 UTF-8 BOM CSV 생성기
 * - 블록군(A~F군) 단위로 개설 과목, 분반 코드, 주당 시수(학점), 담당 교사, 특별실, 수강 인원을 정리
 */
export function buildComciganBlockCsv(params: {
  scenario: BlockScenario;
  subjects: SubjectMeta[];
  teachers: TeacherProfile[];
  config: SimulationConfig;
}): string {
  const { scenario, subjects, teachers, config } = params;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const teacherMap = new Map(teachers.map((t) => [t.id, t]));
  const ver = scenario.verification;

  const header = [
    '이동수업군',
    '교과',
    '과목명',
    '분반',
    '분반코드',
    '주당시수(학점)',
    '담당교사',
    '배정교실유형',
    '수강인원',
    '고정여부',
    '대상학년',
  ];

  const sorted = [...scenario.placements].sort(
    (a, b) => a.blockIndex - b.blockIndex || a.sectionId.localeCompare(b.sectionId)
  );

  const lines: string[] = [header.map(escapeCsvCell).join(',')];

  for (const p of sorted) {
    const subj = subjectMap.get(p.subjectId);
    const resolvedTid = p.assignedTeacherId ?? ver.resolvedSectionTeachers[p.sectionId];
    const teacherName = resolvedTid ? (teacherMap.get(resolvedTid)?.name ?? resolvedTid) : '미배정';
    const load = ver.sectionLoads[p.sectionId] ?? 0;

    const row = [
      `${getBlockLabel(p.blockIndex)}군`,
      subj?.department ?? '기타',
      subj?.name ?? p.subjectId,
      `${p.sectionIndex}반`,
      p.sectionId,
      String(subj?.credits ?? 3),
      teacherName,
      subj?.requiredRoomType ?? '일반교실',
      String(load),
      p.locked ? '고정' : '유연',
      config.gradeLabel,
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/**
 * 나이스(NEIS) 고교학점제 이동수업 반 편성 일괄 등록 참고용 UTF-8 BOM CSV 생성기
 * - 학생 × 수강 과목 행 단위(Long Format)로 학년도, 블록군, 과목명, 분반, 학점, 담당교사, 학번, 성명 출력
 * - 실명 재결합은 로컬 메모리(LocalStudentMap)에서만 수행
 */
export function buildNeisElectiveUploadCsv(params: {
  scenario: BlockScenario;
  subjects: SubjectMeta[];
  teachers: TeacherProfile[];
  localStudentMap: LocalStudentMap;
  config: SimulationConfig;
  includeRealIdentity?: boolean;
}): string {
  const {
    scenario,
    subjects,
    teachers,
    localStudentMap,
    config,
    includeRealIdentity = true,
  } = params;

  const useReal = includeRealIdentity && localStudentMap.size > 0;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const teacherMap = new Map(teachers.map((t) => [t.id, t]));
  const placementMap = new Map(scenario.placements.map((p) => [p.sectionId, p]));
  const ver = scenario.verification;

  const header = useReal
    ? ['학년도', '대상학년', '이동수업블록', '교과', '과목명', '분반', '학점', '담당교사', '학번', '성명', '익명코드']
    : ['학년도', '대상학년', '이동수업블록', '교과', '과목명', '분반', '학점', '담당교사', '익명코드'];

  const lines: string[] = [header.map(escapeCsvCell).join(',')];

  for (const assignment of ver.studentAssignments) {
    const identity = localStudentMap.get(assignment.anonId);
    const entries = Object.entries(assignment.blockAssignments).sort(
      ([a], [b]) => Number(a) - Number(b)
    );

    for (const [blockStr, slot] of entries) {
      const b = Number(blockStr);
      const subj = subjectMap.get(slot.subjectId);
      const placement = placementMap.get(slot.sectionId);
      const resolvedTid =
        placement?.assignedTeacherId ?? ver.resolvedSectionTeachers[slot.sectionId];
      const teacherName = resolvedTid ? (teacherMap.get(resolvedTid)?.name ?? resolvedTid) : '미배정';
      const secNum = placement?.sectionIndex ?? (slot.sectionId.split('-').pop() || '1');

      const baseCols = [
        config.academicYear,
        config.gradeLabel,
        `${getBlockLabel(b)}블록`,
        subj?.department ?? '기타',
        subj?.name ?? slot.subjectId,
        `${secNum}반`,
        String(subj?.credits ?? 3),
        teacherName,
      ];

      const row = useReal
        ? [
            ...baseCols,
            identity?.studentId ?? assignment.anonId,
            identity?.name ?? '(익명)',
            assignment.anonId,
          ]
        : [...baseCols, assignment.anonId];

      lines.push(row.map(escapeCsvCell).join(','));
    }
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
