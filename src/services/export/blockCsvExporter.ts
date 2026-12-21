import type {
  BlockScenario,
  LocalStudentMap,
  SubjectMeta,
} from '../../types/creditPlan';
import { getBlockLabel } from '../../types/creditPlan';

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * 로컬 브라우저 메모리(LocalStudentMap)에서만 실명을 재결합하여
 * 학생별 이동수업 블록 배정 UTF-8 BOM CSV를 생성합니다.
 */
export function buildStudentBlockAssignmentCsv(params: {
  scenario: BlockScenario;
  subjects: SubjectMeta[];
  localStudentMap: LocalStudentMap;
  blockCount: number;
  includeRealIdentity?: boolean;
}): string {
  const {
    scenario,
    subjects,
    localStudentMap,
    blockCount,
    includeRealIdentity = true,
  } = params;

  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const blockHeaders = Array.from(
    { length: blockCount },
    (_, i) => `${getBlockLabel(i)}블록 과목(분반)`
  );

  const headerRow = includeRealIdentity
    ? ['학번', '성명', '익명코드', ...blockHeaders, '미배정(충돌) 과목', '충돌 여부']
    : ['익명코드', ...blockHeaders, '미배정(충돌) 과목', '충돌 여부'];

  const lines: string[] = [headerRow.map(escapeCsvCell).join(',')];

  for (const assignment of scenario.verification.studentAssignments) {
    const identity = localStudentMap.get(assignment.anonId);
    const blockCells: string[] = [];

    for (let b = 0; b < blockCount; b++) {
      const slot = assignment.blockAssignments[b];
      if (!slot) {
        blockCells.push('-');
      } else {
        const subjName = subjectMap.get(slot.subjectId)?.name ?? slot.subjectId;
        const secNum = slot.sectionId.split('-').pop() ?? '1';
        blockCells.push(`${subjName}(${secNum}반)`);
      }
    }

    const unassignedStr =
      assignment.unassignedSubjects.length > 0
        ? assignment.unassignedSubjects
            .map((id) => subjectMap.get(id)?.name ?? id)
            .join(' / ')
        : '-';
    const conflictFlag = assignment.hasConflict ? '충돌' : '정상';

    const row = includeRealIdentity
      ? [
          identity?.studentId ?? assignment.anonId,
          identity?.name ?? '(익명)',
          assignment.anonId,
          ...blockCells,
          unassignedStr,
          conflictFlag,
        ]
      : [assignment.anonId, ...blockCells, unassignedStr, conflictFlag];

    lines.push(row.map(escapeCsvCell).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
