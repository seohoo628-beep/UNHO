"use client";

// 홈 대시보드 상단 compact 배지 — D-30 이하(임박·긴급·만료) 서류가 있을 때만 보인다.
// 보건증·영업신고증·위생교육 수료증 만료로 인한 과태료 리스크를 미리 알린다. 매니저 이상만.
import Link from "next/link";
import { useTh } from "@th/lib/store";
import { storeName } from "@th/lib/stores";
import { buildComplianceItems, complianceAlertItems, complianceAlertLine } from "@th/lib/compliance";
import type { ComplianceRecord, Staff } from "@th/lib/types";

export function ComplianceAlertBanner() {
  const th = useTh();
  if (!th.can.staff) return null;
  const records = th.all<ComplianceRecord>("compliance").filter((r) => th.storeIds.includes(r.storeId));
  const staff = th.all<Staff>("staff").filter((s) => th.storeIds.includes(s.storeId));
  const items = buildComplianceItems({ stores: th.storeIds, storeNames: storeName, staff, records, today: th.today });
  const alerts = complianceAlertItems(items);
  if (!alerts.length) return null;
  const expired = alerts.filter((a) => a.state.status === "expired").length;
  const urgent = alerts.filter((a) => a.state.status === "d7").length;
  return (
    <Link href="/tablehub/compliance" className={`th-cmp-alert${expired ? " bad" : urgent ? " urgent" : ""}`} data-nocapture="">
      <span className="th-cmp-alert-dot" aria-hidden="true" />
      <span className="th-cmp-alert-body">
        <b>서류 만료 확인 {alerts.length}건{expired ? ` · 만료 ${expired}` : ""}{urgent ? ` · D-7 ${urgent}` : ""}</b>
        <span className="sub">{complianceAlertLine(alerts)}</span>
      </span>
      <span className="th-cmp-alert-go">관리 →</span>
    </Link>
  );
}
