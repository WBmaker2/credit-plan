import Papa from 'papaparse';
import {
  DEFAULT_ROOM_CAPACITIES,
  type AnonymizedStudent,
  type CurriculumVersion,
  type LocalStudentMap,
  type SimulationConfig,
  type StudentRawRow,
  type SubjectCategory,
  type SubjectMeta,
  type TeacherCapacity,
  type TeacherProfile,
} from '../../types/creditPlan';

export interface AnonymizationResult {
  anonymizedStudents: AnonymizedStudent[];
  localStudentMap: LocalStudentMap;
  subjects: SubjectMeta[];
  piiRemovedCount: number;
  warnings: string[];
  normalizedAliases: { raw: string; canonical: string }[];
}

export interface CsvColumnMapping {
  idHeader?: string;
  nameHeader?: string;
  combinedChoicesHeader?: string;
  choiceColumns?: string[];
}

export interface CsvHeaderInspection {
  headers: string[];
  sampleRows: Record<string, string>[];
  rowCount: number;
  suggestedMapping: CsvColumnMapping;
}

interface DefaultSubjectCatalogItem {
  id: string;
  name: string;
  department: string;
  category: SubjectCategory;
  credits: number;
  requiredRoomType?: string;
}

/** 2022 개정 교육과정 고등학교 선택과목 표준 카탈로그 (기본값) */
export const CURRICULUM_2022_CATALOG: DefaultSubjectCatalogItem[] = [
  { id: 'ALG', name: '대수', department: '수학', category: '일반선택', credits: 4, requiredRoomType: '일반교실' },
  { id: 'CALC1', name: '미적분Ⅰ', department: '수학', category: '일반선택', credits: 4, requiredRoomType: '일반교실' },
  { id: 'PROB', name: '확률과 통계', department: '수학', category: '일반선택', credits: 4, requiredRoomType: '일반교실' },
  { id: 'GEOM', name: '기하', department: '수학', category: '진로선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'PHY', name: '물리학', department: '과학', category: '일반선택', credits: 3, requiredRoomType: '과학실험실' },
  { id: 'CHEM', name: '화학', department: '과학', category: '일반선택', credits: 3, requiredRoomType: '과학실험실' },
  { id: 'BIO', name: '생명과학', department: '과학', category: '일반선택', credits: 3, requiredRoomType: '과학실험실' },
  { id: 'EARTH', name: '지구과학', department: '과학', category: '일반선택', credits: 3, requiredRoomType: '과학실험실' },
  { id: 'MECH', name: '역학과 에너지', department: '과학', category: '진로선택', credits: 3, requiredRoomType: '과학실험실' },
  { id: 'SOC', name: '사회와 문화', department: '사회', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'ETHICS', name: '현대사회와 윤리', department: '사회', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'POL', name: '정치', department: '사회', category: '진로선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'ECON', name: '경제', department: '사회', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'WGEO', name: '세계시민과 지리', department: '사회', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'ENG_RW', name: '영어 독해와 작문', department: '영어', category: '일반선택', credits: 3, requiredRoomType: '어학실' },
  { id: 'JPN', name: '일본어', department: '제2외국어', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'CHN', name: '중국어', department: '제2외국어', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'AIBASIC', name: '인공지능 기초', department: '정보', category: '진로선택', credits: 3, requiredRoomType: '컴퓨터실' },
];

/** 2015 개정 교육과정 고등학교 선택과목 카탈로그 (호환 프리셋) */
export const CURRICULUM_2015_CATALOG: DefaultSubjectCatalogItem[] = [
  { id: 'CALC', name: '미적분', department: '수학', category: '일반선택', credits: 4, requiredRoomType: '일반교실' },
  { id: 'PROB', name: '확률과 통계', department: '수학', category: '일반선택', credits: 4, requiredRoomType: '일반교실' },
  { id: 'GEOM', name: '기하', department: '수학', category: '진로선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'PHY1', name: '물리학Ⅰ', department: '과학', category: '일반선택', credits: 3, requiredRoomType: '과학실험실' },
  { id: 'CHEM1', name: '화학Ⅰ', department: '과학', category: '일반선택', credits: 3, requiredRoomType: '과학실험실' },
  { id: 'BIO1', name: '생명과학Ⅰ', department: '과학', category: '일반선택', credits: 3, requiredRoomType: '과학실험실' },
  { id: 'EARTH1', name: '지구과학Ⅰ', department: '과학', category: '일반선택', credits: 3, requiredRoomType: '과학실험실' },
  { id: 'PHY2', name: '물리학Ⅱ', department: '과학', category: '진로선택', credits: 3, requiredRoomType: '과학실험실' },
  { id: 'SOC', name: '사회·문화', department: '사회', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'ETHICS', name: '생활과 윤리', department: '사회', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'POL', name: '정치와 법', department: '사회', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'ECON', name: '경제', department: '사회', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'KGEO', name: '한국지리', department: '사회', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'WGEO', name: '세계지리', department: '사회', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'ADVENG', name: '심화영어Ⅰ', department: '영어', category: '진로선택', credits: 3, requiredRoomType: '어학실' },
  { id: 'JPN1', name: '일본어Ⅰ', department: '제2외국어', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'CHN1', name: '중국어Ⅰ', department: '제2외국어', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'AIBASIC', name: '인공지능 기초', department: '정보', category: '진로선택', credits: 3, requiredRoomType: '컴퓨터실' },
];

/** 하위 호환 alias */
export const KOREAN_HS_SUBJECT_CATALOG = CURRICULUM_2015_CATALOG;

/** 2022 + 2015 통합 카탈로그 (CSV 업로드 자동 인식용) */
const ALL_KNOWN_SUBJECTS: DefaultSubjectCatalogItem[] = [
  ...CURRICULUM_2022_CATALOG,
  ...CURRICULUM_2015_CATALOG.filter(
    (s) => !CURRICULUM_2022_CATALOG.some((c) => c.name === s.name || c.id === s.id)
  ),
  // 2022 개정 추가 자주 등장하는 과목
  { id: 'CALC2', name: '미적분Ⅱ', department: '수학', category: '진로선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'ECONMATH', name: '경제 수학', department: '수학', category: '진로선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'CHEM_MAT', name: '물질과 에너지', department: '과학', category: '진로선택', credits: 3, requiredRoomType: '과학실험실' },
  { id: 'BIO_CELL', name: '세포와 물질대사', department: '과학', category: '진로선택', credits: 3, requiredRoomType: '과학실험실' },
  { id: 'EARTH_SYS', name: '지구시스템과학', department: '과학', category: '진로선택', credits: 3, requiredRoomType: '과학실험실' },
  { id: 'KGEO_INQ', name: '한국지리 탐구', department: '사회', category: '진로선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'LAW_SOC', name: '법과 사회', department: '사회', category: '진로선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'DATA_SCI', name: '데이터 과학', department: '정보', category: '진로선택', credits: 3, requiredRoomType: '컴퓨터실' },
  { id: 'SW_LIFE', name: '소프트웨어와 생활', department: '정보', category: '융합선택', credits: 3, requiredRoomType: '컴퓨터실' },
  { id: 'SPEECH', name: '화법과 언어', department: '국어', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'READ_WR', name: '독서와 작문', department: '국어', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
  { id: 'LIT', name: '문학', department: '국어', category: '일반선택', credits: 3, requiredRoomType: '일반교실' },
];

/** 학교 현장 CSV에서 흔히 발생하는 과목명 약칭·표기 변형 정규화 사전 */
const SUBJECT_ALIAS_MAP: Record<string, string> = {
  // 수학
  확통: '확률과 통계',
  확률과통계: '확률과 통계',
  미적1: '미적분Ⅰ',
  미적분1: '미적분Ⅰ',
  미적분i: '미적분Ⅰ',
  미적2: '미적분Ⅱ',
  미적분2: '미적분Ⅱ',
  미적분ii: '미적분Ⅱ',
  경제수학: '경제 수학',
  // 과학 (2015)
  물리1: '물리학Ⅰ',
  물리학1: '물리학Ⅰ',
  물리학i: '물리학Ⅰ',
  물리2: '물리학Ⅱ',
  물리학2: '물리학Ⅱ',
  물리학ii: '물리학Ⅱ',
  화학1: '화학Ⅰ',
  화학i: '화학Ⅰ',
  생명1: '생명과학Ⅰ',
  생명과학1: '생명과학Ⅰ',
  생명과학i: '생명과학Ⅰ',
  생과1: '생명과학Ⅰ',
  지구1: '지구과학Ⅰ',
  지구과학1: '지구과학Ⅰ',
  지구과학i: '지구과학Ⅰ',
  지과1: '지구과학Ⅰ',
  // 과학 (2022)
  물리: '물리학',
  생명: '생명과학',
  지구: '지구과학',
  역학과에너지: '역학과 에너지',
  물질과에너지: '물질과 에너지',
  세포와물질대사: '세포와 물질대사',
  // 사회
  사문: '사회·문화',
  사회문화: '사회·문화',
  사회와문화: '사회와 문화',
  생윤: '생활과 윤리',
  생활과윤리: '생활과 윤리',
  현대사회와윤리: '현대사회와 윤리',
  현윤: '현대사회와 윤리',
  정법: '정치와 법',
  정치와법: '정치와 법',
  한지: '한국지리',
  한국지리탐구: '한국지리 탐구',
  세지: '세계지리',
  세계시민과지리: '세계시민과 지리',
  // 영어/외국어/정보
  영독작: '영어 독해와 작문',
  영어독해와작문: '영어 독해와 작문',
  심화영어1: '심화영어Ⅰ',
  심화영어i: '심화영어Ⅰ',
  일본어1: '일본어Ⅰ',
  일본어i: '일본어Ⅰ',
  일어1: '일본어Ⅰ',
  중국어1: '중국어Ⅰ',
  중국어i: '중국어Ⅰ',
  중어1: '중국어Ⅰ',
  인공지능기초: '인공지능 기초',
  ai기초: '인공지능 기초',
  데이터과학: '데이터 과학',
};

/**
 * 과목명 표기 변형(공백, 중점, 로마숫자, 흔한 약칭)을 표준 과목명으로 정규화합니다.
 */
export function normalizeSubjectNameToken(raw: string): { canonical: string; wasNormalized: boolean } {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return { canonical: '', wasNormalized: false };

  // 공백·중점 제거한 비교 키
  const compactKey = trimmed
    .replace(/[\s·ㆍ・\-_]/g, '')
    .replace(/Ⅰ/g, '1')
    .replace(/Ⅱ/g, '2')
    .toLowerCase();

  // 1) 이미 정확한 카탈로그 과목명이면 그대로 유지
  const exactCatalog = ALL_KNOWN_SUBJECTS.find((s) => s.name === trimmed);
  if (exactCatalog) {
    return { canonical: exactCatalog.name, wasNormalized: false };
  }

  // 2) 약칭 사전 매칭
  const aliasHit = SUBJECT_ALIAS_MAP[compactKey];
  if (aliasHit) {
    return { canonical: aliasHit, wasNormalized: aliasHit !== trimmed };
  }

  // 3) 카탈로그 공백/중점 무시 매칭
  const fuzzyCatalog = ALL_KNOWN_SUBJECTS.find((s) => {
    const k = s.name
      .replace(/[\s·ㆍ・\-_]/g, '')
      .replace(/Ⅰ/g, '1')
      .replace(/Ⅱ/g, '2')
      .toLowerCase();
    return k === compactKey;
  });
  if (fuzzyCatalog) {
    return { canonical: fuzzyCatalog.name, wasNormalized: fuzzyCatalog.name !== trimmed };
  }

  return { canonical: trimmed, wasNormalized: false };
}

export const DEFAULT_TEACHER_CAPACITIES: TeacherCapacity[] = [
  { department: '수학', teacherCount: 3, standardHoursPerTeacher: 16, note: '선택과목 담당' },
  { department: '과학', teacherCount: 4, standardHoursPerTeacher: 16, note: '물·화·생·지 전담' },
  { department: '사회', teacherCount: 4, standardHoursPerTeacher: 16, note: '일반사회·지리·윤리' },
  { department: '영어', teacherCount: 2, standardHoursPerTeacher: 16, note: '영어 선택 분반' },
  { department: '제2외국어', teacherCount: 1, standardHoursPerTeacher: 16, note: '일어·중어 겸임/강사 검토' },
  { department: '정보', teacherCount: 1, standardHoursPerTeacher: 16, note: '정보교사 1인' },
  { department: '국어', teacherCount: 2, standardHoursPerTeacher: 16, note: '선택과목 여유분' },
  { department: '기타', teacherCount: 2, standardHoursPerTeacher: 16, note: '교양·예체능' },
];

/** 2022 개정 교육과정 기준 개별 교사별 담당 과목 매핑 기본 프로필 */
export const DEFAULT_TEACHER_PROFILES_2022: TeacherProfile[] = [
  { id: 'T01', name: '김대수', department: '수학', subjectIds: ['ALG', 'CALC1'], maxHours: 16, note: '대수·미적분Ⅰ' },
  { id: 'T02', name: '이확통', department: '수학', subjectIds: ['PROB', 'ALG'], maxHours: 16, note: '확통·대수' },
  { id: 'T03', name: '박기하', department: '수학', subjectIds: ['CALC1', 'GEOM', 'PROB'], maxHours: 16, note: '미적분Ⅰ·기하' },
  { id: 'T04', name: '최물리', department: '과학', subjectIds: ['PHY', 'MECH'], maxHours: 16, note: '물리 전담' },
  { id: 'T05', name: '정화학', department: '과학', subjectIds: ['CHEM'], maxHours: 16, note: '화학 전담' },
  { id: 'T06', name: '강생명', department: '과학', subjectIds: ['BIO'], maxHours: 16, note: '생명과학 전담' },
  { id: 'T07', name: '조지구', department: '과학', subjectIds: ['EARTH'], maxHours: 16, note: '지구과학 전담' },
  { id: 'T08', name: '윤사문', department: '사회', subjectIds: ['SOC', 'POL'], maxHours: 16, note: '일반사회 A' },
  { id: 'T09', name: '장경제', department: '사회', subjectIds: ['ECON', 'SOC'], maxHours: 16, note: '일반사회 B' },
  { id: 'T10', name: '임윤리', department: '사회', subjectIds: ['ETHICS'], maxHours: 16, note: '윤리 전담' },
  { id: 'T11', name: '한지리', department: '사회', subjectIds: ['WGEO', 'ETHICS'], maxHours: 16, note: '지리·윤리' },
  { id: 'T12', name: '오영어A', department: '영어', subjectIds: ['ENG_RW'], maxHours: 16, note: '영어 독해와 작문' },
  { id: 'T13', name: '서영어B', department: '영어', subjectIds: ['ENG_RW'], maxHours: 16, note: '영어 독해와 작문' },
  { id: 'T14', name: '신외국', department: '제2외국어', subjectIds: ['JPN', 'CHN'], maxHours: 16, note: '제2외국어 담당' },
  { id: 'T15', name: '권정보', department: '정보', subjectIds: ['AIBASIC'], maxHours: 16, note: '정보 전담' },
];

/** 2015 개정 교육과정 기준 개별 교사별 담당 과목 매핑 기본 프로필 */
export const DEFAULT_TEACHER_PROFILES_2015: TeacherProfile[] = [
  { id: 'T01', name: '김미적', department: '수학', subjectIds: ['CALC', 'GEOM'], maxHours: 16, note: '미적분·기하' },
  { id: 'T02', name: '이확통', department: '수학', subjectIds: ['PROB'], maxHours: 16, note: '확통 전담' },
  { id: 'T03', name: '박수학', department: '수학', subjectIds: ['CALC', 'PROB', 'GEOM'], maxHours: 16, note: '수학 공통' },
  { id: 'T04', name: '최물리', department: '과학', subjectIds: ['PHY1', 'PHY2'], maxHours: 16, note: '물리 전담' },
  { id: 'T05', name: '정화학', department: '과학', subjectIds: ['CHEM1'], maxHours: 16, note: '화학 전담' },
  { id: 'T06', name: '강생명', department: '과학', subjectIds: ['BIO1'], maxHours: 16, note: '생명과학 전담' },
  { id: 'T07', name: '조지구', department: '과학', subjectIds: ['EARTH1'], maxHours: 16, note: '지구과학 전담' },
  { id: 'T08', name: '윤사문', department: '사회', subjectIds: ['SOC', 'POL'], maxHours: 16, note: '일반사회 A' },
  { id: 'T09', name: '장경제', department: '사회', subjectIds: ['ECON', 'SOC'], maxHours: 16, note: '일반사회 B' },
  { id: 'T10', name: '임윤리', department: '사회', subjectIds: ['ETHICS'], maxHours: 16, note: '윤리 전담' },
  { id: 'T11', name: '한지리', department: '사회', subjectIds: ['KGEO', 'WGEO'], maxHours: 16, note: '지리 전담' },
  { id: 'T12', name: '오영어A', department: '영어', subjectIds: ['ADVENG'], maxHours: 16, note: '심화영어 A' },
  { id: 'T13', name: '서영어B', department: '영어', subjectIds: ['ADVENG'], maxHours: 16, note: '심화영어 B' },
  { id: 'T14', name: '신외국', department: '제2외국어', subjectIds: ['JPN1', 'CHN1'], maxHours: 16, note: '제2외국어 담당' },
  { id: 'T15', name: '권정보', department: '정보', subjectIds: ['AIBASIC'], maxHours: 16, note: '정보 전담' },
];

export const DEFAULT_SIMULATION_CONFIG: SimulationConfig = {
  maxClassSize: 26,
  smallClassThreshold: 13,
  blockCount: 4,
  deepOptimization: false,
  schoolName: '한빛고등학교',
  academicYear: '2026학년도',
  gradeLabel: '2학년 선택과목(택3)',
  curriculumVersion: '2022',
  blockAllowedCredits: {},
  roomCapacities: DEFAULT_ROOM_CAPACITIES.map((r) => ({ ...r })),
};

/**
 * 과목 목록과 교과별 교사 수로부터 개별 교사 프로필을 자동 생성합니다 (CSV 신규 업로드 시 활용).
 */
export function buildDefaultTeachersForSubjects(
  subjects: SubjectMeta[],
  teacherCapacities: TeacherCapacity[]
): TeacherProfile[] {
  const byDept = new Map<string, SubjectMeta[]>();
  for (const s of subjects) {
    const arr = byDept.get(s.department) ?? [];
    arr.push(s);
    byDept.set(s.department, arr);
  }

  const capMap = new Map(teacherCapacities.map((c) => [c.department, c]));
  const profiles: TeacherProfile[] = [];
  let seq = 1;

  for (const [dept, deptSubjects] of byDept.entries()) {
    const cap = capMap.get(dept);
    const count = Math.max(1, cap?.teacherCount ?? 1);
    const maxHours = cap?.standardHoursPerTeacher ?? 16;

    // 과학 교과처럼 4개 이상 과목이 있고 교사 수가 과목 수와 비슷하면 전공별 1:1 분할 + 진로선택 연계
    if (dept === '과학' && count >= 2 && deptSubjects.length >= 2) {
      const buckets: string[][] = Array.from({ length: count }, () => []);
      deptSubjects.forEach((s, idx) => {
        buckets[idx % count].push(s.id);
      });
      buckets.forEach((subjIds, idx) => {
        if (subjIds.length === 0) {
          // 여분 교사는 전체 과학 과목 지원 가능
          profiles.push({
            id: `T${String(seq++).padStart(2, '0')}`,
            name: `${dept}교사${idx + 1}`,
            department: dept,
            subjectIds: deptSubjects.map((s) => s.id),
            maxHours,
          });
        } else {
          const leadName = deptSubjects.find((s) => s.id === subjIds[0])?.name ?? `${dept}${idx + 1}`;
          profiles.push({
            id: `T${String(seq++).padStart(2, '0')}`,
            name: `${leadName.slice(0, 2)}담당${idx + 1}`,
            department: dept,
            subjectIds: subjIds,
            maxHours,
          });
        }
      });
    } else {
      const allIds = deptSubjects.map((s) => s.id);
      for (let i = 0; i < count; i++) {
        profiles.push({
          id: `T${String(seq++).padStart(2, '0')}`,
          name: `${dept}교사${String.fromCharCode(65 + i)}`,
          department: dept,
          subjectIds: [...allIds],
          maxHours,
        });
      }
    }
  }

  return profiles;
}

/**
 * 개별 교사 프로필 목록으로부터 교과별 가용 교원 시수표(TeacherCapacity[])를 동기화합니다.
 */
export function syncDepartmentCapacitiesFromTeachers(
  teachers: TeacherProfile[],
  existingCapacities: TeacherCapacity[]
): TeacherCapacity[] {
  const byDept = new Map<string, TeacherProfile[]>();
  for (const t of teachers) {
    const list = byDept.get(t.department) ?? [];
    list.push(t);
    byDept.set(t.department, list);
  }

  const existingMap = new Map(existingCapacities.map((c) => [c.department, c]));
  const allDepts = new Set([...existingMap.keys(), ...byDept.keys()]);
  const result: TeacherCapacity[] = [];

  for (const dept of allDepts) {
    const list = byDept.get(dept);
    const prev = existingMap.get(dept);
    if (list && list.length > 0) {
      const avgHours = Math.round(
        list.reduce((sum, t) => sum + t.maxHours, 0) / list.length
      );
      result.push({
        department: dept,
        teacherCount: list.length,
        standardHoursPerTeacher: avgHours,
        note: prev?.note ?? `개별 교사 ${list.length}명 연동`,
      });
    } else if (prev) {
      result.push(prev);
    }
  }

  return result;
}

function inferSubjectMeta(rawName: string, index: number): SubjectMeta {
  const cleaned = rawName.trim();
  const catalogMatch = ALL_KNOWN_SUBJECTS.find(
    (item) => item.name === cleaned || item.id.toLowerCase() === cleaned.toLowerCase()
  );
  if (catalogMatch) {
    return {
      ...catalogMatch,
      requiredRoomType: catalogMatch.requiredRoomType ?? '일반교실',
      overrideSections: null,
      isJointCurriculum: false,
    };
  }

  let department = '기타';
  let category: SubjectCategory = '일반선택';
  let credits = 3;
  let requiredRoomType = '일반교실';

  if (/수학|미적|확률|통계|기하|대수|경제\s*수학/.test(cleaned)) {
    department = '수학';
    credits = /기하|경제\s*수학|미적분Ⅱ|미적분2/.test(cleaned) ? 3 : 4;
    if (/기하|심화|실용|미적분Ⅱ|경제/.test(cleaned)) category = '진로선택';
  } else if (/물리|화학|생명|지구|과학|역학|물질|세포|생태/.test(cleaned)) {
    department = '과학';
    requiredRoomType = '과학실험실';
    if (/Ⅱ|2|융합|실험|역학|물질|세포|시스템/.test(cleaned)) category = '진로선택';
  } else if (/사회|윤리|정치|법|경제|지리|역사|세계사|동아시아|여행/.test(cleaned)) {
    department = '사회';
    if (/여행|문제|탐구|정치$|법과/.test(cleaned)) category = '진로선택';
  } else if (/영어|영미/.test(cleaned)) {
    department = '영어';
    requiredRoomType = '어학실';
    if (/심화|영미|진로/.test(cleaned)) category = '진로선택';
  } else if (/국어|화법|작문|독서|언어|매체|문학|고전/.test(cleaned)) {
    department = '국어';
    if (/고전|심화/.test(cleaned)) category = '진로선택';
  } else if (/일본|중국|프랑스|독일|스페인|한문/.test(cleaned)) {
    department = '제2외국어';
  } else if (/정보|프로그래밍|인공지능|데이터|소프트웨어|AI/i.test(cleaned)) {
    department = '정보';
    category = '진로선택';
    requiredRoomType = '컴퓨터실';
  }

  const slug = `SUBJ_${String(index + 1).padStart(2, '0')}`;
  return {
    id: slug,
    name: cleaned,
    department,
    category,
    credits,
    requiredRoomType,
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
  const normalizedAliasMap = new Map<string, string>();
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
      const rawToken = rawChoice.trim();
      if (!rawToken) continue;

      // ID 직접 일치 우선 확인, 아니면 표기 변형 정규화 수행
      let subj = subjectById.get(rawToken) ?? subjectByName.get(rawToken);
      if (!subj) {
        const { canonical, wasNormalized } = normalizeSubjectNameToken(rawToken);
        if (wasNormalized) {
          normalizedAliasMap.set(rawToken, canonical);
        }
        subj = subjectById.get(canonical) ?? subjectByName.get(canonical);
        if (!subj) {
          subj = inferSubjectMeta(canonical, customIdx++);
          subjectById.set(subj.id, subj);
          subjectByName.set(subj.name, subj);
        }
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
  const normalizedAliases = Array.from(normalizedAliasMap.entries()).map(([raw, canonical]) => ({
    raw,
    canonical,
  }));

  return {
    anonymizedStudents,
    localStudentMap,
    subjects,
    piiRemovedCount: localStudentMap.size,
    warnings,
    normalizedAliases,
  };
}

/**
 * 업로드된 CSV의 헤더와 상위 샘플 행을 검사하고, 자동 추천 컬럼 매핑을 반환합니다.
 */
export function inspectDemandCsvHeaders(csvText: string): CsvHeaderInspection {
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

  return {
    headers,
    sampleRows: parsed.data.slice(0, 4),
    rowCount: parsed.data.length,
    suggestedMapping: {
      idHeader,
      nameHeader,
      combinedChoicesHeader,
      choiceColumns,
    },
  };
}

/**
 * 리로스쿨·나이스·구글폼 선택과목 수요조사 CSV 문자열을 파싱하여
 * Zero-PII 게이트를 통과한 익명 데이터와 로컬 실명 맵을 반환합니다.
 */
export function parseDemandSurveyCsv(
  csvText: string,
  existingSubjects?: SubjectMeta[],
  customMapping?: CsvColumnMapping
): AnonymizationResult {
  const cleanedCsv = csvText.replace(/^\uFEFF/, '').trim();
  const parsed = Papa.parse<Record<string, string>>(cleanedCsv, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });

  const headers = parsed.meta.fields ?? [];
  const idHeader =
    customMapping?.idHeader !== undefined
      ? customMapping.idHeader || undefined
      : headers.find((h) => /^(학번|학생번호|번호|student_?id|id)$/i.test(h)) ?? headers[0];
  const nameHeader =
    customMapping?.nameHeader !== undefined
      ? customMapping.nameHeader || undefined
      : headers.find((h) => /^(성명|이름|학생명|name)$/i.test(h));
  const combinedChoicesHeader =
    customMapping?.combinedChoicesHeader !== undefined
      ? customMapping.combinedChoicesHeader || undefined
      : headers.find((h) =>
          /^(선택과목목록|선택과목|과목목록|choices|subjects)$/i.test(h)
        );

  const choiceColumns =
    customMapping?.choiceColumns ??
    headers.filter(
      (h) =>
        h !== idHeader &&
        h !== nameHeader &&
        h !== combinedChoicesHeader &&
        !/^(학년|반|번호|타임스탬프|timestamp|비고|계열|희망진로|이메일|email)$/i.test(h)
    );

  const rawRows: StudentRawRow[] = parsed.data.map((record, i) => {
    const studentId = (idHeader ? record[idHeader] : '')?.trim() || `${20101 + i}`;
    const name =
      (nameHeader ? record[nameHeader] : '')?.trim() || `학생${String(i + 1).padStart(3, '0')}`;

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
      teacherCount:
        Number.isFinite(teacherCountRaw) && teacherCountRaw >= 0 ? Math.round(teacherCountRaw) : 1,
      standardHoursPerTeacher:
        Number.isFinite(stdHoursRaw) && stdHoursRaw > 0 ? Math.round(stdHoursRaw) : 16,
      note: note || undefined,
    });
  }
  return results;
}

/**
 * 개별 교사 담당과목 CSV 파싱 (`교사명,교과,담당과목,최대시수,비고`)
 */
export function parseTeacherProfilesCsv(
  csvText: string,
  subjects: SubjectMeta[]
): TeacherProfile[] {
  const cleanedCsv = csvText.replace(/^\uFEFF/, '').trim();
  const parsed = Papa.parse<Record<string, string>>(cleanedCsv, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });

  const subjByName = new Map(subjects.map((s) => [s.name, s.id]));
  const subjById = new Map(subjects.map((s) => [s.id, s.id]));

  const results: TeacherProfile[] = [];
  parsed.data.forEach((row, idx) => {
    const name = (row['교사명'] ?? row['성명'] ?? row['name'] ?? '').trim();
    const department = (row['교과'] ?? row['교과군'] ?? row['department'] ?? '').trim();
    if (!name || !department) return;

    const rawSubjects = (row['담당과목'] ?? row['과목'] ?? row['subjects'] ?? '').trim();
    const tokens = rawSubjects
      .split(/[,;|/]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const subjectIds: string[] = [];
    for (const tok of tokens) {
      const { canonical } = normalizeSubjectNameToken(tok);
      const foundId = subjById.get(tok) ?? subjByName.get(tok) ?? subjByName.get(canonical);
      if (foundId && !subjectIds.includes(foundId)) {
        subjectIds.push(foundId);
      }
    }

    // 담당과목 미지정 시 해당 교과 전체 과목 매핑
    if (subjectIds.length === 0) {
      for (const s of subjects) {
        if (s.department === department) subjectIds.push(s.id);
      }
    }

    const maxHoursRaw = Number(row['최대시수'] ?? row['기준시수'] ?? row['maxHours'] ?? 16);
    results.push({
      id: `T${String(idx + 1).padStart(2, '0')}`,
      name,
      department,
      subjectIds,
      maxHours: Number.isFinite(maxHoursRaw) && maxHoursRaw > 0 ? Math.round(maxHoursRaw) : 16,
      note: (row['비고'] ?? row['note'] ?? '').trim() || undefined,
    });
  });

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
 * - 기본값: 2022 개정 교육과정 (2015 개정 프리셋 전환 지원)
 * - 개별 교사별 담당 과목 매핑(TeacherProfile[]) 함께 반환
 */
export function generateRealisticSampleDataset(
  studentCount = 300,
  seed = 20260302,
  curriculumVersion: CurriculumVersion = '2022'
): {
  anonymizedStudents: AnonymizedStudent[];
  localStudentMap: LocalStudentMap;
  subjects: SubjectMeta[];
  teacherCapacities: TeacherCapacity[];
  teachers: TeacherProfile[];
  rawRows: StudentRawRow[];
  curriculumVersion: CurriculumVersion;
} {
  const rng = mulberry32(seed);
  const catalog =
    curriculumVersion === '2015' ? CURRICULUM_2015_CATALOG : CURRICULUM_2022_CATALOG;
  const subjects: SubjectMeta[] = catalog.map((item) => ({
    ...item,
    requiredRoomType: item.requiredRoomType ?? '일반교실',
    overrideSections: null,
    isJointCurriculum: false,
  }));

  // 5개 진로 트랙별 선택 가중치 (택3)
  const tracks: { weight: number; pools: [string, number][] }[] =
    curriculumVersion === '2015'
      ? [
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
        ]
      : [
          // 2022 개정 교육과정 트랙 (소인수 후보: 역학과 에너지, 세계시민과 지리, 중국어 포함)
          {
            weight: 0.30,
            pools: [
              ['CALC1', 36],
              ['ALG', 24],
              ['PHY', 36],
              ['CHEM', 30],
              ['GEOM', 18],
              ['EARTH', 15],
              ['AIBASIC', 16],
              ['MECH', 5],
            ],
          },
          {
            weight: 0.22,
            pools: [
              ['BIO', 42],
              ['CHEM', 38],
              ['CALC1', 28],
              ['ALG', 22],
              ['PROB', 20],
              ['EARTH', 14],
              ['ENG_RW', 12],
            ],
          },
          {
            weight: 0.26,
            pools: [
              ['PROB', 36],
              ['ALG', 22],
              ['SOC', 38],
              ['ETHICS', 30],
              ['ECON', 24],
              ['POL', 22],
              ['ENG_RW', 18],
              ['WGEO', 4],
            ],
          },
          {
            weight: 0.12,
            pools: [
              ['ENG_RW', 36],
              ['SOC', 28],
              ['ETHICS', 24],
              ['JPN', 26],
              ['CHN', 7],
              ['PROB', 20],
              ['WGEO', 4],
            ],
          },
          {
            weight: 0.10,
            pools: [
              ['AIBASIC', 38],
              ['PROB', 26],
              ['CALC1', 24],
              ['PHY', 18],
              ['ECON', 20],
              ['SOC', 18],
              ['GEOM', 14],
              ['JPN', 10],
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
  const teachers = (
    curriculumVersion === '2015' ? DEFAULT_TEACHER_PROFILES_2015 : DEFAULT_TEACHER_PROFILES_2022
  ).map((t) => ({ ...t, subjectIds: [...t.subjectIds] }));

  return {
    anonymizedStudents: anonymized.anonymizedStudents,
    localStudentMap: anonymized.localStudentMap,
    subjects: anonymized.subjects,
    teacherCapacities: syncDepartmentCapacitiesFromTeachers(teachers, DEFAULT_TEACHER_CAPACITIES),
    teachers,
    rawRows,
    curriculumVersion,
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

export function buildSampleTeacherProfilesCsvString(
  teachers: TeacherProfile[],
  subjects: SubjectMeta[]
): string {
  const nameMap = new Map(subjects.map((s) => [s.id, s.name]));
  const header = '교사명,교과,담당과목,최대시수,비고';
  const lines = teachers.map((t) => {
    const subjStr = t.subjectIds.map((id) => nameMap.get(id) ?? id).join('/');
    return `${t.name},${t.department},${subjStr},${t.maxHours},${t.note ?? ''}`;
  });
  return `\uFEFF${header}\n${lines.join('\n')}\n`;
}
