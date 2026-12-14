---
name: higgsfield-cinematic-motion
description: |
  힉스필드(Seedance 2.5 등)로 영상을 만들 때 영화 같은 카메라 무빙을 설계해 프롬프트에 넣는 스킬.
  돌리 인·아웃, 오빗, 크레인, 트래킹, 휩팬, 랙 포커스, 돌리 줌, 탑다운 다이브, FPV 등 무빙을
  장면 목적에 맞게 고르고, 시작 구도 → 움직임 → 끝 구도로 쓰는 프롬프트 공식과 브랜드별 샷 레시피를 제공한다.
  Use when: "영화 같은 무빙", "시네마틱", "카메라 워킹", "돌리 인", "오빗", "크레인 샷",
  "광고 영상처럼", "고급스럽게 움직이게", "cinematic camera move" 요청이나 힉스필드·런웨이로
  광고·브랜딩·제품 영상을 생성할 때.
  NOT for: 원본이 고정 카메라인 레퍼런스 카피 릴스(인터뷰·화상회의·원테이크 대사형)는 원본대로 고정 유지.
argument-hint: "[장면 설명] [--brand 주비|코코보틀|뷰티밤|대운목장] [--length 5|10|15]"
allowed-tools: Bash
---

# 힉스필드 시네마틱 무빙

생성 영상이 'AI 영상'처럼 보이는 가장 큰 이유는 카메라가 목적 없이 떠다니기 때문이다.
이 스킬은 **장면마다 한 가지 무빙을 고르고, 시작과 끝 구도를 정해 프롬프트에 박는다.**

## 1. 기본 원칙
1. **한 클립(5초)에 주 무빙 하나.** 돌리 인 + 오빗 + 틸트를 한 번에 쓰면 흔들리고 왜곡된다. 두 개가 필요하면 클립을 나눈다.
2. **시작 구도 → 움직임 → 끝 구도**로 쓴다. "camera moves cinematically" 같은 막연한 표현은 금지.
3. **속도 단어를 붙인다.** slow / steady / smooth / gentle 이 기본. 빠른 무빙(whip pan, FPV)은 전환용 1초 안팎만.
4. **카메라 문장과 피사체 문장을 분리한다.** 피사체 움직임은 작게(고개 돌리기, 잔 들기), 카메라 움직임이 주인공.
5. **키프레임 먼저.** 시작 이미지를 gpt_image_2_6로 확정하고(9:16, 2k, high) seedance_2_5 start_image로 움직인다. 끝 구도까지 중요하면 끝 이미지도 만든다.
6. **480p로 무빙 확인 → 확정본만 업스케일.** 1080p 직접 생성 금지(운영 규칙 `projects/sns/영상_요소교체_제작_가이드.md`).
7. **제품이 나오면** 포장 글자·형태는 실물 사진 기준, 라벨 쪽으로 카메라가 갈 때는 "label stays sharp and legible, no text distortion"을 붙인다. 효능 문구 금지.
8. **레퍼런스 카피 릴스는 원본 무빙을 따른다.** 원본이 고정 카메라면 무빙을 넣지 않는다(시네마틱은 광고·브랜딩 영상용).

## 2. 무빙 사전 (목적 → 무빙 → 프롬프트 표현)
| 목적 | 무빙 | 프롬프트 표현(영문 그대로 사용) |
|---|---|---|
| 집중·몰입, 감정 고조 | 돌리 인 / 푸시 인 | `slow steady dolly-in from a medium shot to a close-up of ...` |
| 공간 공개, 엔딩 여운 | 돌리 아웃 / 풀백 | `smooth pull-back from a close-up of ... revealing the whole ...` |
| 제품·인물 입체감, 고급감 | 오빗(아크) | `slow 90-degree orbit around ..., subject stays centered` |
| 스케일, 오프닝 | 크레인 업·다운 | `crane shot rising from table level to a high angle over ...` |
| 동행감, 현장감 | 트래킹 / 팔로우 | `steady tracking shot following ... from behind at shoulder height` |
| 옆으로 흐르는 고급 연출 | 트럭(측면 이동) | `slow lateral truck from left to right past ...` |
| 장면 전환, 반전 | 휩팬 | `fast whip pan to the right, motion blur, landing on ...` |
| 시선 이동, 디테일 강조 | 랙 포커스 | `rack focus from the foreground ... to the background ...` |
| 깨달음·충격의 한 순간 | 돌리 줌(버티고) | `dolly zoom on ...'s face, background stretches while face stays same size` |
| 위에서 내려오는 오프닝 | 탑다운 다이브 | `top-down overhead shot descending smoothly toward ...` |
| 박진감, 매장 투어 | FPV | `FPV drone glides low through ..., smooth, no shake` |
| 주인공의 위엄 | 로우앵글 히어로 | `low-angle hero shot, camera slowly tilts up to ...` |
| 다큐·리얼 느낌 | 핸드헬드 | `subtle handheld movement, documentary feel` |
| 정적 긴장감 | 락오프 + 미세 푸시 | `locked-off shot with an almost imperceptible push-in` |

