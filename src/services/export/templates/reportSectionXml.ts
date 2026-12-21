import type {
  BlockScenario,
  CommitteeReport,
  DemandAnalysisResult,
  SimulationConfig,
  SubjectMeta,
} from '../../../types/creditPlan';
import { getBlockLabel } from '../../../types/creditPlan';
import { escapeXml } from './contentHpf';

const PRINTABLE_WIDTH = 48190; // A4 59528 - left 5669 - right 5669

let nextId = 100;
function uid(): string {
  nextId += 1;
  return String(nextId);
}

function paragraph(
  text: string,
  opts?: { paraPr?: number; charPr?: number; pageBreak?: boolean; secPrXml?: string }
): string {
  const paraPr = opts?.paraPr ?? 0;
  const charPr = opts?.charPr ?? 0;
  const pageBreak = opts?.pageBreak ? '1' : '0';
  const secPr = opts?.secPrXml ?? '';

  return `<hp:p id="${uid()}" paraPrIDRef="${paraPr}" styleIDRef="0" pageBreak="${pageBreak}" columnBreak="0" merged="0">
  <hp:run charPrIDRef="${charPr}">${secPr}<hp:t>${escapeXml(text)}</hp:t></hp:run>
</hp:p>`;
}

function multiLineParagraphs(text: string, paraPr = 0, charPr = 0): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return paragraph('', { paraPr, charPr });
  return lines.map((line) => paragraph(line, { paraPr, charPr })).join('\n');
}

interface TableCellSpec {
  text: string;
  align?: 'left' | 'center';
}

function buildTableXml(
  headers: string[],
  rows: TableCellSpec[][],
  colWidthRatios: number[]
): string {
  const ratioSum = colWidthRatios.reduce((a, b) => a + b, 0);
  const colWidths = colWidthRatios.map((r) => Math.floor((PRINTABLE_WIDTH * r) / ratioSum));
  // Absorb rounding remainder into last column
  const usedWidth = colWidths.reduce((a, b) => a + b, 0);
  if (colWidths.length > 0) {
    colWidths[colWidths.length - 1] += PRINTABLE_WIDTH - usedWidth;
  }

  const rowCnt = rows.length + 1;
  const colCnt = headers.length;
  const tblId = uid();

  const headerCellsXml = headers
    .map((label, colIdx) => {
      const width = colWidths[colIdx] ?? 6000;
      return `<hp:tc name="" header="1" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="3">
      <hp:subList id="${uid()}" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
        ${paragraph(label, { paraPr: 4, charPr: 3 })}
      </hp:subList>
      <hp:cellAddr colAddr="${colIdx}" rowAddr="0"/>
      <hp:cellSpan colSpan="1" rowSpan="1"/>
      <hp:cellSz width="${width}" height="2400"/>
      <hp:cellMargin left="280" right="280" top="140" bottom="140"/>
    </hp:tc>`;
    })
    .join('\n');

  const bodyRowsXml = rows
    .map((row, rIdx) => {
      const cellsXml = row
        .map((cell, colIdx) => {
          const width = colWidths[colIdx] ?? 6000;
          const pPr = cell.align === 'left' ? 3 : 4;
          return `<hp:tc name="" header="0" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="2">
      <hp:subList id="${uid()}" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">
        ${paragraph(cell.text, { paraPr: pPr, charPr: 4 })}
      </hp:subList>
      <hp:cellAddr colAddr="${colIdx}" rowAddr="${rIdx + 1}"/>
      <hp:cellSpan colSpan="1" rowSpan="1"/>
      <hp:cellSz width="${width}" height="2200"/>
      <hp:cellMargin left="280" right="280" top="120" bottom="120"/>
    </hp:tc>`;
        })
        .join('\n');
      return `<hp:tr>\n${cellsXml}\n</hp:tr>`;
    })
    .join('\n');

  return `<hp:p id="${uid()}" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">
  <hp:run charPrIDRef="0">
    <hp:tbl id="${tblId}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${rowCnt}" colCnt="${colCnt}" cellSpacing="0" borderFillIDRef="2" noAdjust="0">
      <hp:sz width="${PRINTABLE_WIDTH}" widthRelTo="ABSOLUTE" height="${rowCnt * 2200}" heightRelTo="ABSOLUTE" protect="0"/>
      <hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>
      <hp:outMargin left="0" right="0" top="180" bottom="240"/>
      <hp:inMargin left="280" right="280" top="120" bottom="120"/>
      <hp:tr>
        ${headerCellsXml}
      </hp:tr>
      ${bodyRowsXml}
    </hp:tbl>
  </hp:run>
</hp:p>`;
}

