# AI 영상 연기 지시 가이드

대표 지시 2026-12-25 「학습해」. 출처: 컷오븐(@cutoven.ai) 네이버 블로그 「AI 자연스러운 연기시키는 꿀팁 10가지」(blog.naver.com/cutovenai/224499931956). 원문은 시댄스 2.5 기준이라, 우리 기본 모델인 뮤즈 비디오 2.0(`muse_video_2_0`)과 한국어·태국어 대사에 맞게 고쳐 정리했다.

**적용 범위**: 사람이 나와 표정을 짓거나 대사를 하는 모든 생성 영상. 태국채널(@unhobkk), 직장인생존기(@office_unho), 대운목장 인물 컷, 광고 영상이 해당한다. 음식만 나오는 컷이나 몽타주에는 쓰지 않는다.

**쓰는 자리**: 영상 프롬프트 맨 끝에 「연기 지시」 블록을 붙인다. 장면·인물·카메라 지시는 지금처럼 앞에 두고, 연기 부분만 아래 틀로 바꾼다.

## 왜 바꾸나

"기쁘게", "화나게"처럼 감정 이름만 적으면 모델이 평균적인 표정으로 채운다. 그래서 웃는데 눈이 안 웃고, 대사가 국어책처럼 나온다. 감정 대신 몸에서 일어나는 일을, 한 표정 대신 순서를, 크게 대신 작게 지시한다.

## 10가지 원칙

| # | 원칙 | 프롬프트에 쓰는 법 |
|---|---|---|
| 1 | 감정 이름 대신 몸의 반응 | "angry" 대신 jaw sets, nostrils flare, exhales through the nose |
| 2 | 세기를 숫자로 | `Emotional intensity 2 → 5 → 8`. 2~3에서 시작한다. 일상 장면은 3~6, 9~10은 한 편에 한 번 |
| 3 | 표정을 순서로 | 시작 표정 → 눈이 먼저 반응 → 작게 새어 나옴 → 터짐 → 수습. 초 단위로 나눈다. 한 컷에서 감정 전환은 한 번만 |
| 4 | 대사 앞 반응, 뒤 여운 | 반응 → 대사 → 여운. 대사 뒤 1초를 꼭 적는다 |
| 5 | 깜빡임·숨 | blinks twice, swallows, a sharp inhale 중 줄마다 한두 개만. 끝에 `Small natural head movements and breathing throughout.` |
| 6 | 시선 자리 | 상대가 어디 있는지 먼저 적는다. 생각할 때 한 번 눈을 뗀다. 렌즈를 보는 건 시청자에게 말할 때만 |
| 7 | 작게 | `A restrained, natural performance. Small expressions, no exaggerated faces.` very·dramatically는 쓰지 않는다. tries not to(참는다)가 가장 잘 통한다 |
| 8 | 말투·속도·발음 | 대사 앞에 말투를 적는다. 형용사보다 비유가 낫다(like asking a boss for permission) |
| 9 | 손에 할 일 | 대사 하나에 동작 하나, "as he speaks"로 겹친다. 손에 든 물건(컵·펜·휴대폰)을 미리 정한다 |
| 10 | 상황을 첫 줄에 | 방금 무슨 일이 있었나, 상대는 누구인가, 원하는 것과 숨기는 것 |

## 대사 규칙 (뮤즈 2.0, 음성 자동 생성)

- **말투 지정**: 대사 앞에 `in natural everyday Korean` / `in natural everyday Thai`를 넣는다. 빠지면 아나운서처럼 또박또박 읽는다.
- **길이**: 한국어는 1초에 6글자 안팎이다. 컷 길이는 대사 글자 수 ÷ 6에 앞 반응과 뒤 여운 약 2초를 더해 잡는다. 한 컷에는 한두 문장까지만 넣는다. 태국어 속도는 아직 재지 않았다. 받아쓰기 결과로 초당 음절 수를 기록표 메모에 쌓고, 값이 생기면 여기에 적는다.
- **발음**: 헷갈리는 말은 소리 나는 대로 적는다. 숫자는 한글로(70% → 칠십 퍼센트, 3개 → 세 개), 영문은 한글로(AI → 에이아이) 쓴다. 태국 EP09에서 "환타"가 "판타"로 나와 재생성한 일이 이 경우다. 브랜드·외래어는 대사 안에 한글 발음으로 쓴다.
- **두 사람 핑퐁**: 아래 문장을 넣는다. 받아치는 사람은 하던 일을 하면서 대답하게 하고, 듣는 사람의 리액션도 한 줄 적는다.
  `Quick, natural back-and-forth at normal speaking speed: each reply starts the instant the other finishes. One person speaks at a time; the listener keeps lips closed and reacts with small nods and glances.`
