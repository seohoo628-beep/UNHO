import { redirect } from "next/navigation";
import { requireAppUser } from "@/lib/auth";
import { isCeoUser } from "@/lib/ceo";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { seoulToday } from "@/lib/time";
import { buildSituation } from "@/lib/situation";
import SituationBoard from "@/components/SituationBoard";
import "../hub/hub.css";
import "../light.css";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function SituationPage() {
  const user = await requireAppUser();
  if (!isCeoUser(user) && user.role !== "owner") redirect("/hub");
  const s = await buildSituation(createSupabaseServerClient(), seoulToday());
  return (
    <div className="lt">
      <header className="lt-top">
        <div>
          <div className="lt-eyebrow">대표 상황판 · 실시간</div>
          <h1>대표 상황판</h1>
          <p>돈·재고·업무·AI 직원·고객 현황을 한 화면에 모았습니다. 숫자는 실제 연동 데이터만 쓰고, 기준일이 오래된 값은 미갱신으로 표시합니다. 숫자를 누르면 해당 메뉴로 이동합니다.</p>
        </div>
      </header>
      <SituationBoard s={s} />
    </div>
  );
}
