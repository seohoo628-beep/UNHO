// 기능 온·오프 스위치 (서버·클라이언트 공용).
//
// 2026-12-28 대표 지시: '자동기획 콘텐츠 승인'(AI 자동기획·자동발행) 기능을 내린다.
//  - 메뉴·사이드바·더보기·홈·대시보드 진입 링크 제거
//  - /approvals 직접 접속 시 "사용 중지된 기능입니다" 안내 화면
//  - 마케터 자동기획 실행(크론·API·서버 액션) 차단
// 기존 DB(ai_outputs 52건 등)는 삭제하지 않고 그대로 보관한다. 다시 켜려면 false로.
export const AUTO_CONTENT_PUBLISH_DISABLED = true;
export const AUTO_CONTENT_DISABLED_MESSAGE = "사용 중지된 기능입니다.";
