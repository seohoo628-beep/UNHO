import crypto from "crypto";
import { redirect } from "next/navigation";
import { requireAppUser } from "@/lib/auth";
import { getSetting, setSetting } from "@/lib/settings";
import { MINIAPP_CHANNEL_SALES_KEY_SETTING } from "@/lib/miniappChannelSales";
import RevealKey from "./RevealKey";

export const dynamic = "force-dynamic";

// 미니앱(운호 마케팅보드)이 채널 매출 요약(/api/miniapp/channel-sales)을 읽어 갈 때 쓰는 연동 키.
// 대표만 열 수 있고, 처음 열 때 키가 없으면 새로 만든다.
export default async function MiniappChannelSalesKeyPage() {
  const user = await requireAppUser();
  if (user.role !== "owner") redirect("/channel-sales");

  let key = ((await getSetting(MINIAPP_CHANNEL_SALES_KEY_SETTING)) ?? "").trim();
  const created = !key;
  if (!key) {
    key = crypto.randomBytes(24).toString("hex");
    await setSetting(MINIAPP_CHANNEL_SALES_KEY_SETTING, key);
  }

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>미니앱 연동 키</h1>
          <p>운호 마케팅보드 미니앱이 채널 매출 요약을 읽어 갈 때 쓰는 키입니다. 이 화면은 대표만 볼 수 있습니다.</p>
        </div>
      </div>
      <div className="card" style={{ maxWidth: 640 }}>
        <div className="muted" style={{ fontSize: 12, fontWeight: 600 }}>
          요약 주소
        </div>
        <div className="mono" style={{ fontSize: 13, margin: "4px 0 14px", wordBreak: "break-all" }}>
          https://unho.vercel.app/api/miniapp/channel-sales?days=45
        </div>
        <div className="muted" style={{ fontSize: 12, fontWeight: 600 }}>
          요청 헤더 · x-api-key
        </div>
        <div style={{ marginTop: 6 }}>
          <RevealKey value={key} />
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: 14, marginBottom: 0 }}>
          {created ? "새 키를 만들었습니다. " : ""}이 키는 미니앱 서버(운호 마케팅보드 백엔드)에만 저장하세요. 채팅·문서·화면 공유에 남기지 마세요.
        </p>
      </div>
    </div>
  );
}
