export type SubjectCategory = '일반선택' | '진로선택' | '융합선택' | '교양' | '기타';
export type CurriculumVersion = '2022' | '2015';
export type HwpxTemplateMode = 'committee' | 'draft';

export interface SubjectMeta {
  id: string;
  name: string;
  department: string;
  category: SubjectCategory;
  credits: number;
  /** 필요 교실/특별실 유형 (기본 '일반교실') */
  requiredRoomType?: string;
  overrideSections?: number | null;
  isJointCurriculum?: boolean;
}

export interface TeacherCapacity {
  department: string;
  teacherCount: number;
  standardHoursPerTeacher: number;
  note?: string;
}

/** 개별 교사별 담당 과목 매핑 프로필 */
export interface TeacherProfile {
  id: string; // e.g., 'T01'
  name: string; // e.g., '김물리' (로컬 표시용, API에는 id만 전달)
  department: string;
  /** 담당 가능한 과목 ID 목록 */
  subjectIds: string[];
  /** 주당 최대/기준 시수 */
  maxHours: number;
  /** 타 학년(1학년 공통·3학년 선택 등) 기배정 시수 */
  otherGradeHours?: number;
  /** 배정 불가 이동수업 블록 인덱스 목록 (0=A, 1=B, ... — 순회·시간강사·타학년 고정시수 반영) */
  unavailableBlocks?: number[];
  note?: string;
}

/** 다학년 통합 시수 풀용 타 학년(1학년 공통 + 3학년 선택 등) 시수 배분 */
export interface OtherGradeWorkload {
  department: string;
  /** 1학년 공통과목 필요 시수 */
  grade1CommonHours: number;
  /** 타 학년(예: 3학년) 선택과목 필요 시수 */
  otherElectiveHours: number;
  /** 타 학년 포함 교과 전체 가용 교사 수 (미지정 시 현재 학년 교사 수 사용) */
  schoolTotalTeachers?: number;
}

/** 2022 개정 192학점 이수 검증을 위한 학교 기본(기이수+필수) 학점 프로필 */
export interface GraduationCreditBaseline {
  /** 현재 학년/학기 선택과목 목표 최소 학점 (예: 9학점 = 3과목×3학점) */
  targetMinElectiveCredits: number;
  /** 현재 학년/학기 선택과목 목표 최대 학점 (예: 12학점) */
  targetMaxElectiveCredits: number;
  /** 1학년 공통 + 필수과목으로 확보되는 교과군별 기본 학점 (교과군명 -> 학점) */
  completedByGroup: Record<string, number>;
  /** 3개년 누적 예상 총 학점 중 본 선택과목군 외 고정 학점(공통+창체+기타 학기) */
  otherFixedTotalCredits: number;
}

export interface RoomCapacity {
  roomType: string;
  count: number;
}

export interface StudentRawRow {
  studentId: string;
  name: string;
  choices: string[];
}

export interface AnonymizedStudent {
  anonId: string; // S001 ~ S400
  choices: string[]; // SubjectMeta.id[]
}

export interface LocalStudentIdentity {
  studentId: string;
  name: string;
}

export type LocalStudentMap = Map<string, LocalStudentIdentity>;

export interface SimulationConfig {
  maxClassSize: number; // 22 ~ 30 (default 26)
  smallClassThreshold: number; // 8 ~ 15 (default 13)
  blockCount: number; // 3 ~ 6 (default 4)
  deepOptimization: boolean;
  schoolName: string;
  academicYear: string;
  gradeLabel: string;
  /** 교육과정 프리셋 버전 (기본 2022 개정) */
  curriculumVersion?: CurriculumVersion;
  /** 블록별 허용 학점 제한 (예: { 0: [4], 1: [3] }, 미지정 또는 빈 배열이면 전체 허용) */
  blockAllowedCredits?: Record<number, number[]>;
  /** 교실·특별실 유형별 동시 수용 실수 */
  roomCapacities?: RoomCapacity[];
  /** 홈베이스·자습실 동시 수용 가능 좌석 수 (공강 학생 관리용, 기본 90명) */
  homebaseCapacity?: number;
  /** 솔버 목적함수에 홈베이스 공강 초과 최소화 페널티 반영 여부 */
  optimizeHomebaseOverflow?: boolean;
  /** 다학년 통합 시수 풀 설정 */
  otherGradeWorkloads?: OtherGradeWorkload[];
  /** 2022 개정 192학점 졸업 이수 검증 기준 프로필 */
  graduationBaseline?: GraduationCreditBaseline;
  /** .hwpx 출력 공문서 양식 ('committee': 심의보고서+가정통신문, 'draft': 행안부 기안문) */
  hwpxTemplateMode?: HwpxTemplateMode;
}

export interface SubjectDemandSummary {
  subject: SubjectMeta;
  applicantCount: number;
  recommendedSections: number;
  effectiveSections: number;
  avgClassSize: number;
  isSmallClass: boolean;
  isJointCurriculum: boolean;
  requiredHours: number;
}

