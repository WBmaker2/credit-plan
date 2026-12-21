import Papa from 'papaparse';
import type {
  AnonymizedStudent,
  LocalStudentMap,
  SimulationConfig,
  StudentRawRow,
  SubjectCategory,
  SubjectMeta,
  TeacherCapacity,
} from '../../types/creditPlan';

export interface AnonymizationResult {
  anonymizedStudents: AnonymizedStudent[];
  localStudentMap: LocalStudentMap;
  subjects: SubjectMeta[];
  piiRemovedCount: number;
  warnings: string[];
}

interface DefaultSubjectCatalogItem {
  id: string;
  name: string;
  department: string;
  category: SubjectCategory;
  credits: number;
}

export const KOREAN_HS_SUBJECT_CATALOG: DefaultSubjectCatalogItem[] = [
  { id: 'CALC', name: '미적분', department: '수학', category: '일반선택', credits: 4 },
  { id: 'PROB', name: '확률과 통계', department: '수학', category: '일반선택', credits: 4 },
  { id: 'GEOM', name: '기하', department: '수학', category: '진로선택', credits: 3 },
  { id: 'PHY1', name: '물리학Ⅰ', department: '과학', category: '일반선택', credits: 3 },
  { id: 'CHEM1', name: '화학Ⅰ', department: '과학', category: '일반선택', credits: 3 },
  { id: 'BIO1', name: '생명과학Ⅰ', department: '과학', category: '일반선택', credits: 3 },
  { id: 'EARTH1', name: '지구과학Ⅰ', department: '과학', category: '일반선택', credits: 3 },
  { id: 'PHY2', name: '물리학Ⅱ', department: '과학', category: '진로선택', credits: 3 },
  { id: 'SOC', name: '사회·문화', department: '사회', category: '일반선택', credits: 3 },
  { id: 'ETHICS', name: '생활과 윤리', department: '사회', category: '일반선택', credits: 3 },
  { id: 'POL', name: '정치와 법', department: '사회', category: '일반선택', credits: 3 },
  { id: 'ECON', name: '경제', department: '사회', category: '일반선택', credits: 3 },
  { id: 'KGEO', name: '한국지리', department: '사회', category: '일반선택', credits: 3 },
  { id: 'WGEO', name: '세계지리', department: '사회', category: '일반선택', credits: 3 },
  { id: 'ADVENG', name: '심화영어Ⅰ', department: '영어', category: '진로선택', credits: 3 },
  { id: 'JPN1', name: '일본어Ⅰ', department: '제2외국어', category: '일반선택', credits: 3 },
  { id: 'CHN1', name: '중국어Ⅰ', department: '제2외국어', category: '일반선택', credits: 3 },
  { id: 'AIBASIC', name: '인공지능 기초', department: '정보', category: '진로선택', credits: 3 },
];

export const DEFAULT_TEACHER_CAPACITIES: TeacherCapacity[] = [
  { department: '수학', teacherCount: 3, standardHoursPerTeacher: 16, note: '2학년 선택과목 담당' },
  { department: '과학', teacherCount: 4, standardHoursPerTeacher: 16, note: '물·화·생·지 전담' },
  { department: '사회', teacherCount: 4, standardHoursPerTeacher: 16, note: '일반사회·지리·윤리' },
  { department: '영어', teacherCount: 2, standardHoursPerTeacher: 16, note: '심화영어 선택 분반' },
  { department: '제2외국어', teacherCount: 1, standardHoursPerTeacher: 16, note: '일어·중어 겸임/강사 검토' },
  { department: '정보', teacherCount: 1, standardHoursPerTeacher: 16, note: '정보교사 1인' },
  { department: '국어', teacherCount: 2, standardHoursPerTeacher: 16, note: '선택과목 여유분' },
  { department: '기타', teacherCount: 2, standardHoursPerTeacher: 16, note: '교양·예체능' },
];

export const DEFAULT_SIMULATION_CONFIG: SimulationConfig = {
  maxClassSize: 26,
  smallClassThreshold: 13,
  blockCount: 4,
  deepOptimization: false,
  schoolName: '한빛고등학교',
  academicYear: '2026학년도',
  gradeLabel: '2학년 선택과목(택3)',
};

