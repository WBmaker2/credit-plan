# 🎓 CreditPlan (`credit-plan`) — 고교학점제·선택과목 수요조사 → 최적 분반 수 & 이동수업 블록 시뮬레이터 구현 계획서

> [!NOTE]
> **프로젝트 개요**: Google AI Studio 무료 API 키(BYOK)와 **`gemini-3.5-flash-lite`** 모델의 **`Code Execution`(공선택 충돌 그래프 채색·이동수업 블록 최적화 Python 실행) + `Structured Outputs`**를 **로컬 결정론적 공선택 행렬·충돌 검증기 및 오프라인 로컬 솔버**와 결합하여, 고교학점제 선택과목 수요조사 CSV(200~400명 익명)로부터 **과목별 적정 분반 수, 소인수 공동교육과정 전환 후보, 교원 시수 과부족, 수강 충돌 0명 목표 이동수업 블록안 3종**을 산출하고 **교육과정위원회 보고서(`.hwpx`)와 학생별 블록 배정 CSV**로 출력하는 **Vite + React + TypeScript 기반 교육과정부 업무 웹앱**입니다.
>
> * **영어 프로젝트명**: `CreditPlan`
> * **권장 프로젝트 폴더명**: `credit-plan`

> [!CAUTION]
> **학생 수강신청 데이터 Zero-PII(절대 익명화) 및 오프라인 단독 시뮬레이션 설계**
> * 수요조사 CSV 업로드 직후 `학번·성명` 컬럼은 브라우저 로컬 메모리(`LocalStudentMap`)에만 분리 보관하고, API로 전송되는 페이로드에는 오직 **`S001 ~ S400` 익명 코드와 과목 코드 목록**만 포함합니다.
> * **API 키 없이도** 로컬 공선택 충돌 행렬, 분반·시수 계산, 오프라인 휴리스틱 블록 솔버(`localBlockSolver.ts`)만으로 기본 시뮬레이션과 `.hwpx`/CSV 출력을 수행할 수 있습니다.

---

## 1. 기획 목표 및 현장 업무 해결 가치

* **대상 사용자**: 고등학교 교육과정부장, 시간표·이동수업 담당 교사, 학년부장, 고교학점제 운영 위원
* **해결하는 현장 Pain Point**:
  1. **이동수업 블록 충돌 테트리스 해소**: 200~400명의 학생이 일반선택·진로선택·융합선택에서 3~5과목을 자유롭게 선택할 때, 어느 과목들을 같은 시간 블록(A/B/C/D군)에 묶어야 **수강 충돌 학생 수(선택한 2과목이 같은 블록에 겹치는 학생)**를 0명으로 만들 수 있는지 수작업으로 찾기 거의 불가능함.
  2. **분반 수·소인수 과목·교원 시수 동시 균형**: 학급당 상한 인원(예: 26명)을 조정하거나 소인수 과목(예: 13명 미만)을 공동교육과정(온라인학교·거점학교)으로 전환했을 때 **교과별 교원 시수 과부족과 강사 채용 필요 시수**가 어떻게 변하는지 즉시 시뮬레이션해야 함.
  3. **교육과정위원회 보고 및 수강신청 확정 안내 자동화**: 시뮬레이션 결과를 바탕으로 교육과정위원회 심의 보고서(`.hwpx`)와 학부모·학생 안내용 과목 개설 현황표를 별도로 다시 작성하는 이중 작업 제거.

---

## 2. 시스템 아키텍처 및 기술 스택 (Vite + React + TypeScript)

