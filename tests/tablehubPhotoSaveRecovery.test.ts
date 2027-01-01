// 2027-01-01 "김정희 점장님 영수증 반영 중… 멈춤" 회귀 방지.
// 저장(서버 액션) 요청이 거절·타임아웃·네트워크 끊김으로 실패해도 화면이 「반영 중…」/「저장 중…」에 갇히면 안 된다.
// - 사진 입력 모달(예약·식자재·근무표)의 저장은 try/catch/finally 로 saving 을 반드시 푼다.
// - store 의 서버 액션 호출(thSave 등)은 예외를 잡아 안내 토스트를 띄우고 false 를 돌려준다.
// - thSave 의 알림함·푸시는 시간 제한을 두고, web-push 는 소켓 타임아웃을 건다(응답 없는 푸시 구독이 저장을 붙잡지 않게).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("사진 입력 모달 세 곳의 저장은 실패해도 saving 을 푼다(try/catch/finally)", () => {
  const cap = src("../src/tablehub/components/PhotoCapture.tsx");
  // 저장 중 문구 세 개(예약 등록·식자재 반영·근무 저장) 모두 finally 로 saving 을 해제한다.
  const finallyCount = (cap.match(/finally \{\s*setSaving\(false\);\s*\}/g) ?? []).length;
  assert.equal(finallyCount, 3, "예약·식자재·근무표 submit 모두 finally { setSaving(false) }");
  // await th.save 앞뒤로 실패를 잡는 catch 가 있어야 한다(없으면 거절된 약속이 saving=true 로 남는다).
  const submits = cap.split("async function submit()").slice(1);
  assert.equal(submits.length, 3);
  for (const s of submits) {
    const body = s.slice(0, 2200);
    assert.ok(body.includes("await th.save("), "submit 안에서 th.save 를 부른다");
    assert.ok(body.includes("catch (e)"), "submit 이 예외를 잡는다");
    assert.ok(body.includes("finally"), "submit 이 finally 로 saving 을 푼다");
  }
  assert.ok(cap.includes("function saveFailedText("), "실패 안내 문구 공용 함수");
  assert.ok(cap.includes("저장하지 못했습니다"), "실패 토스트 문구");
});

test("store 의 서버 액션 호출은 거절돼도 던지지 않고 안내 토스트 후 false 를 돌려준다", () => {
  const store = src("../src/tablehub/lib/store.tsx");
  assert.ok(store.includes("const callFailed = useCallback("), "공용 실패 처리");
  assert.ok(store.includes("catch (e) { callFailed(\"저장\", e); return false; }"), "thSave 예외를 잡는다");
  assert.ok(store.includes("catch (e) { callFailed(\"수정\", e); return false; }"), "thUpdateTx 예외를 잡는다");
  assert.ok(store.includes("catch (e) { callFailed(\"삭제\", e); return false; }"), "thRemove 예외를 잡는다");
  assert.ok(store.includes("catch (e) { callFailed(\"가져오기\", e); return null; }"), "thImport 예외를 잡는다");
  assert.ok(store.includes("catch (e) { callFailed(\"되돌리기\", e); return false; }"), "thUndoBatch 예외를 잡는다");
  // 저장 경로에 try 없이 await thSave 를 부르는 곳이 없어야 한다.
  const i = store.indexOf("const save = useCallback(");
  const block = store.slice(i, store.indexOf("const updateTx = useCallback(", i));
  assert.ok(block.includes("try {") && block.includes("await thSave(list)"), "save 가 thSave 를 try 안에서 부른다");
});

test("thSave 의 알림함·푸시는 저장 응답을 붙잡지 않는다(시간 제한 + 실패 무시)", () => {
  const a = src("../src/tablehub/server/actions.ts");
  const i = a.indexOf("export async function thSave(");
  const block = a.slice(i, a.indexOf("export async function thRemove(", i));
  assert.ok(block.includes("await settleWithin(noticeForSave(records, w.name), 4000)"), "알림 작업은 제한 시간 안에서만 기다린다");
  assert.ok(!block.includes("await noticeForSave(records, w.name);"), "알림 작업을 무제한으로 기다리지 않는다");
  assert.ok(a.includes("function settleWithin(p: Promise<unknown>, ms: number): Promise<void>"), "settleWithin 헬퍼");
  assert.ok(a.includes("p.catch(() => undefined).then(() => { clearTimeout(t); resolve(); });"), "알림 실패는 삼킨다");
});

test("web-push 는 소켓 타임아웃을 걸고 보낸다", () => {
  const push = src("../src/tablehub/server/push.ts");
  assert.ok(push.includes("const PUSH_TIMEOUT_MS = 3000"), "타임아웃 상수");
  const j = push.indexOf("webpush.sendNotification(");
  assert.ok(j > 0);
  assert.ok(push.slice(j, j + 260).includes("{ timeout: PUSH_TIMEOUT_MS }"), "sendNotification 세 번째 인자에 timeout");
});
