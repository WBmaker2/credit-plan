import type {
  AnonymizedStudent,
  BlockScenario,
  ConflictSwapSuggestion,
  StudentAssignment,
  SubjectMeta,
} from '../../types/creditPlan';
import { getBlockLabel } from '../../types/creditPlan';
import { findExactBipartiteMatching } from './conflictVerifier';

export interface ConflictAdviceResult {
  studentAnonId: string;
  chosenInSchoolNames: string[];
  unassignedNames: string[];
  suggestions: ConflictSwapSuggestion[];
  jointCurriculumOption: string | null;
}

/**
 * 충돌 발생 학생 1:1 What-If 대안 시뮬레이터 (conflictAdvisor.ts)
 * - 현재 블록 배치에서 "단 1개 과목만 대체"하여 충돌 0명을 달성할 수 있는 과목 목록을 전수 탐색
 * - 동일 교과군 · 동일 과목유형 · 분반 정원 여유 우선순위로 추천하여 담임/진로 상담에 즉시 활용 가능
 */
export function suggestConflictResolutions(params: {
  student: AnonymizedStudent;
  assignment: StudentAssignment;
  scenario: BlockScenario;
  subjects: SubjectMeta[];
  blockCount: number;
  maxClassSize: number;
}): ConflictAdviceResult {
  const { student, assignment, scenario, subjects, blockCount, maxClassSize } = params;
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const jointSet = new Set(scenario.jointSubjects.map((j) => j.subjectId));

  // 과목별 개설 블록 및 블록별 분반 인덱싱
  const subjectBlocks = new Map<string, number[]>();
  const sectionsBySubjectBlock = new Map<string, Map<number, string[]>>();

  for (const p of scenario.placements) {
    if (p.blockIndex < 0 || p.blockIndex >= blockCount) continue;
    let byBlock = sectionsBySubjectBlock.get(p.subjectId);
    if (!byBlock) {
      byBlock = new Map<number, string[]>();
      sectionsBySubjectBlock.set(p.subjectId, byBlock);
    }
    const list = byBlock.get(p.blockIndex) ?? [];
    list.push(p.sectionId);
    byBlock.set(p.blockIndex, list);
  }

  for (const [sid, byBlock] of sectionsBySubjectBlock.entries()) {
    subjectBlocks.set(
      sid,
      Array.from(byBlock.keys()).sort((a, b) => a - b)
    );
  }

  const inSchoolChoices = Array.from(new Set(student.choices)).filter((id) => !jointSet.has(id));
  const chosenSet = new Set(inSchoolChoices);
  const activeSubjectIds = Array.from(subjectBlocks.keys());

  // 미배정 과목을 우선 교체 후보로 탐색
  const dropCandidates = [
    ...assignment.unassignedSubjects,
    ...inSchoolChoices.filter((id) => !assignment.unassignedSubjects.includes(id)),
  ];

  const scored: { suggestion: ConflictSwapSuggestion; score: number }[] = [];

  for (const dropId of dropCandidates) {
    const dropSubj = subjectMap.get(dropId);
    if (!dropSubj) continue;

    for (const addId of activeSubjectIds) {
      if (chosenSet.has(addId)) continue;
      const addSubj = subjectMap.get(addId);
      if (!addSubj) continue;

      const candidateChoices = inSchoolChoices.map((id) => (id === dropId ? addId : id));
      const matching = findExactBipartiteMatching(candidateChoices, subjectBlocks, blockCount);
      if (matching.size !== candidateChoices.length) continue;

      const targetBlock = matching.get(addId);
      if (targetBlock === undefined) continue;

      // 해당 블록 내 가장 여유 있는 분반 선택
      const secIds = sectionsBySubjectBlock.get(addId)?.get(targetBlock) ?? [];
      if (secIds.length === 0) continue;

      let bestSecId = secIds[0];
      let minLoad = scenario.verification.sectionLoads[bestSecId] ?? 0;
      for (let i = 1; i < secIds.length; i++) {
        const l = scenario.verification.sectionLoads[secIds[i]] ?? 0;
        if (l < minLoad) {
          minLoad = l;
          bestSecId = secIds[i];
        }
      }

      const remainingSeats = maxClassSize - minLoad;
      const sameDepartment = dropSubj.department === addSubj.department;
      const sameCategory = dropSubj.category === addSubj.category;
      const isDroppingUnassigned = assignment.unassignedSubjects.includes(dropId);

      let score = 0;
      if (sameDepartment) score += 60;
      if (sameCategory) score += 15;
      if (isDroppingUnassigned) score += 20;
      if (remainingSeats > 0) score += 45 + Math.min(20, remainingSeats);
      else score -= 30;
      if (dropSubj.credits === addSubj.credits) score += 10;

      const seatMsg =
        remainingSeats > 0
          ? `여석 ${remainingSeats}명`
          : `정원 ${Math.abs(remainingSeats) + 1}명 초과`;
      const deptMsg = sameDepartment ? '동일 교과군' : `${addSubj.department} 교과`;

      scored.push({
        score,
        suggestion: {
          dropSubjectId: dropId,
          dropSubjectName: dropSubj.name,
          addSubjectId: addId,
          addSubjectName: addSubj.name,
          addDepartment: addSubj.department,
          targetBlockIndex: targetBlock,
          targetSectionId: bestSecId,
          remainingSeats,
          sameDepartment,
          sameCategory,
          counselingNote: `「${dropSubj.name}」 대신 ${deptMsg} 「${addSubj.name}」(${getBlockLabel(targetBlock)}블록 · ${seatMsg})로 변경 시 충돌 완전 해소`,
        },
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  // 중복 (drop -> add) 제거하며 상위 6건 추출
  const suggestions: ConflictSwapSuggestion[] = [];
  const seen = new Set<string>();
  for (const item of scored) {
    const key = `${item.suggestion.dropSubjectId}->${item.suggestion.addSubjectId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push(item.suggestion);
    if (suggestions.length >= 6) break;
  }

  // 공동교육과정(온라인학교) 이수 대안 확인
  let jointCurriculumOption: string | null = null;
  if (assignment.unassignedSubjects.length > 0) {
    const names = assignment.unassignedSubjects
      .map((id) => subjectMap.get(id)?.name ?? id)
      .join(', ');
    jointCurriculumOption = `미배정 과목(${names})을 시도교육청 온라인학교·공동교육과정으로 이수 시 나머지 교내 과목은 정상 수강 가능`;
  }

  return {
    studentAnonId: student.anonId,
    chosenInSchoolNames: inSchoolChoices.map((id) => subjectMap.get(id)?.name ?? id),
    unassignedNames: assignment.unassignedSubjects.map((id) => subjectMap.get(id)?.name ?? id),
    suggestions,
    jointCurriculumOption,
  };
}
