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
} from '../../types/creditPlan';
import {
  solveAllScenariosOffline,
  type OfflineSolverMode,
} from './localBlockSolver';
import type {
  SolverWorkerRequest,
  SolverWorkerResponse,
} from '../../workers/blockSolver.worker';

export interface WorkerSolveParams {
  subjects: SubjectMeta[];
  teacherCapacities: TeacherCapacity[];
  teachers: TeacherProfile[];
  students: AnonymizedStudent[];
  analysis: DemandAnalysisResult;
  config: SimulationConfig;
  lockedPlacements: SectionPlacement[];
  mode: OfflineSolverMode;
  onProgress?: (percent: number, stageLabel: string) => void;
}

export interface SolverJobHandle {
  promise: Promise<Record<ScenarioKey, BlockScenario>>;
  cancel: () => void;
}

let nextRequestId = 1;

/**
 * Web Worker 기반 비동기 솔버 실행기
 * - 메인 스레드를 전혀 블로킹하지 않고 SA+Tabu 심층 메타휴리스틱 및 실시간 재계산을 수행합니다.
 * - 진행률 스트리밍 및 즉시 중단(cancel)을 지원하며, Worker 미지원 환경(Node/Vitest)에서는 자동 폴백합니다.
 */
export function runBlockSolverAsync(params: WorkerSolveParams): SolverJobHandle {
  const requestId = nextRequestId++;

  // Worker 미지원 환경(SSR/테스트) 안전 폴백
  if (typeof Worker === 'undefined') {
    let cancelled = false;
    const promise = new Promise<Record<ScenarioKey, BlockScenario>>((resolve, reject) => {
      setTimeout(() => {
        if (cancelled) {
          reject(new DOMException('솔버 실행이 취소되었습니다.', 'AbortError'));
          return;
        }
        try {
          const result = solveAllScenariosOffline(
            params.subjects,
            params.teacherCapacities,
            params.students,
            params.analysis,
            params.config,
            {
              teachers: params.teachers,
              lockedPlacements: params.lockedPlacements,
              mode: params.mode,
              onProgress: params.onProgress,
            }
          );
          resolve(result);
        } catch (e) {
          reject(e);
        }
      }, 0);
    });

    return {
      promise,
      cancel: () => {
        cancelled = true;
      },
    };
  }

  let worker: Worker | null = null;
  let settled = false;
  let rejectFn: ((reason?: unknown) => void) | null = null;

  const cleanup = () => {
    if (worker) {
      worker.terminate();
      worker = null;
    }
  };

  const promise = new Promise<Record<ScenarioKey, BlockScenario>>((resolve, reject) => {
    rejectFn = reject;
    try {
      worker = new Worker(new URL('../../workers/blockSolver.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      // 번들 환경에서 Worker 생성 실패 시 동기 폴백
      try {
        const result = solveAllScenariosOffline(
          params.subjects,
          params.teacherCapacities,
          params.students,
          params.analysis,
          params.config,
          {
            teachers: params.teachers,
            lockedPlacements: params.lockedPlacements,
            mode: params.mode,
            onProgress: params.onProgress,
          }
        );
        settled = true;
        resolve(result);
      } catch (err) {
        settled = true;
        reject(err);
      }
      return;
    }

    worker.onmessage = (event: MessageEvent<SolverWorkerResponse>) => {
      const msg = event.data;
      if (!msg || msg.requestId !== requestId) return;
      if (msg.type === 'progress') {
        params.onProgress?.(msg.percent, msg.stageLabel);
      } else if (msg.type === 'done') {
        settled = true;
        cleanup();
        resolve(msg.scenarios);
      } else if (msg.type === 'error') {
        settled = true;
        cleanup();
        reject(new Error(msg.message));
      }
    };

    worker.onerror = (event) => {
      settled = true;
      cleanup();
      reject(new Error(event.message || 'Web Worker 실행 중 오류가 발생했습니다.'));
    };

    const reqPayload: SolverWorkerRequest = {
      requestId,
      subjects: params.subjects,
      teacherCapacities: params.teacherCapacities,
      teachers: params.teachers,
      students: params.students,
      analysis: params.analysis,
      config: params.config,
      lockedPlacements: params.lockedPlacements,
      mode: params.mode,
    };
    worker.postMessage(reqPayload);
  });

  return {
    promise,
    cancel: () => {
      if (!settled) {
        settled = true;
        cleanup();
        rejectFn?.(new DOMException('솔버 실행이 취소되었습니다.', 'AbortError'));
      }
    },
  };
}