function inferSubjectMeta(rawName: string, index: number): SubjectMeta {
  const cleaned = rawName.trim();
  const catalogMatch = KOREAN_HS_SUBJECT_CATALOG.find(
    (item) => item.name === cleaned || item.id.toLowerCase() === cleaned.toLowerCase()
  );
  if (catalogMatch) {
    return { ...catalogMatch, overrideSections: null, isJointCurriculum: false };
  }

  let department = '기타';
  let category: SubjectCategory = '일반선택';
  let credits = 3;

  if (/수학|미적|확률|통계|기하|경제수학/.test(cleaned)) {
    department = '수학';
    credits = /기하|경제수학/.test(cleaned) ? 3 : 4;
    if (/기하|심화|실용/.test(cleaned)) category = '진로선택';
  } else if (/물리|화학|생명|지구|과학|융합과학|생태/.test(cleaned)) {
    department = '과학';
    if (/Ⅱ|2|융합|실험/.test(cleaned)) category = '진로선택';
  } else if (/사회|윤리|정치|법|경제|지리|역사|세계사|동아시아|여행/.test(cleaned)) {
    department = '사회';
    if (/여행|문제|탐구/.test(cleaned)) category = '진로선택';
  } else if (/영어|영미/.test(cleaned)) {
    department = '영어';
    if (/심화|영미|진로/.test(cleaned)) category = '진로선택';
  } else if (/국어|화법|작문|독서|언어|매체|문학|고전/.test(cleaned)) {
    department = '국어';
    if (/고전|심화/.test(cleaned)) category = '진로선택';
  } else if (/일본|중국|프랑스|독일|스페인|한문/.test(cleaned)) {
    department = '제2외국어';
  } else if (/정보|프로그래밍|인공지능|데이터|소프트웨어|AI/i.test(cleaned)) {
    department = '정보';
    category = '진로선택';
  }

  const slug = `SUBJ_${String(index + 1).padStart(2, '0')}`;
  return {
    id: slug,
    name: cleaned,
    department,
    category,
    credits,
    overrideSections: null,
    isJointCurriculum: false,
  };
}

/**
 * 학번·성명을 브라우저 로컬 메모리(LocalStudentMap)로 분리하고,
 * API/연산 계층에는 오직 S001~S400 익명 ID와 과목 ID만 전달합니다.
 */
export function anonymizeStudentRows(
  rows: StudentRawRow[],
  existingSubjects?: SubjectMeta[]
): AnonymizationResult {
  const localStudentMap: LocalStudentMap = new Map();
  const subjectByName = new Map<string, SubjectMeta>();
  const subjectById = new Map<string, SubjectMeta>();

  if (existingSubjects) {
    for (const s of existingSubjects) {
      subjectByName.set(s.name, s);
      subjectById.set(s.id, s);
    }
  }

  const warnings: string[] = [];
  let customIdx = subjectById.size;
  const anonymizedStudents: AnonymizedStudent[] = [];

  rows.forEach((row, idx) => {
    const anonId = `S${String(idx + 1).padStart(3, '0')}`;
    localStudentMap.set(anonId, {
      studentId: row.studentId.trim() || `미기재-${idx + 1}`,
      name: row.name.trim() || `학생${idx + 1}`,
    });

    const normalizedChoices: string[] = [];
    for (const rawChoice of row.choices) {
      const token = rawChoice.trim();
      if (!token) continue;
      let subj = subjectById.get(token) ?? subjectByName.get(token);
      if (!subj) {
        subj = inferSubjectMeta(token, customIdx++);
        subjectById.set(subj.id, subj);
        subjectByName.set(subj.name, subj);
      }
      if (!normalizedChoices.includes(subj.id)) {
        normalizedChoices.push(subj.id);
      }
    }

    if (normalizedChoices.length === 0) {
      warnings.push(`${anonId} 행에 유효한 선택과목이 없어 건너뛰었습니다.`);
      return;
    }

    anonymizedStudents.push({
      anonId,
      choices: normalizedChoices,
    });
  });

  const subjects = Array.from(subjectById.values());

  return {
    anonymizedStudents,
    localStudentMap,
    subjects,
    piiRemovedCount: localStudentMap.size,
    warnings,
  };
}

/**
 * 리로스쿨·나이스·구글폼 선택과목 수요조사 CSV 문자열을 파싱하여
 * Zero-PII 게이트를 통과한 익명 데이터와 로컬 실명 맵을 반환합니다.
 */
