import type { Metadata } from "next";
import { LegalDocument } from "@/tablehub/components/LegalDocument";
import { TERMS_EFFECTIVE_DATE, TERMS_SECTIONS, TERMS_TITLE } from "@/tablehub/lib/legal";

export const metadata: Metadata = {
  title: "이용약관",
  description: "테이블허브 서비스 이용약관(스토어 심사·결제 연동용 초안)",
};

export default function TermsPage() {
  return <LegalDocument title={TERMS_TITLE} documentLabel="이용약관" effectiveDate={TERMS_EFFECTIVE_DATE} sections={TERMS_SECTIONS} current="/terms" />;
}