export interface DepartmentWorkload {
  department: string;
  subjectCount: number;
  totalSections: number;
  requiredHours: number;
  availableHours: number;
  teacherCount: number;
  standardHoursPerTeacher: number;
  /** availableHours - requiredHours (positive: 여유, negative: 부족) */
  balanceHours: number;
  /** 부족 시수 (>= 0) */
  shortageHours: number;
  /** 권고 시간강사/기간제 환산 인원 */
  recommendedInstructors: number;
}

export interface CoSelectionPair {
  subjectAId: string;
  subjectBId: string;
  subjectAName: string;
  subjectBName: string;
  count: number;
  isSingleSectionRisk: boolean;
}

export interface CoSelectionMatrix {
  subjectIds: string[];
  subjectNames: string[];
  matrix: number[][];
  maxOffDiagonal: number;
  topPairs: CoSelectionPair[];
}

export interface DemandAnalysisResult {
  totalStudents: number;
  avgChoicesPerStudent: number;
  subjectSummaries: SubjectDemandSummary[];
  departmentWorkloads: DepartmentWorkload[];
  coSelectionMatrix: CoSelectionMatrix;
  totalSections: number;
  totalRequiredHours: number;
  totalShortageHours: number;
  smallClassSubjects: SubjectDemandSummary[];
}

export interface SectionPlacement {
  sectionId: string; // e.g., "PHY1-1"
  subjectId: string;
  sectionIndex: number; // 1-based
  blockIndex: number; // 0-based (0 = A, 1 = B, ...)
  /** 특정 블록 고정(Pin/Lock): 재최적화 시 블록 위치 유지 */
  locked?: boolean;
  /** 수동 또는 자동 배정된 개별 교사 ID */
  assignedTeacherId?: string;
}

export interface StudentBlockSlot {
  subjectId: string;
  sectionId: string;
}

export interface StudentAssignment {
  anonId: string;
  blockAssignments: Record<number, StudentBlockSlot>;
  unassignedSubjects: string[];
  hasConflict: boolean;
  conflictReason?: string;
}

export interface TeacherSimultaneousViolation {
  department: string;
  blockIndex: number;
  concurrentSections: number;
  teacherCount: number;
  sectionIds: string[];
}

export interface IndividualTeacherViolation {
  teacherId: string;
  teacherName: string;
  department: string;
  blockIndex: number;
  concurrentSections: number;
  sectionIds: string[];
}

export interface TeacherUnavailableViolation {
  teacherId: string;
  teacherName: string;
  department: string;
  blockIndex: number;
  sectionId: string;
}

export interface TeacherOverloadViolation {
  teacherId: string;
  teacherName: string;
  department: string;
  otherGradeHours: number;
  assignedHours: number;
  totalHours: number;
  maxHours: number;
  excessHours: number;
}

export interface CreditBlockViolation {
  sectionId: string;
  subjectId: string;
  subjectName: string;
  subjectCredits: number;
  blockIndex: number;
  allowedCredits: number[];
}

export interface RoomViolation {
  roomType: string;
  blockIndex: number;
  usedRooms: number;
  capacity: number;
  sectionIds: string[];
}

export interface TeacherWorkloadSummary {
  teacherId: string;
  teacherName: string;
  department: string;
  assignedSections: number;
  assignedHours: number;
  maxHours: number;
  balanceHours: number;
  sectionIds: string[];
  subjectNames: string[];
}

export interface OverCapacitySection {
  sectionId: string;
  subjectId: string;
  assigned: number;
  capacity: number;
  overflow: number;
}

export interface BottleneckSubject {
  subjectId: string;
  subjectName: string;
  conflictContribution: number;
}

export interface ConflictReport {
  totalStudents: number;
  conflictFreeStudents: number;
  conflictStudents: number;
  conflictRate: number;
  studentAssignments: StudentAssignment[];
  sectionLoads: Record<string, number>;
  overCapacitySections: OverCapacitySection[];
  teacherViolations: TeacherSimultaneousViolation[];
  /** 개별 교사 동시수업 위반 */
  individualTeacherViolations: IndividualTeacherViolation[];
  /** 개별 교사 불가 블록 배정 위반 */
  teacherUnavailableViolations: TeacherUnavailableViolation[];
  /** 전 학년(타 학년 기배정 + 현재 선택) 합산 최대 시수 초과 교사 목록 */
  teacherOverloadViolations: TeacherOverloadViolation[];
  /** 블록별 허용 학점 불일치 위반 */
  creditBlockViolations: CreditBlockViolation[];
  /** 특별실/교실 동시 수용 초과 위반 */
  roomViolations: RoomViolation[];
  /** 담당 가능 교사가 매핑되지 않은 분반 ID 목록 */
  unassignedTeacherSections: string[];
  /** 자동/수동 매핑된 분반별 담당 교사 ID 맵 (sectionId -> teacherId) */
  resolvedSectionTeachers: Record<string, string>;
  /** 개별 교사별 시수 배정 집계 */
  teacherWorkloads: TeacherWorkloadSummary[];
  bottleneckSubjects: BottleneckSubject[];
  loadStdDev: number;
}