export interface ReportSectionInput {
  analysis: DemandAnalysisResult;
  scenario: BlockScenario;
  subjects: SubjectMeta[];
  report: CommitteeReport;
  config: SimulationConfig;
}

export function buildReportSectionXml(input: ReportSectionInput): string {
  nextId = 100;
  const { analysis, scenario, subjects, report, config } = input;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const todayStr = new Date().toLocaleDateString('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const secPrXml = `<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0">
    <hp:pagePr landscape="WIDELY" width="59528" height="84188" gutterType="LEFT_ONLY">
      <hp:margin header="2835" footer="2835" gutter="0" left="5669" right="5669" top="5669" bottom="2835"/>
    </hp:pagePr>
  </hp:secPr>`;

  // 1. 개요 및 총괄 통계 표
  const overviewRows: TableCellSpec[][] = [
    [
      { text: '대상 학교 / 학년', align: 'center' },
      { text: `${config.schoolName} ${config.academicYear} ${config.gradeLabel}`, align: 'left' },
      { text: '수요조사 참여 학생', align: 'center' },
      { text: `${analysis.totalStudents}명 (평균 ${analysis.avgChoicesPerStudent}과목)`, align: 'center' },
    ],
    [
      { text: '분반 상한 / 소인수 기준', align: 'center' },
      { text: `분반 최대 ${config.maxClassSize}명 / 소인수 ${config.smallClassThreshold}명 미만`, align: 'left' },
      { text: '이동수업 블록 수', align: 'center' },
      { text: `${config.blockCount}개 블록 (${getBlockLabel(0)}~${getBlockLabel(config.blockCount - 1)})`, align: 'center' },
    ],
    [
      { text: '채택 편성 시나리오', align: 'center' },
      { text: scenario.title, align: 'left' },
      { text: '총 개설 분반 / 시수', align: 'center' },
      { text: `${scenario.placements.length}분반 / 주 ${analysis.totalRequiredHours}시간`, align: 'center' },
    ],
    [
      { text: '전수 충돌 검증 결과', align: 'center' },
      {
        text: `충돌 ${scenario.verification.conflictStudents}명 (${scenario.verification.conflictRate}%), 정상 배정 ${scenario.verification.conflictFreeStudents}명`,
        align: 'left',
      },
      { text: '교사 동시수업 / 정원초과', align: 'center' },
      {
        text: `동시수업 위반 ${scenario.verification.teacherViolations.length}건 / 정원초과 ${scenario.verification.overCapacitySections.length}분반`,
        align: 'center',
      },
    ],
  ];

  // 2. 과목별 신청 인원·분반 수·소인수 여부 표
  const subjectRows: TableCellSpec[][] = analysis.subjectSummaries.map((s) => {
    const statusLabel = s.isJointCurriculum
      ? '공동교육과정 전환'
      : s.isSmallClass
        ? '소인수(전환검토)'
        : '정규 개설';
    return [
      { text: s.subject.department, align: 'center' },
      { text: s.subject.name, align: 'left' },
      { text: s.subject.category, align: 'center' },
      { text: `${s.subject.credits}학점`, align: 'center' },
      { text: `${s.applicantCount}명`, align: 'center' },
      { text: `${s.effectiveSections}분반`, align: 'center' },
      { text: s.effectiveSections > 0 ? `${s.avgClassSize}명` : '-', align: 'center' },
      { text: statusLabel, align: 'center' },
    ];
  });

  // 3. 교과별 교원 시수 과부족 및 강사 소요 표
  const teacherRows: TableCellSpec[][] = analysis.departmentWorkloads.map((d) => {
    const balanceText =
      d.balanceHours >= 0 ? `+${d.balanceHours}시간 (여유)` : `${d.balanceHours}시간 (부족)`;
    const instructorText =
      d.shortageHours > 0 ? `약 ${d.recommendedInstructors}명 (${d.shortageHours}시수)` : '추가 소요 없음';
    return [
      { text: d.department, align: 'center' },
      { text: `${d.teacherCount}명`, align: 'center' },
      { text: `${d.availableHours}시간`, align: 'center' },
      { text: `${d.totalSections}분반`, align: 'center' },
      { text: `${d.requiredHours}시간`, align: 'center' },
      { text: balanceText, align: 'center' },
      { text: instructorText, align: 'center' },
    ];
  });

  // 4. 최종 이동수업 블록 편성표
  const blockRows: TableCellSpec[][] = Array.from({ length: config.blockCount }, (_, b) => {
    const inBlock = scenario.placements
      .filter((p) => p.blockIndex === b)
      .sort((a, c) => a.subjectId.localeCompare(c.subjectId));
    const listText =
      inBlock.length > 0
        ? inBlock
            .map((p) => {
              const name = subjectMap.get(p.subjectId)?.name ?? p.subjectId;
              const load = scenario.verification.sectionLoads[p.sectionId] ?? 0;
              return `${name}(${p.sectionIndex}반, ${load}명)`;
            })
            .join(', ')
        : '배정 분반 없음';

    const deptViolations = scenario.verification.teacherViolations.filter(
      (v) => v.blockIndex === b
    );
    const status =
      deptViolations.length === 0
        ? '정상'
        : deptViolations.map((v) => `${v.department} 교사초과`).join(', ');

    return [
      { text: `${getBlockLabel(b)}블록`, align: 'center' },
      { text: `${inBlock.length}분반`, align: 'center' },
      { text: listText, align: 'left' },
      { text: status, align: 'center' },
    ];
  });

  const parts: string[] = [
    paragraph(`${config.academicYear} 고교학점제 선택과목 개설 및 이동수업 편성 검토 보고서`, {
      paraPr: 1,
      charPr: 1,
      secPrXml,
    }),
    paragraph(`${config.schoolName} 교육과정부 | 작성일: ${todayStr}`, {
      paraPr: 2,
      charPr: 5,
    }),

    paragraph('1. 수요조사 개요 및 총괄 편성 현황', { paraPr: 0, charPr: 2 }),
    buildTableXml(
      ['항목', '내용', '항목', '내용'],
      overviewRows,
      [18, 32, 18, 32]
    ),

    paragraph('2. 과목별 신청 인원, 분반 수 및 소인수 판별 현황', { paraPr: 0, charPr: 2 }),
    buildTableXml(
      ['교과', '과목명', '유형', '학점', '신청', '분반', '평균', '개설 구분'],
      subjectRows,
      [11, 22, 12, 8, 9, 9, 9, 20]
    ),

    paragraph('3. 교과별 교원 시수 과부족 및 시간강사 소요 분석', { paraPr: 0, charPr: 2 }),
    buildTableXml(
      ['교과', '교사 수', '가용 시수', '총 분반', '필요 시수', '시수 과부족', '강사 소요 권고'],
      teacherRows,
      [12, 10, 13, 11, 13, 19, 22]
    ),

    paragraph('4. 최종 이동수업 블록 편성표 및 전수 충돌 검증 결과', { paraPr: 0, charPr: 2 }),
    buildTableXml(
      ['블록', '분반 수', '편성 과목 (분반, 배정 인원)', '교사 동시수업 점검'],
      blockRows,
      [11, 10, 61, 18]
    ),

    paragraph('5. 교육과정위원회 심의 소견 및 운영 대책', { paraPr: 0, charPr: 2 }),
    paragraph('가. 종합 심의 소견', { paraPr: 0, charPr: 3 }),
    multiLineParagraphs(report.committeeOpinion, 0, 0),
    paragraph('나. 소인수 과목 공동교육과정·온라인학교 운영 대책', { paraPr: 0, charPr: 3 }),
    multiLineParagraphs(report.smallClassMeasures, 0, 0),
    paragraph('다. 교과별 교원 수급 및 시간강사 채용 권고', { paraPr: 0, charPr: 3 }),
    multiLineParagraphs(report.teacherSupplyRecommendations, 0, 0),

    // 페이지 나누기 후 학부모·학생 수강신청 확정 안내문(가정통신문 형식)
    paragraph('가 정 통 신 문', { paraPr: 1, charPr: 2, pageBreak: true }),
    paragraph(report.parentNoticeTitle, { paraPr: 1, charPr: 1 }),
    paragraph(`${config.schoolName} 교육과정부 | ${todayStr}`, { paraPr: 2, charPr: 5 }),
    multiLineParagraphs(report.parentNoticeBody, 0, 0),
    paragraph('■ 확정 이동수업 블록별 개설 과목 안내', { paraPr: 0, charPr: 2 }),
    buildTableXml(
      ['블록', '분반 수', '개설 선택과목 목록', '비고'],
      blockRows.map((r) => [r[0], r[1], r[2], { text: '교내 정규 이동수업', align: 'center' }]),
      [11, 10, 61, 18]
    ),
    paragraph('■ 향후 일정 및 유의사항', { paraPr: 0, charPr: 2 }),
    multiLineParagraphs(report.parentNoticeSchedule, 0, 0),
    paragraph(`${todayStr}`, { paraPr: 1, charPr: 0 }),
    paragraph(`${config.schoolName}장`, { paraPr: 1, charPr: 2 }),
  ];

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<hs:sec xmlns:ha="http://www.hancom.co.kr/hwpml/2011/app" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hp10="http://www.hancom.co.kr/hwpml/2016/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head">
${parts.join('\n')}
</hs:sec>`;
}