함께 쓰는 질감 단어(필요한 것만 1~2개): `35mm lens`, `85mm portrait lens`, `shallow depth of field`, `anamorphic lens flare`, `film grain`, `motivated practical lighting`, `golden hour`, `24fps cinematic motion blur`.

## 3. 프롬프트 공식
```
[스타일 한 줄] Cinematic commercial shot, 35mm, shallow depth of field.
[시작 구도] Starts on a close-up of <피사체> on <장소>.
[카메라 무빙] Camera <무빙 표현>, <속도>, ending on <끝 구도>.
[피사체 움직임] <작은 동작 하나>.
[빛·분위기] <조명>, <색감>.
[고정 조건] Camera motion is smooth with no shake; faces and product shapes stay consistent; no text, no logo distortion.
```
대사가 있으면 `generate_audio: true`와 함께 따옴표 대사를 마지막에 둔다. 대사 장면은 무빙을 작게(락오프 + 미세 푸시) 잡아야 입모양이 안정된다.

## 4. 브랜드별 샷 레시피 (5초 클립 기준)
- **주당의비결(주비) — 술자리**: 시작 테이블 위 소주잔·안주 클로즈업 → `slow lateral truck along the table` → 끝 웃는 일행 미디엄샷. 앰플은 테이블 위 소품으로만 지나간다.
- **코코보틀 — 야시장·더위·골프**: 시작 노점 네온 와이드 → `steady tracking shot following the character through the night market` → 끝 코코보틀을 마시는 옆모습. 골프는 `crane shot rising over the green`.
- **뷰티밤 — 제품·피부결**: `slow 90-degree orbit around the device on a marble surface` + `rack focus to the skin texture`. 피부 변화 단정 표현 금지.
- **대운목장(F&B)**: 고기·불판은 `top-down overhead shot descending toward the grill` → 지글거림 클로즈업 `slow dolly-in`. 매장 소개는 `FPV glide through the entrance to the table`.
- **엔딩 공통**: `smooth pull-back revealing the whole scene` 한 컷으로 여운. 엔드카드 대신 쓴다(제품 노출 원칙).

## 5. 진행 순서
1. 장면 목록을 만들고 장면마다 2장 표에서 무빙 하나를 고른다.
2. 장면별 키프레임 이미지 생성(장당 2크레딧) → 확인.
3. seedance_2_5, 480p, start_image, 5초(15크레딧) 또는 대사 15초(45크레딧)로 무빙 생성.
4. 흔들림·얼굴 변형·라벨 깨짐 확인 → 해당 클립만 재생성.
5. 확정 클립만 업스케일, ffmpeg로 연결(컷 사이 0.2초 이내 크로스페이드 또는 휩팬으로 연결).
6. 생성 전 예상 크레딧을 대표에게 알리고 승인받는다(매일 릴스 편당 51 이내 승인분은 그 범위 안에서 진행).

## 6. 힉스필드 내장 무빙 프리셋 (제품 단독 컷에 빠르게)
`get_preset_instructions`로 불러 쓴다: `/push-in`, `/pull-back`, `/crane-reveal`, `/whip-pan`, `/topdown-dive`, `/half-turn`, `/product-spin`, `/macro-glide`, `/texture-track`, `/label-trace`, `/light-sweep`, `/floating-roll`.
인물·스토리 장면은 프리셋보다 3장 공식으로 직접 쓰는 편이 통제가 쉽다.

## 7. 실패 패턴과 수정
| 증상 | 원인 | 수정 |
|---|---|---|
| 카메라가 출렁임 | 무빙 2개 이상, 속도 단어 없음 | 무빙 하나 + `slow, steady, no shake` |
| 끝 구도가 엉뚱함 | 끝 상태 미지정 | `ending on ...` 추가, 필요하면 끝 키프레임 |
| 얼굴이 바뀜 | 오빗 각도 과다 | 오빗 90도 이하, `face stays consistent` |
| 라벨 글자 깨짐 | 라벨 쪽 근접 무빙 | 라벨에서 거리 유지, `label stays sharp and legible` |
| 정지 화면 같음 | 무빙 표현이 추상적 | 구체 무빙 + 출발·도착 구도 명시 |
