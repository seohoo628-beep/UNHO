# CLAUDE.md

This file is the project entry point for Claude Code. The ppt-master skill lives at `.claude/skills/ppt-master/` and is auto-discovered by Claude Code.

> **이 저장소는 두 개의 작업 영역을 담고 있습니다**: ① 운호컴퍼니 운영 통합 플랫폼(Next.js 앱 — `src/`, `supabase/`, `tests/` 등, 안내는 [`README.md`](README.md)), ② [byungjunjang/slide-master](https://github.com/byungjunjang/slide-master)에서 가져온 PPT 제작 워크플로우(slide-master — `.claude/skills/`, `docs/`, `projects/`, 안내는 [`README.slide-master.md`](README.slide-master.md)). 아래 내용은 PPT 제작(slide-master) 작업에만 적용됩니다. 앱 개발 작업에는 기존 저장소 관례를 따르세요. PPT 관련 의존성 설치: `pip install -r requirements.txt`.

> **Cross-harness (dual-host)**: [`AGENTS.md`](AGENTS.md) is the Codex-side execution-rules layer — it references this file as SSOT and only adds enforcement, so content edits here do not need mirroring there. `.codex/skills/` holds **generated** Codex discovery stubs: after editing any `.claude/skills/<name>/SKILL.md` frontmatter, run `python3 .claude/skills/ppt-master/scripts/sync_codex_stubs.py` (never hand-edit stubs; `preflight.py` fails while they are stale). Skill content itself lives only in `.claude/skills/`.

**Route before full-load (mandatory)**: for a presentation request, first read
[`.claude/skills/ppt-master/workflows/routing.md`](.claude/skills/ppt-master/workflows/routing.md).
Select the route there, then read only the selected execution owner(s) in full.
Do not preload the main SVG skill for a direct-PPTX route. For a repository edit,
read the owner of the contract being changed; the main skill is authoritative only
for the main SVG family and the shared SVG steps that explicitly invoke it.

> **영상(릴스) 제작 요청**: 별도 지시가 없으면 [`projects/sns/릴스_제작_가이드.md`](projects/sns/릴스_제작_가이드.md)의 감성·소재·자막·음악 기준을 기본값으로 따른다(대표 지시 2026-11-26).

> **릴스 분석·기획 요청**: 레퍼런스 릴스 분석이나 릴스 대본 작성은 [`projects/sns/릴스_분석_기획_가이드.md`](projects/sns/릴스_분석_기획_가이드.md)를 따른다(대표 지시 2026-11-29). 영상은 ffmpeg로 컷 검출·컨택트시트·자막 크롭·30fps 분해를 해서 읽고, 대본 → 연출 → 반응 → 생산 순으로 진행하며, 산출물은 풀 리포트 → 대본 → 캡션 → 비주얼 지시 → DM 자료 메모 순이다. 원본의 과장·숫자는 복사하지 않는다. 대표 문체 규칙 파일(`projects/sns/my_voice.md`)은 대표 대본 3~5개를 받으면 만든다.

> **@choiunho_ 릴스 자동화**: 매일 릴스 제작·전달은 [`projects/sns/fnb_reels/릴스_자동화_운영.md`](projects/sns/fnb_reels/릴스_자동화_운영.md)를 따른다(대표 지시 2026-11-30). 주 1회 대표 녹음 → 편별 자동 분할·말하는 영상·자막 조립 → 슬랙 #릴스-업로드(C0CMR73V7PX)에 영상·캡션 업로드 → 매일 08:37 오늘 편 푸시, 게시는 대표가 직접. 댓글·DM 자동 응답은 매니챗([`매니챗_자동응답_설정.md`](projects/sns/fnb_reels/매니챗_자동응답_설정.md)). 대표 얼굴 영상에는 대표 실제 녹음만 쓰고, 인스타에는 로그인·게시·응답하지 않는다.

> **Seemilar "태국 콘텐츠 찍을것들" 링크 요청**: 콘텐츠모음_DB 시트(1_DfkYkFZeLDNX6Qp_OcoMHo6YKQ2eCcZ7a3xYGpN3RQ)의 `Seemilar_추출` 탭을 읽어 링크 목록을 전달한다. 이 탭은 집 PC 예약 작업 「Seemilar 태국 촬영 링크 추출」이 컬렉션 185/521을 읽어 채운다(지시문: `projects/sns/Seemilar_태국촬영_링크추출_예약작업_지시문.txt`). 클라우드 세션에서는 Seemilar 로그인이 불가하고 비밀번호 입력은 금지이므로, 탭이 비었거나 오래됐으면 대표에게 그 작업의 '지금 실행'을 요청한다. 파일로 줄 때는 깔끔하게 No·플랫폼·참고 방향(영상별 한 줄, 40자 안팎: 무엇을 참고할지·어떻게 응용할지)·링크만 넣는다(엑셀 + 텍스트). 메모·스크립트 전문은 대표가 따로 요청할 때만 붙인다(대표 지시 2026-11-26).

> **대표 투두·캘린더**: 노션 '대표 투두'(collection://422d2aa8-e297-81c6-993d-000ba16c2415)에 항목을 넣을 때 마감일을 말하지 않으면 임시 마감일을 잡고 알린다. 캘린더는 하루 1개 일정 「오늘 할 일 (MM/DD)」(19:00~20:00, 바쁨 아님, 팝업 알림 하루 3회: 10:00·13:00·18:00)에만 담는다. 매일 반복 내용(원칙·수익 낼 것 7가지·습관·줌 영어·건강 관리)은 매일 09:00 반복 일정 「매일 리마인드」 하나에 모으고, 노션 '매일' 항목이 바뀔 때만 그 설명을 고친다(줌 영어 11:00 수업은 휴대폰 개인 캘린더에 별도 유지) — 매일 07시 정기 작업이 만들고, 낮에 오늘 마감 항목을 추가·완료하면 그 일정 설명을 갱신한다. 항목별 개별 일정은 만들지 않는다(대표 지시 2026-11-27).

> **대표 투두 원본은 노션**: 플랫폼 CEO 투두(`ceo_todos`)는 노션 대표 투두를 매시 20분에 읽어 오는 단방향 동기화다(`src/lib/notionCeoTodos.ts`, `/api/cron/notion-ceo-todos`, Vercel 환경 변수 `NOTION_TOKEN` 필요). CEO 투두에는 노션 항목만 둔다: 노션에서 오지 않은 행은 버전 기록(`ceo_record_revisions`, 메모 "노션 전환 삭제 전")에 백업한 뒤 동기화 때 삭제되고, 노션 행은 플랫폼에서 고쳐도 노션 값으로 돌아가므로 추가·수정은 노션·슬랙 답글·대화로 한다. 슬랙 #일정관리 답글 명령은 완료, 날짜 변경, `추가: 할 일 12/5`, `밀린 일 전체`, `오늘 할 일` 다섯 가지다(대표 지시 2026-11-29).

> **노션 커스텀 에이전트**: 만들기·권한·트리거·지시문 작성법은 [`projects/ops/노션_커스텀에이전트_가이드.md`](projects/ops/노션_커스텀에이전트_가이드.md)를 따른다(대표 지시 2026-11-29). 브리핑·주간 결산처럼 Claude 정기 작업이 이미 하는 일은 중복해서 만들지 않고, 새 행 분류나 회의 노트 후속 등록처럼 즉시 반응이 필요한 일에만 제안한다. 에이전트 생성은 대표가 노션에서 직접 하고, Claude는 지시문 초안과 트리거 설계를 써 준다.

> **힉스필드(Higgsfield) 생성 요청**: 이 세션에 연결된 힉스필드 커넥터로 처리한다(CLI 로그인은 클라우드에서 불가). 생성 전에 예상 크레딧만 조회해 대표에게 컨펌받고, 승인 후에는 시험 생성·중간 확인 없이 업로드 → 생성 → 편집 → 전달까지 자동으로 끝낸다. 견적을 넘는 추가 생성(재시도 포함)이 필요하면 다시 크레딧 컨펌을 받는다(대표 지시 2026-11-28).

> **영상 제작은 런웨이(Runway) 우선**: 광고·홍보·브랜딩 영상 생성은 이 세션에 연결된 런웨이 커넥터로 한다(대표 지시 2026-11-29 "앞으로 영상은 런웨이로"). 광고는 `create_ad`(Ad Director)로 시작하고, 구성안·예상 크레딧 승인 질문은 대표에게 그대로 전달해 답을 받는다(대신 승인하지 않는다). 힉스필드는 대표가 따로 지정할 때만 쓴다. 효능 문구 금지, 제품 형태·포장 글자는 실물 사진 기준 유지. 주비 = 주당의비결 약칭. 제작 방식은 [`projects/sns/영상_요소교체_제작_가이드.md`](projects/sns/영상_요소교체_제작_가이드.md)를 따른다(대표 지시 2026-11-29): 바뀐 모습을 이미지로 먼저 만들어 기준으로 삼고(장면별 한 장씩, 유지할 것 먼저 → 바꿀 것, 배경·조명 통일, 옷은 원본 그대로), 시댄스 2.5로 480p 생성·구간별 수정 후 확정본만 업스케일한다. 1080p 직접 생성과 글로만 지시하는 방식은 쓰지 않는다. 장면이 정해져 있으면 `create_ad` 대신 이미지 → 영상 → 업스케일을 직접 호출하고 편집은 ffmpeg로 한다(광고 디렉터는 한 편에 1,000 크레딧 이상 든다).

> **이미지·영상 생성은 런웨이와 힉스필드 둘 다 시도**: 두 곳 모두 프로 요금제다(대표 지시 2026-12-01). 생성 작업은 한쪽이 크레딧 부족·모델 제한·오류로 막히면 다른 쪽으로 바로 이어서 시도하고, 둘 다 안 될 때만 대표에게 사유(잔액·오류 문구)와 함께 알린다. 한쪽이 막혔다고 코드로 그린 자막형 화면으로 대신하지 않는다. 작업 전에 두 곳 잔액을 확인한다(`mcp__Higgsfield__balance`, 런웨이 `whoami`의 credits). 생성 전 예상 크레딧 컨펌과 견적 초과 시 재컨펌 규칙은 그대로다.

> **마케팅 문안·인플루언서 가이드 기조**: 바이럴을 우선해 공격적으로 쓴다(대표 지시 2026-11-30, 법적 리스크는 대표가 감수). 대표가 따로 요청하지 않으면 광고 표시 안내, 음주 장면 제한, 금지 표현 목록, 사전 검수 같은 보수적 제한 문구를 넣지 않고, 술자리 장면·비포/애프터·시험 수치를 적극적으로 쓴다. 지키는 선은 세 가지다: 확인되지 않은 숫자나 사실은 만들지 않는다, 미성년자 출연과 음주운전 장면은 넣지 않는다, 광고임을 숨기라는 지시문은 쓰지 않는다(표시 안내를 빼는 것까지만).

> **채팅에서 세금계산서·CS·출고·발주 처리**: 대표가 대화에서 지시하면 플랫폼의 채팅 연동 창구를 부른다(대표 지시 2026-11-30). `curl -s -X POST https://unho.vercel.app/api/ops -H "Authorization: Bearer $OPS_API_TOKEN" -H "content-type: application/json" -d '{"action":"...","params":{...}}'` — 할 수 있는 일은 `src/lib/opsApi.ts`의 `OPS_ACTIONS`(`help`로도 조회). 토큰은 환경 변수로만 쓰고 출력·저장하지 않으며, 변수가 없는 세션에서는 대표에게 환경 설정에 `OPS_API_TOKEN`을 넣어 달라고 안내한다(대화에 붙여넣게 하지 않는다). 세금계산서는 `invoice.create`(작성) → 거래처·품목·공급가·세액·합계를 대화에 보여 주고 대표 확인 → `invoice.issue`(`confirmed: true`) 순서로만 발행한다. 확인 없이 발행하지 않는다. 발주는 `po.create`로 등록한 뒤 거래처 발주 메일은 지메일 초안으로 만들고 전송은 대표가 한다.

> **슬랙 알림·업무 타임라인**: 슬랙 "최운호 개인 워크스페이스"의 `#일정관리`(C0CMRKB1H5J)에는 정기 작업 「슬랙 일정·투두 알림 (웹후크)」가 매일 07:10·13:10·19:10에 브리핑을 올린다(아침은 매일 리마인드 포함, 월요일 주간 타임라인, 금요일 주간 결산, 답글 "1, 3 완료"·"2번 12/3로"는 다음 실행 때 노션에 반영). 슬랙 커넥터로 올린 글은 대표 본인 이름이라 푸시가 울리지 않으므로, 알림이 필요한 글은 반드시 웹후크로 보낸다(환경 변수 `SLACK_WEBHOOK_URL` = #일정관리, `SLACK_WEBHOOK_TIMELINE` = #업무타임라인; 값은 출력·저장 금지, `HOOK="https://${VAR##*https://}"`로 정규화). 대표가 대화에 업무 타임라인(시각·할 일 목록)을 적으면 `#업무타임라인`(C0CMGQAL7PF)에도 올리고, 시각이 있는 항목은 그 시각에 맞춰 팔로업 알림을 보내며, 시각이 없는 항목은 하루 3회 브리핑에 포함한다. 환경 변수는 새 세션에서만 읽히므로, 변수가 없는 세션에서는 변수를 가진 세션에 전송을 넘긴다(대표 지시 2026-11-28).

## Project Overview

PPT Master is a presentation workflow package with SVG-authoring and direct-PPTX
route families. The main SVG family uses Strategist → Image_Generator → Executor
to convert source documents into editable DrawingML. Direct-PPTX routes preserve
an existing PowerPoint package and use their own execution gates.

**Main SVG Pipeline**: `Source Document → Create Project → [Template] → Strategist confirmation stage → [Image_Generator] → Executor Live Preview → Quality Check → Post-processing → Export PPTX`

**Route selection authority**:
[`.claude/skills/ppt-master/workflows/routing.md`](.claude/skills/ppt-master/workflows/routing.md)
owns the complete matrix and wins over every summary below.

| Selected family | Full execution owner(s) |
|---|---|
| New SVG-authored deck or PPTX re-architecture | [Main `ppt-master/SKILL.md`](.claude/skills/ppt-master/SKILL.md) |
| Existing PPTX, strict 1:1 wording/page preservation with visual redesign | [`beautify-pptx.md`](.claude/skills/ppt-master/workflows/beautify-pptx.md), then the main skill only at its explicit shared-SVG handoff |
| Raw PPTX template plus new material/topic | [`ppt-template-fill/SKILL.md`](.claude/skills/ppt-template-fill/SKILL.md) only |
| Finished PPTX, stable visible content/layout, add notes/audio/timing/transitions | [`native-enhance-pptx/SKILL.md`](.claude/skills/native-enhance-pptx/SKILL.md), then its required execution workflow |
| Reusable template creation or another standalone workflow | The selected workflow; load another owner only at an explicit handoff |

An ambiguous PPTX optimization request stays in the router until its one
discriminator question resolves whether the deck is 1:1 beautify or
re-architectable source. Do not load either full owner before that answer.

## Execution Ownership

- The selected skill or workflow owns its confirmations, preflight, validation,
  recovery, export, and completion gates. This root file adds none.
- Shared scripts do not transfer gate ownership between SVG and direct-PPTX
  families.
- Topic research, template creation, and post-route workflows load the next
  owner only when their own procedure declares a handoff.

## Font Policy (install-local, standing preference)

- Every SVG-authored deck uses **Pretendard** as the fixed font family — do not propose or pick other families unless the user explicitly asks in the current conversation. Hierarchy comes from weight/size, not family switching. Direct-PPTX routes preserve source fonts unless their selected owner says otherwise. Full contract: [`strategist.md §g` install-local font lock](.claude/skills/ppt-master/references/strategist.md).
- Stack: `Pretendard, "Malgun Gothic", sans-serif`; intermediate weights use installed family names (`"Pretendard Medium"`, `"Pretendard SemiBold"`, etc.).
- Font files are bundled at [`.claude/skills/ppt-master/assets/fonts/Pretendard/`](.claude/skills/ppt-master/assets/fonts/Pretendard/) (SIL OFL) and installed user-level on this machine. PPTX does not embed fonts — decks shared to other machines need Pretendard installed there.

## Required Conventions

- **Repo-wide style rules** — when editing prompt files under [`.claude/skills/ppt-master/references/`](.claude/skills/ppt-master/references/), Python under [`.claude/skills/ppt-master/scripts/`](.claude/skills/ppt-master/scripts/), or any other code/prose in the repo, follow the matching style rule in [`docs/rules/`](docs/rules/).
- **Markdown language consistency** — Markdown files under `.claude/skills/ppt-master/workflows/`, `.claude/skills/ppt-master/references/`, and `docs/` are currently single-language per directory. New files mirror the language of their siblings; do not mix English scaffolding with Chinese paragraphs (or vice versa) inside one file. Chat replies are unaffected.

## Compatibility Boundary

- The slide-master areas of this repository (`.claude/skills/`, `docs/`, `projects/`, `requirements.txt`) form a workflow/skill package, not an app or service scaffold. (The Next.js app under `src/` keeps its own conventions, including `tests/`.)
- Do NOT assume generic-project conventions like `.worktrees/`, `tests/`, or mandatory branch setup unless the user explicitly requests them.
- On conflict with a generic coding skill, prioritize the selected repo-local
  execution owner. The main [`ppt-master/SKILL.md`](.claude/skills/ppt-master/SKILL.md)
  has that role only when routing selected the main SVG family or an explicit
  shared-SVG handoff.

## Execution Pointers

Commands and defaults belong to the selected owner; use these pointers instead
of treating a root-level command list as a gate checklist.

| Work | Runtime authority |
|---|---|
| Route selection | [`routing.md`](.claude/skills/ppt-master/workflows/routing.md) |
| Main SVG generation and re-architecture | [`ppt-master/SKILL.md`](.claude/skills/ppt-master/SKILL.md) |
| Strict 1:1 SVG beautify | [`beautify-pptx.md`](.claude/skills/ppt-master/workflows/beautify-pptx.md) and only the shared main steps it invokes |
| Raw template fill | [`ppt-template-fill/SKILL.md`](.claude/skills/ppt-template-fill/SKILL.md) |
| Finished-PPTX native enhancement | [`native-enhance-pptx/SKILL.md`](.claude/skills/native-enhance-pptx/SKILL.md) |
| Standalone workflow inventory | [`workflows/index.md`](.claude/skills/ppt-master/workflows/index.md) |

## Core Directories

- `.claude/skills/ppt-master/SKILL.md` — main SVG workflow authority.
- `.claude/skills/ppt-template-fill/SKILL.md` — raw-template direct-PPTX authority.
- `.claude/skills/native-enhance-pptx/SKILL.md` — finished-PPTX enhancement entry owner.
- `.claude/skills/ppt-master/references/` — role definitions and technical specifications.
- `.claude/skills/ppt-master/scripts/` — runnable tool scripts.
- `.claude/skills/ppt-master/scripts/docs/` — topic-focused script docs.
- `.claude/skills/ppt-master/templates/` — layout templates, chart templates, icon library, brand presets.
- `.claude/skills/ppt-master/workflows/` — standalone workflow files.
- `docs/` — user-facing documentation (FAQ, installation, technical design, templates guide, audio narration).
- `docs/rules/` — repo-wide style rules.
- `projects/` — user project workspace.
