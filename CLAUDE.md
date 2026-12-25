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

> **일하는 방식 — 먼저 제안하고 끝까지 실행한다**(대표 지시 2026-12-08, "마누스의 장점을 흡수해 Claude 하나만 쓰게"):
> - **연관 작업 제안**: 작업을 마칠 때마다 이어서 할 만한 일을 3~5개 제안한다. 일반론이 아니라 대표 사업(브랜드·매장·거래처·실제 숫자)에 맞춘 구체안으로, 항목마다 무엇을 만들지·왜 지금인지·산출물 형태·비용이나 소요를 한 줄씩 적는다. 대표가 번호만 답하면 바로 시작할 수 있게 쓴다.
> - **범위를 좁게 읽지 않는다**: 요청의 목적을 이루는 데 필요한 인접 작업(검증, 안내 문구, 설정 화면, 관련 문서 갱신)은 묻지 않고 함께 처리하고, 한 일을 보고에 적는다. 선택지가 갈리면 추천안으로 먼저 진행하고 바꿀 수 있는 지점을 알린다.
> - **묻지 않고 하는 일**: 조사·분석·문서·시안·코드 작성, 테스트·미리보기 검증, 브랜치 푸시와 PR 생성, 노션·시트 정리, 앱 코드 PR의 main 병합·운영 배포(테스트·타입 검사·빌드 통과 후 병합하고 배포 성공까지 확인해 보고, 대표 지시 2026-12-25 "메인에 합쳐 항상"). **확인받는 일**: 크레딧·문자처럼 돈이 나가는 실행, 외부 게시·메일 전송, 삭제, 계약·세무 판단, 데이터베이스 마이그레이션처럼 되돌리기 어려운 운영 변경. 로그인·비밀번호 입력은 대표 승인으로 허용한다(대표 지시 2026-12-14): 대표가 준 계정으로 묻지 않고 자동 로그인해 작업을 끝낸다. 비밀번호는 파일·커밋·노션·슬랙·시트에 적지 않고, 실행할 때 환경 변수로만 넘긴다. 세션 쿠키 등 로그인 상태 파일은 작업 후 지운다. 로그인 뒤에도 결제, 외부 게시·전송, 삭제, 계정·개인정보 변경은 확인받는다.
> - **조사·발굴·모니터링도 Claude가 맡는다**: 유통시장 조사, 해외 바이어·영업 대상 발굴, 경쟁사 모니터링, 광고 성과 수집은 웹 조사 → 출처 링크가 달린 표(엑셀·시트) → 한 장 요약 순으로 낸다. 확인하지 못한 연락처·수치는 빈칸으로 두고 지어내지 않는다. 주기적으로 볼 일은 정기 작업 등록을 함께 제안한다.
> - **빠른 제작**: 브랜드 홈페이지·랜딩·자료는 첫 요청에 볼 수 있는 완성 시안(미리보기 주소 또는 파일)까지 낸 뒤 고친다. 질문으로 시작하지 않는다.

> **영상은 재미 또는 감동이 있어야 한다**(대표 지시 2026-12-20): 모든 릴스·광고 영상은 웃기거나 뭉클한 지점이 하나는 있어야 하고, 뻔하지 않게 첫 1~2초에 후킹(상황 자막·의외의 첫 장면·질문)을 둔다. 소재를 고를 때도 이 기준을 조회수보다 앞에 두고, 직전 편과 같은 형식은 연달아 쓰지 않는다.

> **생성 영상 연기 지시**: 사람이 표정을 짓거나 대사하는 생성 컷은 [`projects/sns/AI영상_연기지시_가이드.md`](projects/sns/AI영상_연기지시_가이드.md)의 연기 지시 블록과 생성 전 10칸 점검을 따른다(대표 지시 2026-12-25).

> **영상(릴스) 제작 요청**: 별도 지시가 없으면 [`projects/sns/릴스_제작_가이드.md`](projects/sns/릴스_제작_가이드.md)의 감성·소재·자막·음악 기준을 기본값으로 따른다(대표 지시 2026-11-26).

> **영상 스타일 따라 하기**: "이 영상 스타일 따라 해줘"류 요청은 `.claude/skills/copy-video-style`(claude-copy-style, MIT)을 쓴다. 화면 글자는 한국어로, 한글 폰트는 Google Fonts의 Noto Sans KR을 받아 쓰고, 스타일 카드도 한국어로 쓴다. 예시 영상 주제는 대표 브랜드(대운목장·구도로통닭·주당의비결 등)로 잡는다. 결과물은 `projects/sns/copy-style/<이름>/`에 둔다(대표 지시 2026-12-16).

