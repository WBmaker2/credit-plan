import JSZip from 'jszip';
import type {
  BlockScenario,
  LocalStudentMap,
  SimulationConfig,
  StudentAssignment,
  SubjectMeta,
  TeacherProfile,
} from '../../types/creditPlan';
import { getBlockLabel } from '../../types/creditPlan';
import {
  buildContainerXml,
  buildManifestXml,
  buildVersionXml,
  HWPX_MIMETYPE,
} from './templates/containerXml';
import { buildContentHpf, escapeXml } from './templates/contentHpf';
import { buildHeaderXml } from './templates/headerXml';

const PRINTABLE_WIDTH = 48190;

export interface BuiltStudentCardsHwpxResult {
  blob: Blob;
  uint8Array: Uint8Array;
  filename: string;
  studentCount: number;
}

/**
 * 학번에서 원적 학급 코드(예: "20105" -> "201" = 2학년 1반) 추출
 */
export function extractHomeroomCode(studentId: string | undefined): string {
  if (!studentId) return '미분류';
  const digits = studentId.replace(/\D/g, '');
  if (digits.length >= 5) {
    return `${digits[0]}-${Number(digits.slice(1, 3))}반`;
  }
  if (digits.length === 4) {
    return `${digits[0]}-${Number(digits.slice(1, 2))}반`;
  }
  return '미분류';
}