```mermaid
flowchart TD
    subgraph Client["🖥️ credit-plan (Vite + React + TypeScript Zero-PII BYOK SPA)"]
        Import["📥 선택과목 수요조사 CSV & 교원 시수표 업로드<br/>200~400명 익명 선택 조합 · 과목별 학점 · 교과별 가용 교사 시수"]
        Anon["🔐 로컬 익명화 게이트 (studentAnonymizer.ts)<br/>성명·학번 브라우저 메모리 분리 · S001~S400 코드만 전달"]
        LocalEngine["🧮 로컬 결정론적 분석 엔진<br/>분반 수 산정 · 소인수(N<13) 판별 · 공선택 충돌 행렬 · 교원 시수 과부족"]
        LocalSolver["⚙️ 오프라인 휴리스틱 블록 솔버 (localBlockSolver.ts)<br/>API 없이도 그래프 채색 + 분반 스왑 배정 지원"]
        Verify["✅ 결정론적 충돌 검증기 (conflictVerifier.ts)<br/>학생 100% 전수 충돌 검산 · 분반별 인원 편차 계산"]
        Dash["📊 4-Tab 고교학점제 시뮬레이터 대시보드<br/>분반/시수표 · 공선택 충돌 히트맵 · 이동수업 블록 드래그 보드 · 심의 소견"]
        Export["📦 보고서 & 배정표 출력 엔진<br/>교육과정위원회 보고서 .hwpx · 실명 재결합 학생 블록 배정 CSV"]
        DB[("💾 IndexedDB & localStorage<br/>API 키 · 1~3차 수요조사 비교 스냅샷 · 학교 개설 과목 프리셋")]
    end

    subgraph Gemini["⚡ Gemini 3.5 Flash-Lite 2단계 블록 최적화 & 심의 보고 파이프라인"]
        S1["Stage 1: Python 이동수업 블록 다중 시나리오 최적화<br/>tools: code_execution · thinking: medium/high · JSON Schema<br/>시나리오 3종: 현행 최소충돌 / 핵심과목 +1분반 / 소인수 공동교육과정 전환"]
        S2["Stage 2: 교육과정위원회 심의 소견 & 수강 확정 안내 생성<br/>response_format: JSON Schema · thinking: medium<br/>개설 적정성 소견 · 교원 수급·강사 권고 · 학생/학부모 안내문"]
    end

    Import --> Anon --> LocalEngine
    LocalEngine -->|"공선택 행렬 + 익명 선택 조합"| S1
    S1 -->|"3종 블록 시나리오 JSON"| Verify --> Dash
    LocalEngine -.->|"오프라인 모드"| LocalSolver --> Verify
    Dash --> S2 --> Dash
    Anon -.->|"내보내기 시 브라우저 로컬에서만 실명 재결합"| Export
    Dash --> Export
```

### 핵심 기술 스택

| 영역 | 기술 / 라이브러리 | 선정 이유 |
| :--- | :--- | :--- |
| **프레임워크 / 빌드** | **Vite 6 + React 19 + TypeScript** | 400명×30과목 충돌 행렬 및 블록 드래그 실시간 반응성, GitHub Pages 배포 |
| **스타일링 / 차트** | **Tailwind CSS v4** + `lucide-react` + SVG 히트맵 | 과목 간 공선택 충돌 히트맵, 교과별 교원 시수 과부족 막대 차트, A4 인쇄 |
| **Gemini API 연동** | **`@google/genai` (최신 Interactions API)** | `gemini-3.5-flash-lite` `code_execution` 그래프/분반 최적화 + `response_format` JSON |
| **CSV / 스키마 / 저장** | **`papaparse`** + **Zod** + **`idb` (IndexedDB)** | 리로스쿨/나이스/구글폼 수요조사 CSV 파싱, 1·2·3차 조사 변화 추이 스냅샷 저장 |
| **로컬 솔버 / 출력** | **TS 그래프 채색 폴백** + **`jszip` (`.hwpx`)** | 오프라인 블록 배정 지원 + **교육과정위원회 심의 보고서 `.hwpx`** 생성 |
| **테스트** | **Vitest** + **Playwright** | 공선택 행렬, 분반·시수 산정, 전수 충돌 검증기, HWPX 보고서 빌더 검증 |

---

## 3. Layer 1: 로컬 결정론적 수요조사·분반·공선택 행렬 엔진

API 호출 전 TypeScript 순수 함수(`demandAnalyzer.ts`)가 모든 기초 수치를 100% 정확하게 산출합니다.

1. **과목별 분반 수 & 소인수 판별**:
   * 신청 인원 $N_c$, 분반 최대 정원 $M$(기본 26명, 교사 슬라이더 조정 가능)일 때 권장 분반 수 $K_c = \lceil N_c / M \rceil$, 분반당 평균 인원 $N_c / K_c$.
   * $N_c < \theta_{\text{small}}$(기본 13명, 조정 가능) 과목은 **`소인수(공동교육과정·온라인학교 전환 검토)`** 배지로 자동 분류.
2. **교과별 교원 시수 과부족 계산**:
   * 과목별 개설 시수 = $K_c \times \text{주당 학점}(3 \text{ 또는 } 4)$, 교과별 총 필요 시수 대비 가용 교원 시수(교사 수 × 기준 시수 예: 16~18시간)를 비교해 **초과 시수(강사·기간제 필요량)**와 **여유 시수**를 즉시 표시.