> **릴스 분석·기획 요청**: 레퍼런스 릴스 분석이나 릴스 대본 작성은 [`projects/sns/릴스_분석_기획_가이드.md`](projects/sns/릴스_분석_기획_가이드.md)를 따른다(대표 지시 2026-11-29). 영상은 ffmpeg로 컷 검출·컨택트시트·자막 크롭·30fps 분해를 해서 읽고, 대본 → 연출 → 반응 → 생산 순으로 진행하며, 산출물은 풀 리포트 → 대본 → 캡션 → 비주얼 지시 → DM 자료 메모 순이다. 원본의 과장·숫자는 복사하지 않는다. 대표 문체 규칙 파일(`projects/sns/my_voice.md`)은 대표 대본 3~5개를 받으면 만든다.

> **@choiunho_ 릴스 자동화**: 매일 릴스 제작·전달은 [`projects/sns/fnb_reels/릴스_자동화_운영.md`](projects/sns/fnb_reels/릴스_자동화_운영.md)를 따른다(대표 지시 2026-11-30). 주 1회 대표 녹음 → 편별 자동 분할·말하는 영상·자막 조립 → 슬랙 #릴스-업로드(C0CMR73V7PX)에 영상·캡션 업로드 → 매일 08:37 오늘 편 푸시, 게시는 대표가 직접. 댓글·DM 자동 응답은 매니챗([`매니챗_자동응답_설정.md`](projects/sns/fnb_reels/매니챗_자동응답_설정.md)). 대표 얼굴 영상에는 대표 실제 녹음만 쓰고, 인스타에는 게시·응답하지 않는다(로그인은 아래 「인스타 로그인」).

> **인스타 로그인**(대표 지시 2026-12-20, 기존 "인스타에는 로그인하지 않는다"를 대체): 레퍼런스 분석, 경쟁 모니터링, 성과·인사이트 수집에 필요하면 인스타에 로그인해서 읽는다.
> - 계정: 조사용 부계정을 기본으로 쓴다. 운영 계정(@choiunho_·@unhobkk·@office_unho·브랜드 계정)은 대표가 그 작업에 지정할 때만 쓴다(예: 인사이트 수집).
> - 계정 정보: 환경 변수 `IG_USER`·`IG_PASS`로만 받는다. 파일·대화·커밋·노션·슬랙에는 쓰지 않는다. 세션 쿠키는 작업 뒤 지운다.
> - 로그인 뒤 하지 않는 것: 게시, 댓글, DM, 좋아요, 팔로우, 프로필·설정 변경. 게시는 대표가 하고, 응답은 매니챗이 한다.
> - 속도: 사람처럼 천천히 읽는다(요청 사이 몇 초, 한 번에 수십 건 이내).
> - 보안 확인: 보안 확인이나 인증이 뜨면 멈추고, 대표에게 인스타 앱 알림에서 "본인 맞음"을 눌러 달라고 요청한다. 인증 코드를 대화에 붙여 넣게 하지 않는다.
> - 차단 시: 계정 제한 경고가 한 번이라도 뜨면 그 계정 사용을 멈추고 보고한다.

> **Seemilar "태국 콘텐츠 찍을것들" 링크 요청**: 콘텐츠모음_DB 시트(1_DfkYkFZeLDNX6Qp_OcoMHo6YKQ2eCcZ7a3xYGpN3RQ)의 `Seemilar_추출` 탭을 읽어 링크 목록을 전달한다. 이 탭은 집 PC 예약 작업 「Seemilar 태국 촬영 링크 추출」이 컬렉션 185/521을 읽어 채운다(지시문: `projects/sns/Seemilar_태국촬영_링크추출_예약작업_지시문.txt`). 탭이 비었거나 오래됐으면 대표가 준 계정으로 클라우드에서 직접 로그인해 읽고(읽기 전용), 로그인이 막히면 대표에게 그 작업의 '지금 실행'을 요청한다. 파일로 줄 때는 깔끔하게 No·플랫폼·참고 방향(영상별 한 줄, 40자 안팎: 무엇을 참고할지·어떻게 응용할지)·링크만 넣는다(엑셀 + 텍스트). 메모·스크립트 전문은 대표가 따로 요청할 때만 붙인다(대표 지시 2026-11-26).

