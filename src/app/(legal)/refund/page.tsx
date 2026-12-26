import type { Metadata } from "next";
import { LegalDocument } from "@/tablehub/components/LegalDocument";
import { REFUND_EFFECTIVE_DATE, REFUND_SECTIONS, REFUND_TITLE } from "@/tablehub/lib/legal";

export const metadata: Metadata = {
  title: "구독 해지·환불 규정",
  description: "테이블허브 구독 해지·환불 규정(스토어 심사·결제 연동용 초안)",
};

export default function RefundPage() {
  return <LegalDocument title={REFUND_TITLE} documentLabel="해지·환불 규정" effectiveDate={REFUND_EFFECTIVE_DATE} sections={REFUND_SECTIONS} current="/refund" />;
}