3. **과목×과목 공선택 충돌 행렬 ($C_{ij}$)**:
   * 두 과목 $i, j$를 동시에 신청한 학생 수 $C_{ij}$를 계산합니다. 단일 분반($K_i = K_j = 1$)인 두 과목에서 $C_{ij} > 0$이면 **같은 블록에 배치 시 즉시 $C_{ij}$명의 충돌이 발생**하는 핵심 제약이 됩니다.

---

## 4. Layer 2: `gemini-3.5-flash-lite` 2단계 블록 최적화 & 심의 보고 파이프라인

> [!IMPORTANT]
> **이동수업 블록 최적화 핵심 설계**
> * **다중 분반(Multi-Section) 유연 배치**: 신청자가 많아 2~4개 분반으로 열리는 과목(예: `생명과학Ⅰ` 3분반)은 서로 다른 블록(예: A·B·C 블록 각 1분반)에 분산 배치하면 학생이 빈 블록으로 이동 수강할 수 있어 충돌이 극적으로 줄어듭니다. Stage 1의 `code_execution` Python 알고리즘은 **과목의 각 분반을 블록(A~D/E)에 배치하고, 모든 학생에 대해 최대 이분매칭(Bipartite Matching)으로 수강 가능 여부를 검산**합니다.
> * **3종 의사결정 시나리오 동시 산출**: 현행 분반으로 충돌이 0명이 안 나올 경우, ① **시나리오 A(현행 분반 최소 충돌)**, ② **시나리오 B(병목 과목 1~2개 분반 증설 시 충돌 0명 달성안)**, ③ **시나리오 C(소인수 과목 공동교육과정 전환안)**을 비교 제시합니다.
> * **구형 파라미터 제거**: `temperature`, `top_p`, `top_k`를 제거하고 `generation_config.thinking_level`만 단계별로 제어합니다.

### 4.1. 단계별 API 호출 시퀀스

```mermaid
sequenceDiagram
    autonumber
    actor Planner as 교육과정부장
    participant App as credit-plan 앱 (Zero-PII)
    participant S1 as Stage 1: Python 블록 최적화<br/>(code_execution + medium/high)
    participant S2 as Stage 2: 심의 보고·안내문<br/>(medium + JSON)

    Planner->>App: 선택과목 수요조사 CSV(300명) + 과목 학점/교원 시수표 + 블록 수(4블록) 입력
    App->>App: 로컬 익명화(S001~S300) + 분반 수 · 소인수 · 교원 시수 · 공선택 행렬 즉시 산출
    Planner->>App: [⚡ 이동수업 블록 3종 시나리오 최적화] 클릭
    App->>S1: 익명 학생 선택 조합 + 과목 분반 수 + 블록 수 + 교사 동시수업 제한 + code_execution
    S1-->>App: 3종 시나리오 JSON (블록별 개설 분반 · 충돌 학생 목록 · 분반별 배정 인원)
    App->>App: conflictVerifier.ts 전 학생(300명) 이분매칭 100% 결정론적 재검산
    App-->>Planner: 3종 시나리오 비교 & 블록 드래그 미세조정 (실시간 충돌 수 재계산)
    Planner->>App: 최종 시나리오 확정 → [📄 심의 보고서 생성] 클릭
    App->>S2: 확정 블록 통계 + 소인수 과목 + 교원 시수 과부족 JSON 전달
    S2-->>App: 교육과정위원회 심의 소견 · 교원/강사 권고 · 학생/학부모 안내문 JSON
    App-->>Planner: 교육과정위원회 보고서(.hwpx) & 학생 블록 배정 CSV 다운로드 활성화
```

### 4.2. 핵심 Interactions API 요청 코드 스니펫

```typescript
// Stage 1: Python Code Execution 이동수업 블록 다중 시나리오 최적화
const stage1Response = await ai.interactions.create({
  model: "gemini-3.5-flash-lite",
  input: `반드시 Python code_execution으로 고교학점제 이동수업 블록 배정 최적화 알고리즘을 실행해줘.
조건:
- 이동수업 블록 수: ${config.blockCount}개 (A~${blockLabels.at(-1)} 블록)
- 동일 교사가 담당하는 분반은 같은 블록에 교사 수 이상 동시 개설 불가
- 각 학생이 선택한 모든 과목이 서로 다른 블록에 최소 1개 분반씩 열려 있고, 분반 정원(${config.maxClassSize}명) 내에서 배정 가능해야 '충돌 없음'으로 판정 (Python 이분매칭/네트워크 유량 또는 탐욕+스왑 검증 필수)

