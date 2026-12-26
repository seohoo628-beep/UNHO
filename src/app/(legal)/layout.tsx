import type { Metadata } from "next";
import Link from "next/link";
import "./legal.css";
import { BUSINESS_INFO, LEGAL_DOCUMENTS } from "@/tablehub/lib/legal";

export const metadata: Metadata = {
  title: { default: "테이블허브 약관·정책", template: "%s · 테이블허브" },
  description: "테이블허브 이용약관, 개인정보처리방침, 구독 해지·환불 규정",
};

// 스토어 심사·결제 연동에 필요한 공개 법무 페이지 묶음(/terms · /privacy · /refund).
// 로그인 없이 누구나 열 수 있도록 미들웨어에서 공개 경로로 둔다.
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  const year = new Date().getFullYear();
  return (
    <div className="legal-shell">
      <header className="legal-top">
        <Link href="/tablehub/billing" className="legal-brand" aria-label="테이블허브 구독·결제로 돌아가기">
          <b>TABLEHUB</b>
          <span>F&amp;B OPERATIONS</span>
        </Link>
        <nav className="legal-topnav" aria-label="법무 문서">
          {LEGAL_DOCUMENTS.map((d) => <Link key={d.href} href={d.href}>{d.label}</Link>)}
        </nav>
      </header>
      <main className="legal-main">{children}</main>
      <footer className="legal-footer">
        <div className="legal-footer-grid">
          {BUSINESS_INFO.map((f) => (
            <span key={f.label}><em>{f.label}</em> {f.value.startsWith("[") ? <b className="legal-todo">{f.value}</b> : f.value}</span>
          ))}
        </div>
        <div className="legal-copy">© {year} TABLEHUB. 스토어 심사·결제 연동용 초안 문서입니다.</div>
      </footer>
    </div>
  );
}
