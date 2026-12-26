"use client";

// 홈(/tablehub)에 들어왔을 때 「빨간펜 진단서」를 조건부로 한 번만 자동으로 띄우는 껍데기(2026-12-26).
// · 첫 진입 · 새 달 · 새 이상 징후(빨간펜 항목이 새로 생김) 중 하나일 때만 연다. 매번 뜨는 광고성 팝업이 아니다.
// · 판단은 lib/redpenPopup.ts 순수 함수, 저장은 localStorage(매장별 키)만 쓴다. DB·서버 상태 없음.
// · 저장소를 읽는 일은 전부 useEffect 안에서만 한다 → 서버 렌더·하이드레이션에서 차이가 나지 않는다.
import { useEffect, useRef, useState } from "react";
import { useTh } from "@th/lib/store";
import { useDefaultStore } from "@th/components/ui";
import { storeName } from "@th/lib/stores";
import { prevMonthOf } from "@th/lib/redpen";
import {
  browserRedpenStorage, buildRedpenForStore, countNewRedpenAlerts, markRedpenPopupSeen, muteRedpenPopupForMonth,
  readRedpenPopupRecord, redpenPopupReasonText, redpenPopupSignature, shouldShowRedpenPopup, writeRedpenPopupRecord,
  type RedpenPopupReason,
} from "@th/lib/redpenPopup";
import { RedpenDiagnosticModal, type RedpenCloseReason } from "@th/components/RedpenDiagnostic";
import type { Attendance, FixedCost, PosMonth, Shift, Staff, StoreId, Tx } from "@th/lib/types";

interface PendingPopup {
  storeId: StoreId;
  month: string; // 진단 대상 월(지난달) YYYY-MM
  signature: string;
  reason: RedpenPopupReason;
  newAlerts: number;
}

/** 조건부 1회 자동 팝업. 열리지 않을 때는 아무것도 그리지 않는다. */
export function RedpenAutoPopup() {
  const th = useTh();
  const def = useDefaultStore();
  const [pending, setPending] = useState<PendingPopup | null>(null);
  // 이번 화면 세션에서 이미 닫은 store|month — 저장소가 막혀 기록을 못 남겨도 반복 팝업을 막는다.
  const closedRef = useRef("");

  const ready = th.ready && !!th.today && th.stores.length > 0;
  const storeId: StoreId | null = ready ? (th.stores.includes(def) ? def : th.stores[0]) : null;
  const month = th.today ? prevMonthOf(th.today) : "";

  const txs = th.all<Tx>("tx");
  const fixed = th.all<FixedCost>("fixed");
  const staff = th.all<Staff>("staff");
  const attendance = th.all<Attendance>("attendance");
  const shifts = th.all<Shift>("shift");
  const posMonths = th.all<PosMonth>("posmonth");

  useEffect(() => {
    if (!ready || !storeId || !month || pending) return;
    if (closedRef.current === `${storeId}|${month}`) return;
    const d = buildRedpenForStore({ storeId, storeName: storeName(storeId), month, txs, fixed, staff, attendance, shifts, posMonths });
    // 진단할 기록이 없는 달이면 띄우지 않는다(기록이 생기면 그때 첫 진단으로 본다).
    if (!d.hasData) return;
    const signature = redpenPopupSignature(d);
    const record = readRedpenPopupRecord(browserRedpenStorage(), storeId);
    const decision = shouldShowRedpenPopup({ record, month, signature });
    if (!decision.show || !decision.reason) return;
    const newAlerts = decision.reason === "new-alert" ? countNewRedpenAlerts(record?.lastSignature, signature) : 0;
    setPending({ storeId, month, signature, reason: decision.reason, newAlerts });
  }, [ready, storeId, month, pending, txs, fixed, staff, attendance, shifts, posMonths]);

  function handleClose(reason: RedpenCloseReason = "close") {
    if (!pending) return;
    const storage = browserRedpenStorage();
    const prev = readRedpenPopupRecord(storage, pending.storeId);
    const args = { month: pending.month, signature: pending.signature };
    const next = reason === "mute" ? muteRedpenPopupForMonth(prev, args) : markRedpenPopupSeen(prev, args);
    writeRedpenPopupRecord(storage, pending.storeId, next);
    closedRef.current = `${pending.storeId}|${pending.month}`;
    setPending(null);
  }

  if (!pending) return null;
  return (
    <RedpenDiagnosticModal
      key={`${pending.storeId}|${pending.month}`}
      initStore={pending.storeId}
      initMonth={pending.month}
      auto
      autoNote={redpenPopupReasonText(pending.reason, pending.newAlerts)}
      onClose={handleClose}
    />
  );
}
