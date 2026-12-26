import type { Metadata } from "next";
import { LegalDocument } from "@/tablehub/components/LegalDocument";
import { PRIVACY_EFFECTIVE_DATE, PRIVACY_SECTIONS, PRIVACY_TITLE } from "@/tablehub/lib/legal";

export const metadata: Metadata = {
  title: "개인정보처리방침",
  description: "테이블허브 개인정보처리방침(스토어 심사·결제 연동용 초안)",
};

export default function PrivacyPage() {
  return <LegalDocument title={PRIVACY_TITLE} documentLabel="개인정보처리방침" effectiveDate={PRIVACY_EFFECTIVE_DATE} sections={PRIVACY_SECTIONS} current="/privacy" />;
}
