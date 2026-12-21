import { z } from 'zod';
import type {
  AnonymizedStudent,
  BlockScenario,
  CommitteeReport,
  DemandSnapshot,
  LocalStudentMap,
  ScenarioKey,
  SimulationConfig,
  StudentChoiceChangeLog,
  SubjectMeta,
  TeacherCapacity,
  TeacherProfile,
} from '../../types/creditPlan';
import { assertZeroPiiPayload } from '../privacy/studentAnonymizer';

const SubjectMetaSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  department: z.string().min(1),
  category: z.enum(['일반선택', '진로선택', '융합선택', '교양', '기타']),
  credits: z.number().int().min(1).max(8),
  requiredRoomType: z.string().optional(),
  overrideSections: z.number().int().min(0).max(20).nullable().optional(),
  isJointCurriculum: z.boolean().optional(),
});

const TeacherCapacitySchema = z.object({
  department: z.string().min(1),
  teacherCount: z.number().int().min(0),
  standardHoursPerTeacher: z.number().int().min(1),
  note: z.string().optional(),
});

const TeacherProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  department: z.string().min(1),
  subjectIds: z.array(z.string()),
  maxHours: z.number().int().min(1).max(30),
  otherGradeHours: z.number().int().min(0).max(30).optional(),
  unavailableBlocks: z.array(z.number().int().min(0).max(7)).optional(),
  note: z.string().optional(),
});

const OtherGradeWorkloadSchema = z.object({
  department: z.string().min(1),
  grade1CommonHours: z.number().int().min(0).max(200),
  otherElectiveHours: z.number().int().min(0).max(200),
  schoolTotalTeachers: z.number().int().min(1).max(50).optional(),
});

const GraduationCreditBaselineSchema = z.object({
  targetMinElectiveCredits: z.number().int().min(1).max(30),
  targetMaxElectiveCredits: z.number().int().min(1).max(40),
  completedByGroup: z.record(z.string(), z.number().int().min(0).max(60)),
  otherFixedTotalCredits: z.number().int().min(0).max(220),
});

const StudentChoiceChangeLogSchema = z.object({
  id: z.string().min(1),
  timestamp: z.string(),
  anonId: z.string().min(1),
  droppedSubjectId: z.string().min(1),
  droppedSubjectName: z.string().min(1),
  addedSubjectId: z.string().min(1),
  addedSubjectName: z.string().min(1),
  note: z.string(),
});

const AnonymizedStudentSchema = z.object({
  anonId: z.string().min(1),
  choices: z.array(z.string()),
});

const RoomCapacitySchema = z.object({
  roomType: z.string().min(1),
  count: z.number().int().min(1),
});

const SimulationConfigSchema = z.object({
  maxClassSize: z.number().int().min(10).max(50),
  smallClassThreshold: z.number().int().min(1).max(30),
  blockCount: z.number().int().min(2).max(8),
  deepOptimization: z.boolean(),
  schoolName: z.string(),
  academicYear: z.string(),
  gradeLabel: z.string(),
  curriculumVersion: z.enum(['2022', '2015']).optional(),
  blockAllowedCredits: z.record(z.string(), z.array(z.number().int())).optional(),
  roomCapacities: z.array(RoomCapacitySchema).optional(),
  homebaseCapacity: z.number().int().min(10).max(500).optional(),
  optimizeHomebaseOverflow: z.boolean().optional(),
  otherGradeWorkloads: z.array(OtherGradeWorkloadSchema).optional(),
  graduationBaseline: GraduationCreditBaselineSchema.optional(),
  hwpxTemplateMode: z.enum(['committee', 'draft']).optional(),
});

const SavedPlacementSchema = z.object({
  sectionId: z.string().min(1),
  subjectId: z.string().min(1),
  sectionIndex: z.number().int().min(1),
  blockIndex: z.number().int().min(0),
  locked: z.boolean().optional(),
  assignedTeacherId: z.string().optional(),
});

const SavedScenarioStateSchema = z.object({
  key: z.enum(['current', 'expand', 'joint']),
  title: z.string(),
  subtitle: z.string(),
  description: z.string(),
  placements: z.array(SavedPlacementSchema),
  expandedSubjects: z.array(
    z.object({
      subjectId: z.string(),
      subjectName: z.string(),
      addedSections: z.number().int(),
    })
  ),
  jointSubjects: z.array(
    z.object({
      subjectId: z.string(),
      subjectName: z.string(),
    })
  ),
  source: z.enum(['offline', 'gemini', 'manual']),
  rationale: z.string().optional(),
});

const CommitteeReportSchema = z.object({
  committeeOpinion: z.string(),
  smallClassMeasures: z.string(),
  teacherSupplyRecommendations: z.string(),
  parentNoticeTitle: z.string(),
  parentNoticeBody: z.string(),
  parentNoticeSchedule: z.string(),
  generatedAt: z.string(),
  source: z.enum(['offline', 'gemini', 'edited']),
});

export const ProjectBundleSchema = z.object({
  format: z.literal('credit-plan-project'),
  version: z.string(),
  exportedAt: z.string(),
  dataSourceLabel: z.string(),
  config: SimulationConfigSchema,
  subjects: z.array(SubjectMetaSchema).min(1),
  teacherCapacities: z.array(TeacherCapacitySchema),
  teachers: z.array(TeacherProfileSchema).optional().default([]),
  anonymizedStudents: z.array(AnonymizedStudentSchema).min(1),
  activeScenarioKey: z.enum(['current', 'expand', 'joint']).default('current'),
  savedScenarios: z
    .object({
      current: SavedScenarioStateSchema,
      expand: SavedScenarioStateSchema,
      joint: SavedScenarioStateSchema,
    })
    .optional(),
  committeeReport: CommitteeReportSchema.nullable().optional(),
  choiceChangeLogs: z.array(StudentChoiceChangeLogSchema).optional().default([]),
});