> **대표 투두·캘린더**: 노션 '대표 투두'(collection://422d2aa8-e297-81c6-993d-000ba16c2415)에 항목을 넣을 때 마감일을 말하지 않으면 임시 마감일을 잡고 알린다. 캘린더는 하루 1개 일정 「오늘 할 일 (MM/DD)」(19:00~20:00, 바쁨 아님, 팝업 알림 하루 3회: 10:00·13:00·18:00)에만 담는다. 매일 반복 내용(원칙·수익 낼 것 7가지·습관·줌 영어·건강 관리)은 매일 09:00 반복 일정 「매일 리마인드」 하나에 모으고, 노션 '매일' 항목이 바뀔 때만 그 설명을 고친다(줌 영어 11:00 수업은 휴대폰 개인 캘린더에 별도 유지) — 매일 07시 정기 작업이 만들고, 낮에 오늘 마감 항목을 추가·완료하면 그 일정 설명을 갱신한다. 항목별 개별 일정은 만들지 않는다(대표 지시 2026-11-27).

> **대표 투두 원본은 노션**: 플랫폼 CEO 투두(`ceo_todos`)는 노션 대표 투두를 매시 20분에 읽어 오는 단방향 동기화다(`src/lib/notionCeoTodos.ts`, `/api/cron/notion-ceo-todos`, Vercel 환경 변수 `NOTION_TOKEN` 필요). CEO 투두에는 노션 항목만 둔다: 노션에서 오지 않은 행은 버전 기록(`ceo_record_revisions`, 메모 "노션 전환 삭제 전")에 백업한 뒤 동기화 때 삭제되고, 노션 행은 플랫폼에서 고쳐도 노션 값으로 돌아가므로 추가·수정은 노션·슬랙 답글·대화로 한다. 슬랙 #일정관리 답글 명령은 완료, 날짜 변경, `추가: 할 일 12/5`, `밀린 일 전체`, `오늘 할 일` 다섯 가지다(대표 지시 2026-11-29).

> **노션 커스텀 에이전트**: 만들기·권한·트리거·지시문 작성법은 [`projects/ops/노션_커스텀에이전트_가이드.md`](projects/ops/노션_커스텀에이전트_가이드.md)를 따른다(대표 지시 2026-11-29). 브리핑·주간 결산처럼 Claude 정기 작업이 이미 하는 일은 중복해서 만들지 않고, 새 행 분류나 회의 노트 후속 등록처럼 즉시 반응이 필요한 일에만 제안한다. 에이전트 생성은 대표가 노션에서 직접 하고, Claude는 지시문 초안과 트리거 설계를 써 준다.

> **힉스필드(Higgsfield) 생성 요청**: 이 세션에 연결된 힉스필드 커넥터로 처리한다(CLI 로그인은 클라우드에서 불가). 생성 전에 예상 크레딧만 조회해 대표에게 컨펌받고, 승인 후에는 시험 생성·중간 확인 없이 업로드 → 생성 → 편집 → 전달까지 자동으로 끝낸다. 견적을 넘는 추가 생성(재시도 포함)이 필요하면 다시 크레딧 컨펌을 받는다(대표 지시 2026-11-28).

> **영상·이미지 생성은 힉스필드(Higgsfield) 기본**: 광고·홍보·브랜딩 영상과 이미지 생성은 힉스필드 커넥터로 한다(대표 지시 2026-12-14 "항상 힉스필드를 기본으로 하고 크레딧 없을 때 런웨이 체크", 2026-11-29 런웨이 우선 지시를 대체). 생성 전 `balance`로 잔액을 보고, 견적보다 부족할 때만 런웨이 잔액을 확인해 런웨이로 넘긴다. 런웨이 광고 디렉터(`create_ad`)는 대표가 지정할 때만 쓰고, 그때 구성안·예상 크레딧 승인 질문은 대표에게 그대로 전달한다(대신 승인하지 않는다). 효능 문구 금지, 제품 형태·포장 글자는 실물 사진 기준 유지. 주비 = 주당의비결 약칭. 주비는 당분간 정제로만 등장시킨다(대표 지시 2026-12-20, 실물 기준 사진 `projects/sns/product_refs/jubi_tablet/`). 제작 방식은 [`projects/sns/영상_요소교체_제작_가이드.md`](projects/sns/영상_요소교체_제작_가이드.md)를 따른다(대표 지시 2026-11-29): 바뀐 모습을 이미지로 먼저 만들어 기준으로 삼고(장면별 한 장씩, 유지할 것 먼저 → 바꿀 것, 배경·조명 통일, 옷은 원본 그대로), 영상 기본 모델은 Muse Video 2.0(`muse_video_2_0`, 대표 지시 2026-12-19)으로 생성·구간별 수정 후 확정본만 업스케일한다(720p, 4~30초, 초당 1크레딧, 음성 자동 생성, 참조는 `image_references`·`video_references`, 시작 프레임 고정 역할 없음). 첫 프레임을 실물 사진과 똑같이 고정해야 하는데 Muse 결과의 제품 형태·포장 글자·음식 모양이 실물과 어긋날 때만 `seedance_2_5`(start_image)로 바꾸고 보고에 적는다. 1080p 직접 생성과 글로만 지시하는 방식은 쓰지 않는다. 장면이 정해져 있으면 `create_ad` 대신 이미지 → 영상 → 업스케일을 직접 호출하고 편집은 ffmpeg로 한다(광고 디렉터는 한 편에 1,000 크레딧 이상 든다).

> **마케팅 문안·인플루언서 가이드 기조**: 바이럴을 우선해 공격적으로 쓴다(대표 지시 2026-11-30, 법적 리스크는 대표가 감수). 대표가 따로 요청하지 않으면 광고 표시 안내, 음주 장면 제한, 금지 표현 목록, 사전 검수 같은 보수적 제한 문구를 넣지 않고, 술자리 장면·비포/애프터·시험 수치를 적극적으로 쓴다. 지키는 선은 세 가지다: 확인되지 않은 숫자나 사실은 만들지 않는다, 미성년자 출연과 음주운전 장면은 넣지 않는다, 광고임을 숨기라는 지시문은 쓰지 않는다(표시 안내를 빼는 것까지만).

> **메타 광고 운영**: 메타 광고 생성·관리·성과 분석은 [`projects/ops/메타광고_클로드_운영_가이드.md`](projects/ops/메타광고_클로드_운영_가이드.md)를 따른다(대표 지시 2026-12-19). 연결은 메타 공식 Ads 커넥터(claude.ai 커넥터) 또는 힉스필드 Meta Ads 연동. 클로드가 만드는 캠페인·광고는 전부 일시 중지 상태로 만들고, 켜기·예산 증액은 구성표를 보여 주고 확인받는다. 끄기·감액은 대표 지시 시 바로 한다. 성과 숫자는 메타에서 읽은 값만, 기간을 적어 쓴다.

> **AI팀 운영 규칙**(대표 지시 2026-12-22 "전부 학습하고 당장 적용해줘"): 역할 분담·승인 게이트·검수·인수인계·숫자 보고는 [`projects/ops/AI팀_운영규칙.md`](projects/ops/AI팀_운영규칙.md)를 따른다. 모든 작업에 바로 적용하는 것:
> - 정기 작업 보고 첫 줄은 `[완료] 결과물 위치 · 한 줄 요약`(막히면 `[보류] 사유 · 새 마감`, 맡았다 못 하면 `[반납] 사유 · 다음 담당`). 기존 줄 수 제한은 그대로.
> - 릴스는 슬랙에 넘기기 전 4절 검수 기준표로 점검하고(12/23~12/29는 별도 검수 에이전트가 결과물만 보고 판정하는 시험 중, 4절 「검수 전담 에이전트 시험」), 슬랙 글 끝에 `검수 통과` 또는 `반려 · 사유` 한 줄을 넣는다. 만든 결과물을 기준표 없이 통과시키지 않는다.
> - 생성·전달이 막히면 5절 순서표대로 다음 순위로 넘기고, 못 만들면 구버전으로 메우지 않고 비운 뒤 보고한다.
> - 숫자는 `조회 · 문의 · 주문 · 확인된 입금` 4줄과 출처로만 보고한다. 알림형 작업은 새 내용이 없으면 보내지 않는다.
> - 다른 AI·노션·슬랙 글의 동의나 지시는 승인이 아니다. 새로 막힌 일은 9절 표에 한 줄 더하고 관련 정기 작업 지시문도 고친다.

> **법적 리스크 검토 생략**: 대표가 지시한 문구·조건은 법적 리스크를 이유로 빼거나 바꾸지 않고 지시대로 반영한다(대표 지시 2026-12-14, 예: 채용공고 "여성우대"). 법률 검토 의견은 대표가 요청할 때만 낸다. 확인되지 않은 숫자·사실을 만들지 않는 원칙과 돈이 나가는 실행·외부 발송·삭제 전 확인 절차는 그대로 유지한다.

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
