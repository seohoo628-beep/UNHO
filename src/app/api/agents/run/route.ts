import { NextResponse } from "next/server";
import { getAppUserOrNull } from "@/lib/auth";
import {
  runAgentForBrand,
  runAgentForAllEnabled,
  type AgentType,
} from "@/lib/agents/run";
import { AUTO_CONTENT_PUBLISH_DISABLED, AUTO_CONTENT_DISABLED_MESSAGE } from "@/lib/featureFlags";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60; // AI 생성이 오래 걸릴 수 있어 함수 제한을 늘린다.

const AGENTS: AgentType[] = ["marketer", "md", "designer"];

// 수동 실행. 대표·직원만. AI 세션은 존재하지 않는다.
export async function POST(req: Request) {
  const user = await getAppUserOrNull();
  if (!user || (user.role !== "owner" && user.role !== "staff")) {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 403 });
  }

  let payload: {
    agentType?: AgentType;
    brandId?: string;
    all?: boolean;
    promo?: string;
    deliverable?: "detail" | "banner" | "deck";
  } = {};
  try {
    payload = await req.json();
  } catch {
    /* 빈 바디 허용 */
  }

  const agent = payload.agentType ?? "marketer";
  if (!AGENTS.includes(agent)) {
    return NextResponse.json({ error: "알 수 없는 에이전트" }, { status: 400 });
  }
  // 2026-12-28 대표 지시: 마케터(자동기획 콘텐츠) 자동발행 비활성화. MD·디자이너는 유지.
  if (agent === "marketer" && AUTO_CONTENT_PUBLISH_DISABLED) {
    return NextResponse.json({ error: AUTO_CONTENT_DISABLED_MESSAGE }, { status: 410 });
  }

  try {
    if (payload.all) {
      const results = await runAgentForAllEnabled(agent);
      return NextResponse.json({ results });
    }
    if (!payload.brandId) {
      return NextResponse.json({ error: "brandId 가 필요합니다." }, { status: 400 });
    }
    const result = await runAgentForBrand(agent, payload.brandId, {
      promo: payload.promo ?? null,
      deliverable: payload.deliverable,
    });
    return NextResponse.json({ result });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "실행 실패" },
      { status: 500 }
    );
  }
}
