// 법무 문서 공통 표시(서버 컴포넌트). 이용약관 · 개인정보처리방침 · 해지·환불 규정이 같은 틀을 쓴다.
import React from "react";
import Link from "next/link";
import { BUSINESS_INFO, CONFIRM_PLACEHOLDER, LEGAL_DOCUMENTS, type LegalSection } from "../lib/legal";

export interface LegalDocumentProps {
  title: string;
  documentLabel: string;
  effectiveDate: string;
  sections: LegalSection[];
  current: string;
}

export function LegalDocument({ title, documentLabel, effectiveDate, sections, current }: LegalDocumentProps) {
  return (
    <article className="legal-doc">
      <div className="legal-doc-head">
        <div className="legal-eyebrow">TABLEHUB · {documentLabel}</div>
        <h1>{title}</h1>
        <div className="legal-meta">
          <span className="legal-badge">초안 · 법률 검토 전</span>
          <span>시행일: {effectiveDate}</span>
        </div>
      </div>

      {sections.map((s) => (
        <section key={s.heading} className="legal-sec">
          <h2>{s.heading}</h2>
          {s.paragraphs?.map((p, i) => <p key={i}>{p}</p>)}
          {s.bullets && (
            <ul>
              {s.bullets.map((b, i) => <li key={i}>{b}</li>)}
            </ul>
          )}
        </section>
      ))}

      <section className="legal-sec">
        <h2>사업자 정보</h2>
        <dl className="legal-biz">
          {BUSINESS_INFO.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd className={f.value.startsWith("[") ? "legal-todo" : undefined}>{f.value}</dd>
            </div>
          ))}
        </dl>
        <p className="legal-note">
          이 문서는 스토어 심사·결제 연동을 위해 준비한 초안입니다. <b>{CONFIRM_PLACEHOLDER}</b> 표시가 있는 항목은 임의로 채우지 않았으며,
          사업자 정보·시행일·법률 검토를 확인한 뒤 게시해야 합니다.
        </p>
      </section>

      <nav className="legal-doc-nav" aria-label="약관 문서">
        {LEGAL_DOCUMENTS.map((d) => (
          <Link key={d.href} href={d.href} className={d.href === current ? "on" : ""} aria-current={d.href === current ? "page" : undefined}>
            {d.label}
          </Link>
        ))}
        <Link href="/tablehub/billing">구독·결제로 돌아가기</Link>
      </nav>
    </article>
  );
}
