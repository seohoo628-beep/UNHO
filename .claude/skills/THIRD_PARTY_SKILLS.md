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