다음 3가지 시나리오를 코드로 실행·검증해 JSON으로 반환해줘:
1. scenarioCurrent: 현재 분반 수 고정 시 최소 충돌 블록 배치
2. scenarioExpand: 충돌 원인 최상위 1~2개 과목에 분반 +1 증설 시 충돌 최소화 배치
3. scenarioJoint: ${config.smallClassThreshold}명 미만 소인수 과목을 공동교육과정으로 분리한 블록 배치

입력 데이터(익명):
${JSON.stringify({ subjects, teacherCapacities, anonymizedStudentChoices, blockCount: config.blockCount })}`,
  tools: [{ type: "code_execution" }],
  response_format: {
    type: "text",
    mime_type: "application/json",
    schema: creditBlockScenariosJsonSchema,
  },
  generation_config: {
    thinking_level: config.deepOptimization ? "high" : "medium",
  },
});
```

---

## 5. 출력 엔진 설계 (교육과정위원회 보고서 `.hwpx` & 학생 배정 CSV)

* **고교학점제 과목 개설·이동수업 편성 검토 보고서 `.hwpx` (`creditReportHwpxBuilder.ts`)**:
  * `JSZip` + `mimetype` 무압축(`STORE`) 최우선 기록, A4 공문 여백, XML 특수문자 이스케이프 준수.
  * ① 수요조사 개요 및 총괄 통계 표, ② **과목별 신청 인원·분반 수·소인수 여부 표(`<hp:tbl>`)**, ③ **교과별 교원 시수 과부족 및 강사 소요 표(`<hp:tbl>`)**, ④ **최종 이동수업 블록(A/B/C/D) 편성표 및 충돌 학생 수 검증 결과**, ⑤ 페이지 나누기 후 학생·학부모 수강신청 확정 안내문(가정통신문 형식) 수록.
* **학생별 블록 배정 CSV**: 로컬 `LocalStudentMap`과 브라우저 내부에서만 재결합해 `학번 | 성명 | A블록 과목(분반) | B블록 과목(분반) | C블록 과목(분반) | 충돌 여부` UTF-8 BOM CSV 출력.

---

## 6. UI/UX 화면 구성 명세 및 프로젝트 디렉토리 구조 (`credit-plan/`)

### 화면 레이아웃
* **상단 시뮬레이션 컨트롤 바**: 분반 최대 정원 슬라이더(`22~30명`), 소인수 기준(`8~15명`), 블록 수(`3~6블록`), `[🔌 오프라인 솔버]` / `[⚡ Gemini 3종 최적화]` 버튼, `[📄 심의 보고서 .hwpx]` · `[📊 배정 CSV]`
* **4-Tab 워크스페이스**:
  * **탭 1 — 과목별 분반 & 교원 시수 대시보드**: 신청 인원, 분반 수 인라인 조절, 소인수 공동교육과정 전환 토글, 교과별 교원 시수 과부족 막대 차트
  * **탭 2 — 공선택 충돌 히트맵**: 과목×과목 공선택 학생 수 매트릭스(충돌 위험 고밀도 쌍 하이라이트)
  * **탭 3 — 이동수업 블록 드래그 보드**: 시나리오 A/B/C 전환, 과목 분반 칩을 A↔B↔C 블록으로 드래그 시 **충돌 학생 수·교사 동시수업 위반·분반 정원 초과가 즉시 재계산**
  * **탭 4 — 교육과정위원회 심의 소견 & 학부모 안내문**: 소인수 대책·강사 수급 권고·수강 확정 안내문 인라인 편집

### 프로젝트 디렉토리 구조

