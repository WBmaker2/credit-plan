import type {
  BlockScenario,
  FreeBlockDistributionReport,
  FreeBlockSlotStat,
} from '../../types/creditPlan';

/**
 * 블록별 학생 공강 분포 및 홈베이스·자습실 수용 시뮬레이터 (freeBlockAnalyzer.ts)
 * - 예: 4블록 중 택3 수강 시 학생별 빈(공강) 블록이 특정 시간대에 몰리지 않는지 분석
 * - 홈베이스·자습실 동시 수용 인원(homebaseCapacity) 초과 블록을 즉시 탐지
 */
export function analyzeFreeBlockDistribution(params: {
  scenario: BlockScenario;
  blockCount: number;
  homebaseCapacity?: number;
}): FreeBlockDistributionReport {
  const { scenario, blockCount, homebaseCapacity = 90 } = params;
  const safeCap = Math.max(10, homebaseCapacity);
  const assignments = scenario.verification.studentAssignments;

  const freeByBlock: string[][] = Array.from({ length: blockCount }, () => []);
  const assignedCountByBlock = new Array<number>(blockCount).fill(0);
  let studentsWithFreeBlock = 0;

  for (const st of assignments) {
    let hasFree = false;
    for (let b = 0; b < blockCount; b++) {
      if (st.blockAssignments[b]) {
        assignedCountByBlock[b] += 1;
      } else {
        freeByBlock[b].push(st.anonId);
        hasFree = true;
      }
    }
    if (hasFree) studentsWithFreeBlock += 1;
  }

  const slots: FreeBlockSlotStat[] = Array.from({ length: blockCount }, (_, b) => {
    const freeCount = freeByBlock[b].length;
    const overflowCount = Math.max(0, freeCount - safeCap);
    const utilizationPct = Math.round((freeCount / safeCap) * 100);
    return {
      blockIndex: b,
      freeStudentCount: freeCount,
      assignedStudentCount: assignedCountByBlock[b],
      homebaseCapacity: safeCap,
      overflowCount,
      utilizationPct,
      freeStudentAnonIds: freeByBlock[b],
    };
  });

  let peakFreeCount = 0;
  let peakBlockIndex = 0;
  for (const s of slots) {
    if (s.freeStudentCount > peakFreeCount) {
      peakFreeCount = s.freeStudentCount;
      peakBlockIndex = s.blockIndex;
    }
  }

  const overflowBlocks = slots.filter((s) => s.overflowCount > 0);
  const mean =
    slots.length > 0
      ? slots.reduce((sum, s) => sum + s.freeStudentCount, 0) / slots.length
      : 0;
  const variance =
    slots.length > 0
      ? slots.reduce((sum, s) => sum + (s.freeStudentCount - mean) ** 2, 0) / slots.length
      : 0;
  const freeStdDev = Number(Math.sqrt(variance).toFixed(2));

  return {
    totalStudents: assignments.length,
    studentsWithFreeBlock,
    homebaseCapacity: safeCap,
    peakFreeCount,
    peakBlockIndex,
    overflowBlocks,
    slots,
    freeStdDev,
  };
}