export function parseDemandSurveyCsv(
  csvText: string,
  existingSubjects?: SubjectMeta[]
): AnonymizationResult {
  const cleanedCsv = csvText.replace(/^\uFEFF/, '').trim();
  const parsed = Papa.parse<Record<string, string>>(cleanedCsv, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });

  const headers = parsed.meta.fields ?? [];
  const idHeader =
    headers.find((h) => /^(학번|학생번호|번호|student_?id|id)$/i.test(h)) ?? headers[0];
  const nameHeader = headers.find((h) => /^(성명|이름|학생명|name)$/i.test(h));
  const combinedChoicesHeader = headers.find((h) =>
    /^(선택과목목록|선택과목|과목목록|choices|subjects)$/i.test(h)
  );

  const choiceColumns = headers.filter(
    (h) =>
      h !== idHeader &&
      h !== nameHeader &&
      h !== combinedChoicesHeader &&
      !/^(학년|반|번호|타임스탬프|timestamp|비고|계열|희망진로|이메일|email)$/i.test(h)
  );

  const rawRows: StudentRawRow[] = parsed.data.map((record, i) => {
    const studentId = (idHeader ? record[idHeader] : '')?.trim() || `${20101 + i}`;
    const name = (nameHeader ? record[nameHeader] : '')?.trim() || `학생${String(i + 1).padStart(3, '0')}`;

    const choices: string[] = [];
    if (combinedChoicesHeader && record[combinedChoicesHeader]) {
      const split = record[combinedChoicesHeader]
        .split(/[,;|/]/)
        .map((s) => s.trim())
        .filter(Boolean);
      choices.push(...split);
    }

    for (const col of choiceColumns) {
      const val = (record[col] ?? '').trim();
      if (!val || val === '-' || val === '없음' || val === '0') continue;
      // 1/O/Y 매트릭스 형태(열 제목이 과목명인 경우) 지원
      if (/^(1|o|y|yes|true|선택|✓|✔)$/i.test(val)) {
        choices.push(col);
      } else {
        choices.push(val);
      }
    }

    return { studentId, name, choices };
  });

  return anonymizeStudentRows(rawRows, existingSubjects);
}

/**
 * 교원 시수표 CSV 파싱 (`교과,교사수,기준시수,비고`)
 */
export function parseTeacherCapacityCsv(csvText: string): TeacherCapacity[] {
  const cleanedCsv = csvText.replace(/^\uFEFF/, '').trim();
  const parsed = Papa.parse<Record<string, string>>(cleanedCsv, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });

  const results: TeacherCapacity[] = [];
  for (const row of parsed.data) {
    const department =
      (row['교과'] ?? row['교과군'] ?? row['department'] ?? Object.values(row)[0] ?? '').trim();
    if (!department) continue;
    const teacherCountRaw = Number(row['교사수'] ?? row['가용교사'] ?? row['teacherCount'] ?? 1);
    const stdHoursRaw = Number(
      row['기준시수'] ?? row['주당기준시수'] ?? row['standardHours'] ?? 16
    );
    const note = (row['비고'] ?? row['note'] ?? '').trim();

    results.push({
      department,
      teacherCount: Number.isFinite(teacherCountRaw) && teacherCountRaw >= 0 ? Math.round(teacherCountRaw) : 1,
      standardHoursPerTeacher:
        Number.isFinite(stdHoursRaw) && stdHoursRaw > 0 ? Math.round(stdHoursRaw) : 16,
      note: note || undefined,
    });
  }
  return results;
}

/**
 * API 전송 직전 페이로드에 실명·학번 등 PII가 포함되지 않았는지 런타임 검증합니다.
 */
export function assertZeroPiiPayload(
  payload: unknown,
  localStudentMap: LocalStudentMap
): void {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
  for (const identity of localStudentMap.values()) {
    if (identity.name && identity.name.length >= 2 && serialized.includes(identity.name)) {
      throw new Error(
        `[Zero-PII 차단] 외부 전송 페이로드에서 학생 실명("${identity.name.slice(0, 1)}**")이 감지되어 전송을 중단했습니다.`
      );
    }
    if (identity.studentId && identity.studentId.length >= 4 && serialized.includes(identity.studentId)) {
      throw new Error(
        `[Zero-PII 차단] 외부 전송 페이로드에서 학생 학번이 감지되어 전송을 중단했습니다.`
      );
    }
  }
}

/**
 * 결정론적 시드 난수 생성기 (Mulberry32)
 */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const SURNAMES = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송'];
const GIVEN_NAMES = [
  '서준', '민준', '도윤', '시우', '하준', '주원', '지호', '유준', '준우', '건우',
  '서연', '서윤', '지우', '하윤', '지유', '민서', '수아', '지아', '채원', '다은',
  '예은', '현우', '우진', '은우', '지민', '수빈', '소율', '윤서', '태윤', '연우',
];

/**
 * 300명 × 18개 선택과목(택3) 고교학점제 현실 모의 데이터 생성기
 * - 이공계/의생명/인문사회/어문·정보 계열별 공선택 상관관계를 현실적으로 반영
 * - 소인수 과목(물리학Ⅱ, 세계지리, 중국어Ⅰ 등 N<13) 포함
 */
