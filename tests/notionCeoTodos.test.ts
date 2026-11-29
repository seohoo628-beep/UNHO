import { test } from "node:test";
import assert from "node:assert/strict";
import { mapNotionPage, mapPri, nonNotionIds } from "../src/lib/notionCeoTodos";

const page = (over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => ({
  id: "422d2aa8-e297-8120-a307-cc193fb8ff7f",
  url: "https://app.notion.com/p/422d2aa8e2978120a307cc193fb8ff7f",
  properties: {
    "할 일": { title: [{ plain_text: "서울시의장상 " }, { plain_text: "메일 회신" }] },
    "분류": { select: { name: "인맥·연락" } },
    "우선순위": { select: { name: "당장실행" } },
    "상태": { status: { name: "대기" } },
    "완료": { checkbox: false },
    "마감일": { date: { start: "2026-11-24" } },
    "반복": { select: { name: "없음" } },
    ...props,
  },
  ...over,
});

test("노션 투두: 기본 변환", () => {
  assert.deepEqual(mapNotionPage(page()), {
    id: "notion_422d2aa8e2978120a307cc193fb8ff7f",
    text: "서울시의장상 메일 회신",
    cat: "인맥·연락",
    pri: "당장실행",
    done: false,
    due_date: "2026-11-24",
    link: "https://app.notion.com/p/422d2aa8e2978120a307cc193fb8ff7f",
    src: "notion",
  });
});

test("노션 투두: 완료는 체크 또는 상태 중 하나만 있어도 완료", () => {
  assert.equal(mapNotionPage(page({}, { "완료": { checkbox: true } }))?.done, true);
  assert.equal(mapNotionPage(page({}, { "상태": { status: { name: "완료" } } }))?.done, true);
});

test("노션 투두: 원칙·반복·빈 제목은 가져오지 않는다", () => {
  assert.equal(mapNotionPage(page({}, { "우선순위": { select: { name: "원칙" } } })), null);
  assert.equal(mapNotionPage(page({}, { "반복": { select: { name: "매일" } } })), null);
  assert.equal(mapNotionPage(page({}, { "할 일": { title: [] } })), null);
});

test("노션 투두: 빈 값과 시각 포함 마감일 처리", () => {
  const r = mapNotionPage(page({}, { "분류": { select: null }, "우선순위": { select: null }, "반복": { select: null }, "마감일": { date: { start: "2026-12-03T10:00:00.000+09:00" } } }));
  assert.equal(r?.cat, null);
  assert.equal(r?.pri, "일반");
  assert.equal(r?.due_date, "2026-12-03");
  assert.equal(mapNotionPage(page({}, { "마감일": { date: null } }))?.due_date, null);
});

test("노션 투두: 우선순위 대응", () => {
  assert.equal(mapPri("당장실행"), "당장실행");
  assert.equal(mapPri("예정"), "높음");
  assert.equal(mapPri("리마인드"), "중간");
  assert.equal(mapPri(null), "일반");
});

test("노션 투두: 노션에서 오지 않은 행만 정리 대상", () => {
  assert.deepEqual(nonNotionIds([{ id: "c1" }, { id: "notion_422d2aa8e2978120a307cc193fb8ff7f" }, { id: "t_170000" }]), ["c1", "t_170000"]);
  assert.deepEqual(nonNotionIds([{ id: "notion_a" }]), []);
});
