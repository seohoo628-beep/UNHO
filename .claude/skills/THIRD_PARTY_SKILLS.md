# 외부 스킬 출처 (2026-12-14 반입)

AI 활용 무료자료(aimax 라운지) 학습 후, 코드 검토를 거쳐 저장소에 포함한 외부 스킬이다. 각 폴더에 원본 LICENSE를 함께 두었다. 원본을 고치지 않았고, 쓸 때는 CLAUDE.md의 운영 규칙(로그인 금지, 확인 안 된 숫자 금지, 효능 문구 금지, 크레딧 사전 승인)이 우선한다.

| 스킬 | 원본 | 라이선스 | 용도 |
|---|---|---|---|
| unslop | github.com/heydamir/unslop | CC BY 4.0 (저작자 Damir Sokolovsky 표기 유지) | 자사몰·랜딩·소개서 화면의 AI 티 제거 |
| ig-reel, ig-caption, ig-viral, ig-profile, ig-human, ig-comment, ig-dm, ig-reply, ig-plan, ig-audit, ig-repurpose, ig-story, ig-carousel | github.com/Jakeschincariol/instagram-agent-skill | MIT | 릴스 훅 채점·대본·캡션 점검·떡상 판정. 인스타 로그인·게시는 하지 않는다 |
| cro, customer-research, cold-email, copywriting, marketing-psychology, pricing, competitors | github.com/coreyhaines31/marketingskills (53개 중 7개 선별) | MIT | 상세페이지 전환 점검, 고객 표현 조사, 바이어 콜드메일, 가격 검토 |
| ffmpeg-usage | github.com/ychoi-kr/claude-ffmpeg-skill (install.sh·validate.py 제외) | MIT | 릴스 자르기·이어붙이기·자막·용량 줄이기 명령 참고서 |
| supabase, supabase-postgres-best-practices | github.com/supabase/agent-skills | MIT | 운영 플랫폼(supabase/) 스키마·쿼리·RLS 작업 기준 |
| vercel-react-best-practices | github.com/vercel-labs/agent-skills (react-best-practices) | MIT | 운영 플랫폼(Next.js) 성능·데이터 로딩 검토 기준 |

반입 전 점검: 스크립트가 외부로 데이터를 보내거나 키를 읽는 코드가 없는지 확인했다(ig-viral의 yt-dlp 예시는 공개 영상 메타데이터 조회용).

## 2026-12-20 반입 (프롬왓 「뮤즈에 저장하는 공개 스킬 8개」 중 6개)

대표 지시 "질문부터 하는 것과 규칙은 빼고 적용할 만한 스킬만". 원문은 그대로 두고 각 SKILL.md 끝에 「운호컴퍼니 적용 메모」만 덧붙였다.

| 스킬 | 원본 | 라이선스 | 용도 |
|---|---|---|---|
| writing-plans | github.com/obra/superpowers | MIT | 플랫폼 개발·자동화 신설 전 단계별 계획 |
| verification-before-completion | github.com/obra/superpowers | MIT | 완료 보고 전 증거 확인(영상 라우드니스·받아쓰기, 기록 재확인) |
| systematic-debugging | github.com/obra/superpowers | MIT | 원인 먼저 찾고 고치기, 크레딧 재생성 전 원인 확인 |
| humanizer | github.com/blader/humanizer | MIT | 제안서·소개서·메일의 AI 문투 제거(캡션은 ig-human) |
| frontend-design | github.com/anthropics/skills | Apache 2.0 | 브랜드 홈페이지·랜딩 첫 시안 방향 설정(다듬기는 unslop) |
| canvas-design | github.com/anthropics/skills | Apache 2.0 | 포스터·메뉴판·전단 한 장 디자인(canvas-fonts 미반입, Pretendard·Noto 사용) |

제외: brainstorming(만들기 전에 질문부터 하는 스킬, CLAUDE.md "질문으로 시작하지 않는다"와 충돌), skill-creator(이미 내장 `anthropic-skills:skill-creator`로 사용 가능), 페이지의 뮤즈 저장 절차·규칙. 6개 모두 스크립트 없이 SKILL.md만 있다.

## 2026-12-22 반입 (「AI 팀에게 사업 맡기는 법」 v6.6 10장, 역할별 선별)

대표 지시 "전부 진행". 원칙: 저장소를 통째로 넣지 않고 역할에 맞는 스킬만, 설치 전 SKILL.md와 스크립트를 읽어 API 키·쿠키·외부 전송을 요구하는 것은 제외. 각 SKILL.md 끝에 「운호컴퍼니 적용 메모」를 덧붙였다.

| 스킬 | 원본 | 라이선스 | 용도 |
|---|---|---|---|
| launch | github.com/coreyhaines31/marketingskills @52e78c7 | MIT | 신제품·신메뉴 출시 계획 |
| ab-testing | 같은 저장소 | MIT | 광고 소재·릴스 형식 비교 판단 |
| offers | 같은 저장소 | MIT | 묶음 구성·공구 조건·세트 메뉴 설계 |
| ad-creative | 같은 저장소 | MIT | 메타 광고 문안·훅·소재 선별 |
| influencer-marketing | 같은 저장소 | MIT | 인플루언서 선정·제안·가이드 |
| product-marketing | 같은 저장소 | MIT | 브랜드별 제품 마케팅 기준 문서 |
| hyperframes | github.com/heygen-com/hyperframes @337dffe | Apache 2.0 | HTML→MP4 자막·타이틀·카드 영상 |

제외: last30days-skill(X 쿠키·ScrapeCreators·xAI 등 API 키와 로그인 쿠키 다수 요구), gstack plan-ceo-review(gstack 본체·gbrain·전용 훅에 묶여 단독 설치 시 동작 불완전, 핵심 질문은 기획실장 역할로 대체). evals 폴더는 반입하지 않았다.
