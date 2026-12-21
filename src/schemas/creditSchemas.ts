import { z } from 'zod';

export const SectionPlacementSchema = z.object({
  subjectId: z.string().min(1),
  sectionIndex: z.number().int().min(1),
  blockIndex: z.number().int().min(0).max(5),
});

export const GeminiScenarioPayloadSchema = z.object({
  placements: z.array(SectionPlacementSchema),
  expandedSubjects: z
    .array(
      z.object({
        subjectId: z.string().min(1),
        addedSections: z.number().int().min(1).max(3),
      })
    )
    .optional()
    .default([]),
  jointSubjects: z.array(z.string()).optional().default([]),
  rationale: z.string().optional().default(''),
  estimatedConflictStudents: z.number().int().min(0).optional(),
});

export const Stage1BlockScenariosSchema = z.object({
  scenarioCurrent: GeminiScenarioPayloadSchema,
  scenarioExpand: GeminiScenarioPayloadSchema,
  scenarioJoint: GeminiScenarioPayloadSchema,
  optimizationSummary: z.string().optional().default(''),
});

export type Stage1BlockScenariosOutput = z.infer<typeof Stage1BlockScenariosSchema>;

export const Stage2CommitteeReportSchema = z.object({
  committeeOpinion: z.string().min(1),
  smallClassMeasures: z.string().min(1),
  teacherSupplyRecommendations: z.string().min(1),
  parentNoticeTitle: z.string().min(1),
  parentNoticeBody: z.string().min(1),
  parentNoticeSchedule: z.string().min(1),
});

export type Stage2CommitteeReportOutput = z.infer<typeof Stage2CommitteeReportSchema>;

const scenarioJsonSchemaNode = {
  type: 'object',
  properties: {
    placements: {
      type: 'array',
      description: '개설되는 모든 과목 분반의 이동수업 블록 배치 목록',
      items: {
        type: 'object',
        properties: {
          subjectId: { type: 'string', description: '과목 고유 ID' },
          sectionIndex: { type: 'integer', description: '분반 번호 (1부터 시작)' },
          blockIndex: { type: 'integer', description: '블록 인덱스 (0=A, 1=B, 2=C, ...)' },
        },
        required: ['subjectId', 'sectionIndex', 'blockIndex'],
      },
    },
    expandedSubjects: {
      type: 'array',
      description: '분반이 추가 증설된 병목 과목 목록',
      items: {
        type: 'object',
        properties: {
          subjectId: { type: 'string' },
          addedSections: { type: 'integer' },
        },
        required: ['subjectId', 'addedSections'],
      },
    },
    jointSubjects: {
      type: 'array',
      description: '공동교육과정·온라인학교로 분리된 소인수 과목 ID 목록',
      items: { type: 'string' },
    },
    rationale: {
      type: 'string',
      description: '해당 시나리오의 배치 근거와 충돌 최소화 전략 요약 (한국어)',
    },
    estimatedConflictStudents: {
      type: 'integer',
      description: 'Python 이분매칭으로 산출한 예상 충돌 학생 수',
    },
  },
  required: ['placements', 'rationale'],
};

export const creditBlockScenariosJsonSchema = {
  type: 'object',
  properties: {
    scenarioCurrent: scenarioJsonSchemaNode,
    scenarioExpand: scenarioJsonSchemaNode,
    scenarioJoint: scenarioJsonSchemaNode,
    optimizationSummary: {
      type: 'string',
      description: '3종 시나리오 비교 요약 및 교육과정부장 권고안 (한국어)',
    },
  },
  required: ['scenarioCurrent', 'scenarioExpand', 'scenarioJoint', 'optimizationSummary'],
};

export const committeeReportJsonSchema = {
  type: 'object',
  properties: {
    committeeOpinion: {
      type: 'string',
      description: '교육과정위원회 과목 개설 및 이동수업 편성 적정성 종합 심의 소견 (한국어 공문 어조)',
    },
    smallClassMeasures: {
      type: 'string',
      description: '소인수 과목 공동교육과정·온라인학교·거점학교 연계 운영 대책 (한국어)',
    },
    teacherSupplyRecommendations: {
      type: 'string',
      description: '교과별 교원 시수 과부족 분석 및 시간강사·기간제·순회교사 수급 권고 (한국어)',
    },
    parentNoticeTitle: {
      type: 'string',
      description: '학생·학부모 수강신청 확정 안내 가정통신문 제목',
    },
    parentNoticeBody: {
      type: 'string',
      description: '학생·학부모 대상 과목 개설 결과 및 이동수업 안내 본문 (한국어 정중한 안내문)',
    },
    parentNoticeSchedule: {
      type: 'string',
      description: '수강 정정 기간, 공동교육과정 신청 일정 등 후속 일정 안내',
    },
  },
  required: [
    'committeeOpinion',
    'smallClassMeasures',
    'teacherSupplyRecommendations',
    'parentNoticeTitle',
    'parentNoticeBody',
    'parentNoticeSchedule',
  ],
};