export function generateRealisticSampleDataset(
  studentCount = 300,
  seed = 20260302
): {
  anonymizedStudents: AnonymizedStudent[];
  localStudentMap: LocalStudentMap;
  subjects: SubjectMeta[];
  teacherCapacities: TeacherCapacity[];
  rawRows: StudentRawRow[];
} {
  const rng = mulberry32(seed);
  const subjects: SubjectMeta[] = KOREAN_HS_SUBJECT_CATALOG.map((item) => ({
    ...item,
    overrideSections: null,
    isJointCurriculum: false,
  }));

  // 5개 진로 트랙별 선택 가중치 (택3)
  const tracks: { weight: number; pools: [string, number][] }[] = [
    // 자연·공학 트랙 (30%)
    {
      weight: 0.30,
      pools: [
        ['CALC', 38],
        ['PHY1', 36],
        ['CHEM1', 30],
        ['GEOM', 18],
        ['EARTH1', 16],
        ['AIBASIC', 16],
        ['PHY2', 5],
        ['BIO1', 10],
      ],
    },
    // 의생명·보건 트랙 (22%)
    {
      weight: 0.22,
      pools: [
        ['BIO1', 42],
        ['CHEM1', 38],
        ['CALC', 30],
        ['PROB', 22],
        ['EARTH1', 14],
        ['ETHICS', 10],
        ['ADVENG', 12],
      ],
    },
    // 인문·상경 트랙 (26%)
    {
      weight: 0.26,
      pools: [
        ['PROB', 36],
        ['SOC', 38],
        ['ETHICS', 30],
        ['ECON', 24],
        ['POL', 22],
        ['KGEO', 18],
        ['ADVENG', 16],
        ['WGEO', 4],
      ],
    },
    // 국제·어문 트랙 (12%)
    {
      weight: 0.12,
      pools: [
        ['ADVENG', 36],
        ['SOC', 28],
        ['ETHICS', 24],
        ['JPN1', 26],
        ['CHN1', 8],
        ['PROB', 20],
        ['KGEO', 14],
        ['WGEO', 5],
      ],
    },
    // 융합·SW 트랙 (10%)
    {
      weight: 0.10,
      pools: [
        ['AIBASIC', 38],
        ['PROB', 28],
        ['CALC', 24],
        ['PHY1', 18],
        ['ECON', 20],
        ['SOC', 18],
        ['GEOM', 14],
        ['JPN1', 10],
      ],
    },
  ];

  const pickTrack = () => {
    const r = rng();
    let acc = 0;
    for (const t of tracks) {
      acc += t.weight;
      if (r <= acc) return t;
    }
    return tracks[0];
  };

  const pickWeightedWithoutReplacement = (pools: [string, number][], k: number): string[] => {
    const available = pools.map(([id, w]) => ({ id, w }));
    const chosen: string[] = [];
    while (chosen.length < k && available.length > 0) {
      const totalW = available.reduce((s, x) => s + x.w, 0);
      let r = rng() * totalW;
      let idx = 0;
      for (let i = 0; i < available.length; i++) {
        r -= available[i].w;
        if (r <= 0) {
          idx = i;
          break;
        }
      }
      chosen.push(available[idx].id);
      available.splice(idx, 1);
    }
    return chosen;
  };

  const rawRows: StudentRawRow[] = [];
  for (let i = 0; i < studentCount; i++) {
    const classNum = Math.floor(i / 30) + 1;
    const seatNum = (i % 30) + 1;
    const studentId = `2${String(classNum).padStart(2, '0')}${String(seatNum).padStart(2, '0')}`;
    const surname = SURNAMES[Math.floor(rng() * SURNAMES.length)];
    const given = GIVEN_NAMES[Math.floor(rng() * GIVEN_NAMES.length)];
    const track = pickTrack();
    const choices = pickWeightedWithoutReplacement(track.pools, 3);
    rawRows.push({
      studentId,
      name: `${surname}${given}`,
      choices,
    });
  }

  const anonymized = anonymizeStudentRows(rawRows, subjects);

  return {
    anonymizedStudents: anonymized.anonymizedStudents,
    localStudentMap: anonymized.localStudentMap,
    subjects: anonymized.subjects,
    teacherCapacities: DEFAULT_TEACHER_CAPACITIES.map((t) => ({ ...t })),
    rawRows,
  };
}

export function buildSampleDemandCsvString(rawRows: StudentRawRow[], subjects: SubjectMeta[]): string {
  const nameMap = new Map(subjects.map((s) => [s.id, s.name]));
  const header = '학번,성명,선택1,선택2,선택3';
  const lines = rawRows.map((r) => {
    const c = r.choices.map((id) => nameMap.get(id) ?? id);
    return `${r.studentId},${r.name},${c[0] ?? ''},${c[1] ?? ''},${c[2] ?? ''}`;
  });
  return `\uFEFF${header}\n${lines.join('\n')}\n`;
}

export function buildSampleTeacherCsvString(capacities: TeacherCapacity[]): string {
  const header = '교과,교사수,기준시수,비고';
  const lines = capacities.map(
    (c) => `${c.department},${c.teacherCount},${c.standardHoursPerTeacher},${c.note ?? ''}`
  );
  return `\uFEFF${header}\n${lines.join('\n')}\n`;
}
