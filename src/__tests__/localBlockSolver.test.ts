import { describe, expect, it } from 'vitest';
import { analyzeDemand } from '../services/analyzer/demandAnalyzer';
import { solveAllScenariosOffline } from '../services/analyzer/localBlockSolver';
import {
  DEFAULT_SIMULATION_CONFIG,
  generateRealisticSampleDataset,
} from '../services/privacy/studentAnonymizer';

describe('localBlockSolver (300 students × 18 subjects offline 3-scenario solver)', () => {
  it('solves all 3 scenarios deterministically with low/zero conflicts and valid structural properties', () => {
    const dataset = generateRealisticSampleDataset(300, 20260302);
    const config = {
      ...DEFAULT_SIMULATION_CONFIG,
      maxClassSize: 26,
      smallClassThreshold: 13,
      blockCount: 4,
    };

    const analysis = analyzeDemand(
      dataset.subjects,
      dataset.teacherCapacities,
      dataset.anonymizedStudents,
      config
    );

    const scenarios = solveAllScenariosOffline(
      dataset.subjects,
      dataset.teacherCapacities,
      dataset.anonymizedStudents,
      analysis,
      config
    );

    // Every scenario must evaluate all 300 students
    expect(scenarios.current.verification.totalStudents).toBe(300);
    expect(scenarios.expand.verification.totalStudents).toBe(300);
    expect(scenarios.joint.verification.totalStudents).toBe(300);

    // Scenario A places exact effectiveSections count
    expect(scenarios.current.placements.length).toBe(analysis.totalSections);

    // Scenario B adds +1 section to 1~2 subjects
    expect(scenarios.expand.expandedSubjects.length).toBeGreaterThanOrEqual(1);
    expect(scenarios.expand.placements.length).toBe(
      analysis.totalSections +
        scenarios.expand.expandedSubjects.reduce((s, e) => s + e.addedSections, 0)
    );

    // Scenario B conflict count should be <= Scenario A conflict count (or very low)
    expect(scenarios.expand.verification.conflictStudents).toBeLessThanOrEqual(
      scenarios.current.verification.conflictStudents + 2
    );

    // Scenario C moves small class subjects out of in-school placements
    const smallIds = new Set(analysis.smallClassSubjects.map((s) => s.subject.id));
    expect(smallIds.size).toBeGreaterThan(0);
    for (const p of scenarios.joint.placements) {
      expect(smallIds.has(p.subjectId)).toBe(false);
    }

    // Conflict rate should be very small (< 5% on 300 students with 4 blocks)
    expect(scenarios.current.verification.conflictStudents).toBeLessThanOrEqual(15);
    expect(scenarios.expand.verification.conflictStudents).toBeLessThanOrEqual(10);
  });
});
