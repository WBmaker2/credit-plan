/// <reference lib="webworker" />
import type {
  AnonymizedStudent,
  BlockScenario,
  DemandAnalysisResult,
  ScenarioKey,
  SectionPlacement,
  SimulationConfig,
  SubjectMeta,
  TeacherCapacity,
  TeacherProfile,
} from '../types/creditPlan';
import {
  solveAllScenariosOffline,
  type OfflineSolverMode,
} from '../services/analyzer/localBlockSolver';

export interface SolverWorkerRequest {
  requestId: number;
  subjects: SubjectMeta[];
  teacherCapacities: TeacherCapacity[];
  teachers: TeacherProfile[];
  students: AnonymizedStudent[];
  analysis: DemandAnalysisResult;
  config: SimulationConfig;
  lockedPlacements: SectionPlacement[];
  mode: OfflineSolverMode;
}

export type SolverWorkerResponse =
  | { type: 'progress'; requestId: number; percent: number; stageLabel: string }
  | { type: 'done'; requestId: number; scenarios: Record<ScenarioKey, BlockScenario> }
  | { type: 'error'; requestId: number; message: string };

const ctx: DedicatedWorkerGlobalScope = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (event: MessageEvent<SolverWorkerRequest>) => {
  const req = event.data;
  try {
    const scenarios = solveAllScenariosOffline(
      req.subjects,
      req.teacherCapacities,
      req.students,
      req.analysis,
      req.config,
      {
        teachers: req.teachers,
        lockedPlacements: req.lockedPlacements,
        mode: req.mode,
        onProgress: (percent, stageLabel) => {
          const msg: SolverWorkerResponse = {
            type: 'progress',
            requestId: req.requestId,
            percent,
            stageLabel,
          };
          ctx.postMessage(msg);
        },
      }
    );

    const doneMsg: SolverWorkerResponse = {
      type: 'done',
      requestId: req.requestId,
      scenarios,
    };
    ctx.postMessage(doneMsg);
  } catch (err) {
    const errMsg: SolverWorkerResponse = {
      type: 'error',
      requestId: req.requestId,
      message: err instanceof Error ? err.message : '워커 솔버 실행 중 오류가 발생했습니다.',
    };
    ctx.postMessage(errMsg);
  }
};
