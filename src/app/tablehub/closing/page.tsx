"use client";

import Link from "next/link";
import { useState } from "react";
import { useTh } from "@th/lib/store";
import { PageHead, StoreSelect, useDefaultStore } from "@th/components/ui";
import { storeName } from "@th/lib/stores";
import { addDays } from "@th/lib/finance";
import { completion } from "@th/lib/checklist";
import { cashCountId, cashOff, closeAmountsOf, closeTotals } from "@th/lib/close";
import { ClosingReceiptModal } from "@th/components/ClosingReceiptCard";
import type { Attendance, CashCount, CheckItem, StoreId, Tx } from "@th/lib/types";

const won = (n: number) => n.toLocaleString("ko-KR");

export default function Closing() {
  const th = useTh();
  const [storeId, setStoreId] = useState<StoreId>(useDefaultStore());
  const [date, setDate] = useState(th.today);
  const [receipt, setReceipt] = useState(false);
  const txs = th.all<Tx>("tx");
  const daySales = txs.filter((t) => t.storeId === storeId && t.date === date && t.type === "매출");
  const total = daySales.reduce((a, t) => a + t.amount, 0);
  const close = closeTotals(closeAmountsOf(txs, storeId, date));
  const cash = th.all<CashCount>("cashcount").find((c) => c.id === cashCountId(storeId, date));
  const checks = th.all<CheckItem>("checkItem").filter((c) => c.storeId === storeId && c.date === date);
  const comp = completion(checks);
  const stillIn = th.all<Attendance>("attendance").filter((a) => a.storeId === storeId && a.date === date && a.inAt && !a.outAt);
  const ledger = `/tablehub/ledger?close=${date}&store=${storeId}`;

  // 매출 입력·현금 시재(장부)는 대표 권한만 — 대표가 아니면 체크리스트·퇴근 기록만 마감한다.
  const canLedger = th.can.ledger;
  const steps = [
    ...(canLedger ? [
      { key: "sales", title: "매출 입력", done: total > 0, state: total > 0 ? `${won(total)}원${close.total ? ` · 홀 ${won(close.hall)} / 배달 ${won(close.delivery)}` : ` · ${daySales.length}건`}` : "아직 입력하지 않았습니다", href: ledger, cta: total > 0 ? "수정" : "매출 입력" },
      { key: "cash", title: "현금 시재", done: !!cash, warn: !!cash && cashOff(cash), state: cash ? (cash.diff === 0 ? `센 금액 ${won(cash.counted)}원 · 차액 없음` : `센 금액 ${won(cash.counted)}원 · 차액 ${cash.diff > 0 ? "+" : ""}${won(cash.diff)}원${cash.memo ? ` · ${cash.memo}` : ""}`) : "금고 현금을 세어 적습니다", href: ledger, cta: cash ? "수정" : "시재 입력" },
    ] : []),
    { key: "check", title: "체크리스트", done: comp.total > 0 && comp.done === comp.total, state: comp.total ? `${comp.done} / ${comp.total} 완료${comp.done < comp.total ? ` · 남은 항목: ${checks.filter((c) => !c.done).slice(0, 3).map((c) => c.title).join(", ")}` : ""}` : "오늘 항목이 없습니다", href: "/tablehub/checklist", cta: "체크리스트", skip: comp.total === 0 },
    { key: "out", title: "퇴근 기록", done: stillIn.length === 0, state: stillIn.length ? `퇴근을 찍지 않은 직원 ${stillIn.length}명: ${stillIn.map((a) => a.staffName).join(", ")}` : "퇴근 미기록 없음", href: "/tablehub/attendance", cta: "근태" },
  ];
  const need = steps.filter((s) => !s.skip);
  const doneN = need.filter((s) => s.done).length;
  const all = doneN === need.length;

  return (
    <>
      <PageHead eyebrow="DAILY CLOSING" title="오늘 마감" lead="마감 때 끝낼 일을 순서대로 확인합니다. 위에서부터 하나씩 끝내면 됩니다.">
        <StoreSelect value={storeId} onChange={setStoreId} />
        <input className="th-input" type="date" value={date} max={th.today} onChange={(e) => e.target.value && setDate(e.target.value)} style={{ width: 150 }} aria-label="마감 날짜" />
      </PageHead>

      <div className={`th-card th-closehead ${all ? "done" : ""}`}>
        <div><div className="th-eyebrow">{storeName(storeId)} · {date}{date === th.today ? " (오늘)" : ""}</div><h2>{all ? "마감을 모두 끝냈습니다" : `${need.length}단계 중 ${doneN}단계 완료`}</h2></div>
        <div className="th-bar" style={{ flex: 1, minWidth: 120, maxWidth: 260 }}><i style={{ width: `${(doneN / need.length) * 100}%` }} /></div>
      </div>

      <div className="th-csteps">
        {steps.map((s, i) => (
          <div key={s.key} className={`th-card th-step ${s.done ? "done" : ""} ${s.warn ? "warn" : ""} ${s.skip ? "skip" : ""}`}>
            <span className="no" aria-hidden="true">{s.done && !s.skip ? "✓" : i + 1}</span>
            <div className="body"><b>{s.title}</b><span className="th-small">{s.state}</span></div>
            <Link className={`th-btn sm ${s.done || s.skip ? "" : "pri"}`} href={s.href}>{s.cta}</Link>
          </div>
        ))}
      </div>
      {date === th.today && <p className="th-small th-muted" style={{ marginTop: 12 }}>어제 마감을 못 했으면 날짜를 <button className="th-btn sm ghost" style={{ padding: "0 4px" }} onClick={() => setDate(addDays(th.today, -1))}>어제</button>로 바꿔 확인하세요.</p>}

      {canLedger && (
      <div className="th-card th-rcp-promo">
        <div className="grow">
          <b>오늘 내 주머니에 진짜 남은 돈</b>
          <span className="th-muted th-small">오늘 마감을 영수증 카드 한 장으로. 매출에서 빠져나간 돈과 진짜 남은 돈을 카톡방에 캡처해 올리기 좋게 보여 줍니다.</span>
        </div>
        <button type="button" className="th-btn pri" onClick={() => setReceipt(true)}>마감 영수증 카드</button>
      </div>
      )}
      {canLedger && receipt && <ClosingReceiptModal initStore={storeId} initDate={date} onClose={() => setReceipt(false)} />}
    </>
  );
}