export type CreditPlanProjectBundle = z.infer<typeof ProjectBundleSchema>;

export interface ExportedProjectBundleResult {
  blob: Blob;
  jsonText: string;
  filename: string;
  bundle: CreditPlanProjectBundle;
}

/**
 * 현재 시뮬레이션 전체 상태를 Zero-PII 협업 파일(`.creditplan.json`)로 직렬화합니다.
 * - 학생 실명·학번(LocalStudentMap)은 절대 포함되지 않으며, 직렬화 직전 assertZeroPiiPayload 런타임 검증을 수행합니다.
 * - 교육과정부장과 시간표 담당교사 간 시나리오·핀고정·개별교사 매핑 공유/백업에 사용합니다.
 */
export function exportZeroPiiProjectBundle(params: {
  dataSourceLabel: string;
  config: SimulationConfig;
  subjects: SubjectMeta[];
  teacherCapacities: TeacherCapacity[];
  teachers: TeacherProfile[];
  anonymizedStudents: AnonymizedStudent[];
  localStudentMap: LocalStudentMap;
  scenarios: Record<ScenarioKey, BlockScenario>;
  activeScenarioKey: ScenarioKey;
  committeeReport: CommitteeReport | null;
  choiceChangeLogs?: StudentChoiceChangeLog[];
  snapshots?: DemandSnapshot[];
}): ExportedProjectBundleResult {
  const {
    dataSourceLabel,
    config,
    subjects,
    teacherCapacities,
    teachers,
    anonymizedStudents,
    localStudentMap,
    scenarios,
    activeScenarioKey,
    committeeReport,
    choiceChangeLogs = [],
  } = params;

  const stripScenario = (sc: BlockScenario) => ({
    key: sc.key,
    title: sc.title,
    subtitle: sc.subtitle,
    description: sc.description,
    placements: sc.placements.map((p) => ({
      sectionId: p.sectionId,
      subjectId: p.subjectId,
      sectionIndex: p.sectionIndex,
      blockIndex: p.blockIndex,
      ...(p.locked ? { locked: true } : {}),
      ...(p.assignedTeacherId ? { assignedTeacherId: p.assignedTeacherId } : {}),
    })),
    expandedSubjects: sc.expandedSubjects,
    jointSubjects: sc.jointSubjects,
    source: sc.source,
    rationale: sc.rationale,
  });

  // Record<number, number[]> -> Record<string, number[]> for clean JSON schema
  const serializedAllowedCredits: Record<string, number[]> = {};
  if (config.blockAllowedCredits) {
    for (const [k, v] of Object.entries(config.blockAllowedCredits)) {
      if (v && v.length > 0) serializedAllowedCredits[String(k)] = [...v];
    }
  }

  const bundle: CreditPlanProjectBundle = {
    format: 'credit-plan-project',
    version: '4.0',
    exportedAt: new Date().toISOString(),
    dataSourceLabel,
    config: {
      ...config,
      blockAllowedCredits: serializedAllowedCredits,
    },
    subjects,
    teacherCapacities,
    teachers,
    anonymizedStudents,
    activeScenarioKey,
    savedScenarios: {
      current: stripScenario(scenarios.current),
      expand: stripScenario(scenarios.expand),
      joint: stripScenario(scenarios.joint),
    },
    committeeReport,
    choiceChangeLogs,
  };

  // Zero-PII 런타임 차단 검증
  assertZeroPiiPayload(bundle, localStudentMap);

  const jsonText = JSON.stringify(bundle, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const safeSchool = config.schoolName.replace(/[^\w가-힣-]/g, '') || 'CreditPlan';
  const datePart = new Date().toISOString().slice(0, 10);
  const filename = `${safeSchool}_고교학점제_협업프로젝트_${datePart}.creditplan.json`;

  return {
    blob,
    jsonText,
    filename,
    bundle,
  };
}

/**
 * `.creditplan.json` 파일 문자열을 Zod 스키마로 엄격 검증하여 복원합니다.
 */
export function parseProjectBundleJson(jsonText: string): {
  bundle: CreditPlanProjectBundle;
  restoredConfig: SimulationConfig;
} {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('올바른 JSON 형식이 아닙니다. .creditplan.json 파일을 확인해 주세요.');
  }

  const parsed = ProjectBundleSchema.safeParse(raw);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new Error(
      `프로젝트 파일 스키마 검증 실패: ${firstIssue?.path.join('.') || 'root'} — ${firstIssue?.message ?? '형식 오류'}`
    );
  }

  const bundle = parsed.data;
  const blockAllowedCredits: Record<number, number[]> = {};
  if (bundle.config.blockAllowedCredits) {
    for (const [k, v] of Object.entries(bundle.config.blockAllowedCredits)) {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 0 && v.length > 0) {
        blockAllowedCredits[idx] = [...v];
      }
    }
  }

  const restoredConfig: SimulationConfig = {
    ...bundle.config,
    blockAllowedCredits,
  };

  return {
    bundle,
    restoredConfig,
  };
}
