"use client";

import React from "react";
import Link from "next/link";
import { unhoHubLink } from "../lib/nav";

/**
 * 머리글의 「운호컴퍼니」 칩 — 운영 플랫폼 홈(/hub)으로 돌아가는 바로가기.
 * 대표(마스터) 계정에만 그린다. 다른 역할이면 null을 돌려서 DOM에 /hub 링크가 아예 남지 않는다.
 */
export function UnhoHubChip({ role }: { role: string }) {
  const hub = unhoHubLink(role);
  if (!hub) return null;
  return (
    <Link href={hub.href} className="th-hubchip" title="운호컴퍼니 운영 플랫폼으로 돌아가기" aria-label="운호컴퍼니 운영 플랫폼으로 돌아가기">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5" /><path d="m11 6-6 6 6 6" /></svg>
      <span>{hub.label}</span>
    </Link>
  );
}