- **자막 타이밍**: 대사 뒤 여운 1초를 두면 끝대사 자막이 잘리지 않는다. 12/23과 12/25 검수에서 자막이 빠르다는 반려가 두 번 나왔다. 여운이 있으면 음성 시작을 맞추기 쉽다.

## 밈 채널에 맞춘 쓰는 법

- **무표정 반전**: 직장인생존기·태국채널 웃음의 대부분은 "참다가 새는" 데서 나온다. 끝대사 직전은 세기 2~3으로 누르고, 대사 뒤 여운에서 4~5로 살짝 샌다. 터뜨리지 않는다.
- **감동 편**: 슬픔은 우는 장면이 아니라 tries not to cry로 지시한다. 위를 보며 빠르게 깜빡이는 쪽이 진짜 같다.
- **팀장·신입 고정 인물**: 인물마다 버릇 동작을 하나씩 정해 편마다 반복한다. 예를 들어 팀장은 펜으로 책상 두드리기, 신입은 목덜미 긁기. 연속성이 생기고 손이 비지 않는다.
- **태국 친구**: 태국어 대사에는 반드시 `in natural everyday Thai`를 붙인다. 한국어를 섞는 반전 대사는 따옴표 안에 한글로 적고, 바로 뒤에 `spoken in Korean with a light Thai accent`를 적는다.

## 연기 지시 틀 (프롬프트 맨 끝에 붙인다)

```
[방금 무슨 일이 있었나]. [상대가 누구이고 화면 어디에 있나]. [원하는 것 / 숨기는 것].
A restrained, natural performance. Small expressions, no exaggerated faces. Emotional intensity [2] → [5] → [8].
0-[a]s: [시작 표정과 시선], [깜빡임 또는 숨] (intensity [2]).
[a]-[b]s: [눈이 먼저 반응], [작게 새어 나옴] (intensity [5]).
[b]-[c]s: [말하면서 하는 손동작], [말투 또는 비유], in natural everyday [Korean/Thai] (intensity [8]): "[대사, 소리 나는 대로]"
[c]-[N]s: after the line, [여운: 표정 유지 / 상대를 살핌 / 하던 일로 돌아감].
Small natural head movements and breathing throughout.
```

### 예시 (직장인생존기, 15초 원테이크 중 끝 4초)

```
The team lead has just seen that the new hire's screen is full of random letters. The new hire sits just off-screen to the right; the lead looks at him, never into the lens. He wants to scold him but is hiding that his own screen is the same.
A restrained, natural performance. Small expressions, no exaggerated faces. Emotional intensity 2 → 3 → 4.
11-12s: the lead stares at the monitor, face blank, blinks once slowly (intensity 2).
12-13s: his eyes drop to his own monitor for a moment, he swallows (intensity 3).
13-14.2s: tapping his pen on the desk as he speaks, flat and tired, like admitting something to a friend, in natural everyday Korean (intensity 4): "나도 복잡해."
14.2-15s: after the line, he keeps a straight face and turns back to his screen.
Small natural head movements and breathing throughout.
```

## 생성 전 점검 (10칸)

영상 생성 버튼을 누르기 전에 확인한다. 하나라도 빠지면 프롬프트를 고친 뒤 생성한다.

1. 감정 단어 대신 몸의 반응을 적었나
2. 세기가 낮은 숫자에서 올라가나
3. 표정이 순서로 되어 있나(감정 전환은 한 번)
4. 대사 앞 반응과 뒤 여운 1초가 있나
5. 깜빡임이나 숨이 한 번은 있나
6. 상대 위치와 시선을 적었나
7. 「살짝·참으며」처럼 작게 하라는 말이 있나
8. 말투, 길이(한국어 초당 6자), 발음을 소리 나는 대로 챙겼나
9. 손이나 몸이 할 일이 있나
10. 방금 무슨 일이 있었는지 첫 줄에 적었나

## 기록

- 편마다 기록표 메모에 「연기 지시 적용」과 재생성 여부를 적는다. 2주 뒤(2027-01-08) 적용 전후의 재생성 횟수와 검수 반려 사유를 비교해, 효과가 없는 항목은 이 가이드에서 뺀다.
- 원문의 숫자와 표현은 시댄스 기준이다. 뮤즈에서 과하거나 약하게 나오면 세기 숫자부터 조정하고, 조정값을 여기에 적는다.
