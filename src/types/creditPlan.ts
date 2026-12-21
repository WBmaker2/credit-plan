export type SubjectCategory = '일반선택' | '진로선택' | '융합선택' | '교양' | '기타';

export interface SubjectMeta {
  id: string;
  name: string;
  department: string;
  category: SubjectCategory;
  credits: number;
  overrideSections?: number | null;
  isJointCurriculum?: boolean;
}

export interface TeacherCapacity {
  department: string;
  teacherCount: number;
  standardHoursPerTeacher: number;
  note?: string;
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
  anonymizedStudents: AnonymizedStudent[];
  config: SimulationConfig;
}

export const BLOCK_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

export function getBlockLabel(blockIndex: number): string {
  return BLOCK_LABELS[blockIndex] ?? `B${blockIndex + 1}`;
}
