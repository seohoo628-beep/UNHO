import { redirect } from "next/navigation";
import { getAppUserOrNull } from "@/lib/auth";

// 첫 진입 랜딩: 내부 사용자(대표·직원)는 모두 새 홈(/hub)으로 보낸다.
// 외주업체·게스트는 각자의 포털로. 대표도 예전처럼 CEO 투두로 바로 보내지 않는다.
export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getAppUserOrNull();
  if (!user) redirect("/login");
  if (user.role === "vendor") redirect("/portal");
  if (user.role === "guest") redirect("/partner");
  redirect("/hub");
}