function buildStudentCardsSectionXml(params: {
  assignments: StudentAssignment[];
  scenario: BlockScenario;
  subjects: SubjectMeta[];
  teachers: TeacherProfile[];
  localStudentMap: LocalStudentMap;
  config: SimulationConfig;
  includeRealIdentity: boolean;
}): string {
  const {
    assignments,
    scenario,
    subjects,
    teachers,
    localStudentMap,
    config,
    includeRealIdentity,
  } = params;

  const useReal = includeRealIdentity && localStudentMap.size > 0;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const teacherMap = new Map(teachers.map((t) => [t.id, t]));
  const placementMap = new Map(scenario.placements.map((p) => [p.sectionId, p]));
  const ver = scenario.verification;

  let nextId = 1000;
  const uid = () => String(++nextId);

  const p = (
    text: string,
    opts?: { paraPr?: number; charPr?: number; pageBreak?: boolean; secPrXml?: string }
  ) => `<hp:p id="${uid()}" paraPrIDRef="${opts?.paraPr ?? 0}" styleIDRef="0" pageBreak="${
    opts?.pageBreak ? '1' : '0'
  }" columnBreak="0" merged="0">
  <hp:run charPrIDRef="${opts?.charPr ?? 0}">${opts?.secPrXml ?? ''}<hp:t>${escapeXml(text)}</hp:t></hp:run>
</hp:p>`;

  const buildCardTable = (headers: string[], rows: string[][], ratios: number[]) => {
    const ratioSum = ratios.reduce((a, b) => a + b, 0);
    const widths = ratios.map((r) => Math.floor((PRINTABLE_WIDTH * r) / ratioSum));
    const used = widths.reduce((a, b) => a + b, 0);
    if (widths.length > 0) widths[widths.length - 1] += PRINTABLE_WIDTH - used;

    const headerCells = headers
      .map(
        (label, c) => `<hp:tc name="" header="1" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="3">
      <hp:subList id="${uid()}" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
        ${p(label, { paraPr: 4, charPr: 3 })}
      </hp:subList>
      <hp:cellAddr colAddr="${c}" rowAddr="0"/>
      <hp:cellSpan colSpan="1" rowSpan="1"/>
      <hp:cellSz width="${widths[c]}" height="2100"/>
      <hp:cellMargin left="220" right="220" top="100" bottom="100"/>
    </hp:tc>`
      )
      .join('\n');

    const bodyRows = rows
      .map(
        (row, rIdx) => `<hp:tr>
${row
  .map(
    (cell, c) => `<hp:tc name="" header="0" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="2">
      <hp:subList id="${uid()}" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
        ${p(cell, { paraPr: c === 1 ? 3 : 4, charPr: 4 })}
      </hp:subList>
      <hp:cellAddr colAddr="${c}" rowAddr="${rIdx + 1}"/>
      <hp:cellSpan colSpan="1" rowSpan="1"/>
      <hp:cellSz width="${widths[c]}" height="2000"/>
      <hp:cellMargin left="220" right="220" top="90" bottom="90"/>
    </hp:tc>`
  )
  .join('\n')}
</hp:tr>`
      )
      .join('\n');

    return `<hp:p id="${uid()}" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
  <hp:run charPrIDRef="0">
    <hp:tbl id="${uid()}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="0" rowCnt="${
      rows.length + 1
    }" colCnt="${headers.length}" cellSpacing="0" borderFillIDRef="2" noAdjust="0">
      <hp:sz width="${PRINTABLE_WIDTH}" widthRelTo="ABSOLUTE" height="${
      (rows.length + 1) * 2050
    }" heightRelTo="ABSOLUTE" protect="0"/>
      <hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>
      <hp:outMargin left="0" right="0" top="100" bottom="140"/>
      <hp:inMargin left="220" right="220" top="90" bottom="90"/>
      <hp:tr>${headerCells}</hp:tr>
      ${bodyRows}
    </hp:tbl>
  </hp:run>
</hp:p>`;
  };

  const secPrXml = `<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">
    <hp:pagePr landscape="WIDELY" width="59528" height="84188" gutterType="LEFT_ONLY">
      <hp:margin header="2000" footer="2000" gutter="0" left="5669" right="5669" top="4200" bottom="2400"/>
    </hp:pagePr>
  </hp:secPr>`;

  const parts: string[] = [];

  // A4 1페이지당 2명의 학생 개인 배정표 배치 (절취선 포함)
  assignments.forEach((st, idx) => {
    const identity = localStudentMap.get(st.anonId);
    const isPageStart = idx > 0 && idx % 2 === 0;
    const isSecondOnPage = idx % 2 === 1;
    const studentLabel =
      useReal && identity
        ? `학번: ${identity.studentId} (${extractHomeroomCode(identity.studentId)})   |   성명: ${identity.name}`
        : `학생 코드: ${st.anonId} (익명 모드)`;

    let totalCredits = 0;
    const rows: string[][] = [];

    for (let b = 0; b < config.blockCount; b++) {
      const slot = st.blockAssignments[b];
      if (!slot) {
        rows.push([
          `${getBlockLabel(b)}블록`,
          '공강 (자율학습)',
          '-',
          '홈베이스 담당',
          '홈베이스 · 자습실',
          '자율학습 출석 체크',
        ]);
      } else {
        const subj = subjectMap.get(slot.subjectId);
        const placement = placementMap.get(slot.sectionId);
        const secIdx = placement?.sectionIndex ?? (slot.sectionId.split('-').pop() || '1');
        const credits = subj?.credits ?? 3;
        totalCredits += credits;
        const tid = placement?.assignedTeacherId ?? ver.resolvedSectionTeachers[slot.sectionId];
        const tName = tid ? (teacherMap.get(tid)?.name ?? tid) : '추후 안내';
        const room = subj?.requiredRoomType ?? '일반교실';
        rows.push([
          `${getBlockLabel(b)}블록`,
          `${subj?.name ?? slot.subjectId} (${secIdx}반)`,
          `${credits}학점`,
          tName,
          room,
          subj?.category ?? '선택과목',
        ]);
      }
    }

    if (isSecondOnPage) {
      parts.push(
        p('✂ ----------------------------------- 절 취 선 -----------------------------------', {
          paraPr: 1,
          charPr: 5,
        })
      );
    }

    parts.push(
      p(
        `[${config.academicYear} ${config.schoolName} ${config.gradeLabel}] 개인별 이동수업 시간표 확인서`,
        {
          paraPr: 1,
          charPr: 2,
          pageBreak: isPageStart,
          secPrXml: idx === 0 ? secPrXml : undefined,
        }
      )
    );
    parts.push(
      p(`${studentLabel}   |   교내 선택 합계: ${totalCredits}학점`, {
        paraPr: 0,
        charPr: 3,
      })
    );
    parts.push(
      buildCardTable(
        ['이동블록', '수강 과목 (분반)', '학점', '담당교사', '배정교실', '비고'],
        rows,
        [12, 28, 10, 14, 18, 18]
      )
    );

    if (st.hasConflict && st.conflictReason) {
      parts.push(
        p(`※ 수강 정정 상담 필요: ${st.conflictReason} (담임교사·교육과정부 상담 후 정정)`, {
          paraPr: 0,
          charPr: 5,
        })
      );
    } else {
      parts.push(
        p(
          `※ 이동수업 시작 2분 전까지 지정 교실로 입실하며, 공강 블록은 홈베이스·자습실에서 출석을 확인합니다.  [학생 확인: (인)]`,
          { paraPr: 0, charPr: 5 }
        )
      );
    }
  });

  if (parts.length === 0) {
    parts.push(p('출력 대상 학생이 없습니다.', { paraPr: 1, charPr: 0, secPrXml }));
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head">
${parts.join('\n')}
</hs:sec>`;
}

/**
 * 학생 개인별 이동수업 배정표 카드 .hwpx 생성기 (A4 2분할 절취선 양식)
 */
export async function buildStudentTimetableCardsHwpx(params: {
  scenario: BlockScenario;
  subjects: SubjectMeta[];
  teachers: TeacherProfile[];
  localStudentMap: LocalStudentMap;
  config: SimulationConfig;
  homeroomFilter?: string;
  includeRealIdentity?: boolean;
}): Promise<BuiltStudentCardsHwpxResult> {
  const {
    scenario,
    subjects,
    teachers,
    localStudentMap,
    config,
    homeroomFilter = 'ALL',
    includeRealIdentity = true,
  } = params;

  const useReal = includeRealIdentity && localStudentMap.size > 0;

  let targetAssignments = [...scenario.verification.studentAssignments];
  if (useReal && homeroomFilter !== 'ALL') {
    targetAssignments = targetAssignments.filter((st) => {
      const id = localStudentMap.get(st.anonId);
      return extractHomeroomCode(id?.studentId) === homeroomFilter;
    });
  }

  targetAssignments.sort((a, b) => {
    const ka = useReal ? (localStudentMap.get(a.anonId)?.studentId ?? a.anonId) : a.anonId;
    const kb = useReal ? (localStudentMap.get(b.anonId)?.studentId ?? b.anonId) : b.anonId;
    return ka.localeCompare(kb, 'ko', { numeric: true });
  });

  const zip = new JSZip();
  zip.file('mimetype', HWPX_MIMETYPE, { compression: 'STORE' });

  const nowIso = new Date().toISOString();
  const scopeLabel = homeroomFilter === 'ALL' ? '전체' : homeroomFilter;
  const docTitle = `${config.academicYear} ${config.schoolName} 학생 개인별 이동수업 시간표 (${scopeLabel})`;

  zip.file('version.xml', buildVersionXml(), { compression: 'DEFLATE' });
  zip.file('META-INF/container.xml', buildContainerXml(), { compression: 'DEFLATE' });
  zip.file('META-INF/manifest.xml', buildManifestXml(), { compression: 'DEFLATE' });
  zip.file(
    'Contents/content.hpf',
    buildContentHpf(docTitle, `${config.schoolName} 교육과정부`, nowIso),
    { compression: 'DEFLATE' }
  );
  zip.file('Contents/header.xml', buildHeaderXml(), { compression: 'DEFLATE' });
  zip.file(
    'Contents/section0.xml',
    buildStudentCardsSectionXml({
      assignments: targetAssignments,
      scenario,
      subjects,
      teachers,
      localStudentMap,
      config,
      includeRealIdentity: useReal,
    }),
    { compression: 'DEFLATE' }
  );

  const uint8Array = await zip.generateAsync({
    type: 'uint8array',
    mimeType: HWPX_MIMETYPE,
  });
  const blob = new Blob([uint8Array as BlobPart], { type: HWPX_MIMETYPE });
  const safeSchool = config.schoolName.replace(/[^\w가-힣-]/g, '') || 'CreditPlan';
  const safeScope = scopeLabel.replace(/[^\w가-힣-]/g, '');
  const idSuffix = useReal ? '실명' : '익명';
  const filename = `${safeSchool}_학생개인별_이동수업배정표_${safeScope}_${idSuffix}.hwpx`;

  return {
    blob,
    uint8Array,
    filename,
    studentCount: targetAssignments.length,
  };
}