```text
credit-plan/
├── index.html
├── package.json                        # react, vite, tailwindcss, @google/genai, zod, papaparse, jszip, idb, lucide-react, vitest
├── vite.config.ts
├── tsconfig.json
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── types/
    │   └── creditPlan.ts               # SubjectMeta, TeacherCapacity, StudentChoiceRow, BlockScenario, ConflictReport
    ├── schemas/
    │   └── creditSchemas.ts            # Stage 1·2 JSON Schema & Zod 검증기
    ├── services/
    │   ├── privacy/
    │   │   └── studentAnonymizer.ts    # 학번·성명 로컬 분리 & S001~S400 익명화 게이트
    │   ├── analyzer/
    │   │   ├── demandAnalyzer.ts       # 분반 수, 소인수 판별, 공선택 충돌 행렬, 교원 시수 과부족 계산
    │   │   ├── conflictVerifier.ts     # 전 학생 이분매칭 기반 충돌 0명 100% 결정론적 검산기
    │   │   └── localBlockSolver.ts     # 오프라인 그래프 채색 + 분반 스왑 폴백 솔버
    │   ├── gemini/
    │   │   ├── geminiClient.ts         # @google/genai 래퍼
    │   │   └── creditPlanPipeline.ts   # Stage 1 code_execution 3종 시나리오 → Stage 2 심의 소견·안내문
    │   ├── export/
    │   │   ├── blockCsvExporter.ts     # 로컬 실명 재결합 학생별 블록 배정 UTF-8 BOM CSV
    │   │   ├── creditReportHwpxBuilder.ts # 교육과정위원회 보고서 & 안내문 .hwpx 빌더 (mimetype STORE)
    │   │   └── templates/              # containerXml.ts, contentHpf.ts, headerXml.ts, reportSectionXml.ts
    │   └── storage/
    │       └── creditDb.ts             # IndexedDB 1~3차 수요조사 비교 스냅샷 보관
    ├── hooks/
    │   └── useCreditSimulator.ts       # 슬라이더 실시간 시뮬레이션, 블록 드래그, 충돌 재검증 훅
    ├── components/
    │   ├── DemandImportPanel.tsx       # 수요조사 CSV + 교원 시수표 업로드
    │   └── tabs/
    │       ├── SectionAndTeacherTab.tsx # 과목 분반·소인수·교원 시수 과부족 대시보드
    │       ├── CoSelectionHeatmapTab.tsx # 과목×과목 공선택 충돌 히트맵
    │       ├── BlockDragBoardTab.tsx   # A~E 이동수업 블록 드래그 보드 + 3종 시나리오 비교
    │       └── CommitteeReportTab.tsx  # 심의 소견 & 학부모 수강 확정 안내문
    └── __tests__/
        ├── demandAnalyzer.test.ts      # 분반 수, 소인수 기준, 공선택 행렬 대칭성, 교원 시수 계산 테스트
        ├── conflictVerifier.test.ts    # 이분매칭 충돌 탐지 및 교사 동시수업 위반 검증 테스트
        ├── localBlockSolver.test.ts    # 300명 20과목 오프라인 블록 배정 검증 테스트
        └── creditReportHwpxBuilder.test.ts # .hwpx ZIP 구조(mimetype STORE) 및 XML 유효성 테스트
```

---

## 7. 단계별 개발 로드맵 및 검증 체크리스트

```mermaid
flowchart LR
    P1["Phase 1<br/>수요조사 CSV · 익명화 &<br/>분반·시수·공선택 엔진"] --> P2["Phase 2<br/>전수 충돌 검증기 &<br/>오프라인 블록 솔버"]
    P2 --> P3["Phase 3<br/>Stage 1·2 Gemini 최적화 &<br/>심의 보고 파이프라인"]
    P3 --> P4["Phase 4<br/>히트맵 · 블록 드래그 &<br/>보고서 .hwpx/CSV"]
    P4 --> P5["Phase 5<br/>Vitest/Playwright 검증 &<br/>배포"]
```

* **자동화 검증 (`npx vitest run` / Playwright)**:
  * `demandAnalyzer`: 신청 27명(상한 26명) → 2분반(13.5명), 신청 11명(기준 13명) → 소인수 전환 후보, 교과 교원 시수 초과 정확 산출 검증.
  * `conflictVerifier`: 학생 1명이 선택한 3과목이 모두 A블록과 B블록 2개에만 몰려 있을 때 정확히 충돌 1명으로 판정하고, 1과목을 C블록으로 이동 시 0명으로 갱신되는지 검증.
  * `creditReportHwpxBuilder`: `mimetype` 무압축 최우선 배치 및 블록 편성표·시수표 XML 유효성 검증.
* **수동 실사용 검증**: 300명 × 18개 선택과목(택3) 모의 고교학점제 CSV를 투입해 ① 3종 시나리오의 충돌 학생 수 변화가 합리적인지, ② 블록 드래그 시 실시간 충돌 수가 즉시 반응하는지, ③ 한컴 한글에서 교육과정위원회 보고서 `.hwpx`가 깔끔하게 열리는지 확인.