export type ScenarioKey = 'current' | 'expand' | 'joint';

export interface BlockScenario {
  key: ScenarioKey;
  title: string;
  subtitle: string;
  description: string;
  placements: SectionPlacement[];
  expandedSubjects: { subjectId: string; subjectName: string; addedSections: number }[];
  jointSubjects: { subjectId: string; subjectName: string }[];
  source: 'offline' | 'gemini' | 'manual';
  rationale?: string;
  pythonSummary?: string;
  verification: ConflictReport;
}

export interface CommitteeReport {
  committeeOpinion: string;
  smallClassMeasures: string;
  teacherSupplyRecommendations: string;
  parentNoticeTitle: string;
  parentNoticeBody: string;
  parentNoticeSchedule: string;
  generatedAt: string;
  source: 'offline' | 'gemini' | 'edited';
}

export interface DemandSnapshot {
  id: string;
  label: string;
  createdAt: string;
  studentCount: number;
  subjects: SubjectMeta[];
  teacherCapacities: TeacherCapacity[];
  teachers?: TeacherProfile[];
  anonymizedStudents: AnonymizedStudent[];
  config: SimulationConfig;
}

export interface ConflictSwapSuggestion {
  dropSubjectId: string;
  dropSubjectName: string;
  addSubjectId: string;
  addSubjectName: string;
  addDepartment: string;
  targetBlockIndex: number;
  targetSectionId: string;
  remainingSeats: number;
  sameDepartment: boolean;
  sameCategory: boolean;
  counselingNote: string;
}

export interface MultiGradeDepartmentPool {
  department: string;
  schoolTotalTeachers: number;
  standardHoursPerTeacher: number;
  totalAvailableHours: number;
  grade1CommonHours: number;
  currentGradeElectiveHours: number;
  otherElectiveHours: number;
  combinedRequiredHours: number;
  combinedBalanceHours: number;
  combinedShortageHours: number;
  recommendedTotalInstructors: number;
}

export interface OverloadedTeacherAlert {
  teacherId: string;
  teacherName: string;
  department: string;
  otherGradeHours: number;
  currentElectiveHours: number;
  totalHours: number;
  maxHours: number;
  excessHours: number;
}

export interface MultiGradePoolReport {
  departments: MultiGradeDepartmentPool[];
  totalCombinedRequiredHours: number;
  totalCombinedAvailableHours: number;
  totalCombinedShortageHours: number;
  overloadedTeachers: OverloadedTeacherAlert[];
}

export interface StudentGraduationAudit {
  anonId: string;
  chosenCredits: number;
  projectedTotalCredits: number;
  /** 선택학점 범위 미달/초과 여부 */
  creditRangeStatus: 'ok' | 'under' | 'over';
  /** 교과군별 필수 이수 학점 부족 목록 */
  shortfallGroups: { group: string; current: number; required: number; gap: number }[];
  /** 선수 권장 과목(위계) 유의 안내 */
  prerequisiteWarnings: string[];
  hasRisk: boolean;
}

export interface GraduationAuditReport {
  totalStudents: number;
  compliantStudents: number;
  atRiskStudents: number;
  complianceRate: number;
  underCreditCount: number;
  overCreditCount: number;
  prerequisiteWarningCount: number;
  groupShortfallCounts: Record<string, number>;
  studentAudits: StudentGraduationAudit[];
}

export interface FreeBlockSlotStat {
  blockIndex: number;
  freeStudentCount: number;
  assignedStudentCount: number;
  homebaseCapacity: number;
  overflowCount: number;
  utilizationPct: number;
  freeStudentAnonIds: string[];
}

export interface FreeBlockDistributionReport {
  totalStudents: number;
  studentsWithFreeBlock: number;
  homebaseCapacity: number;
  peakFreeCount: number;
  peakBlockIndex: number;
  overflowBlocks: FreeBlockSlotStat[];
  slots: FreeBlockSlotStat[];
  freeStdDev: number;
}

export interface StudentChoiceChangeLog {
  id: string;
  timestamp: string;
  anonId: string;
  droppedSubjectId: string;
  droppedSubjectName: string;
  addedSubjectId: string;
  addedSubjectName: string;
  note: string;
}

export interface WorkspaceDraftRecord {
  id: string;
  savedAt: string;
  dataSourceLabel: string;
  bundleJson: string;
}

export const DEFAULT_ROOM_CAPACITIES: RoomCapacity[] = [
  { roomType: '일반교실', count: 14 },
  { roomType: '과학실험실', count: 4 },
  { roomType: '컴퓨터실', count: 1 },
  { roomType: '어학실', count: 2 },
];

export const BLOCK_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

export function getBlockLabel(blockIndex: number): string {
  return BLOCK_LABELS[blockIndex] ?? `B${blockIndex + 1}`;
}
