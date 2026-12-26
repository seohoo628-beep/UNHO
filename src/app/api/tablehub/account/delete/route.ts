import { getBillingIdentity } from "@/tablehub/server/billingAuth";
import { requestAccountDeletion } from "@/tablehub/server/billingService";
import { fromRes, handleBillingError, jsonError, jsonOk, readJson, strField } from "@/tablehub/server/billingHttp";
import { latestDeletionRequest } from "@/tablehub/server/billingStore";

// 계정 탈퇴 요청(Apple/Google 심사 필수 흐름).
//   POST /api/tablehub/account/delete  { confirm: "DELETE", reason? }
//   GET  /api/tablehub/account/delete  → 내 최근 탈퇴 요청 상태
// 안전장치: 운영 데이터(th_records)를 즉시 지우지 않는다. 요청을 소프트 접수(tablehub_account_deletions)하고,
// 살아 있는 구독이 있으면 추가 결제가 나가지 않도록 해지한다. 실제 삭제·정리는 담당자 확인 절차로 진행한다.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const identity = await getBillingIdentity();
    if (!identity) return jsonError(401, "NOT_LOGGED_IN", "로그인 후 이용할 수 있습니다.");
    const body = await readJson(req);
    if (!body) return jsonError(400, "BAD_REQUEST", "요청 본문이 JSON 형식이 아닙니다.");
    return fromRes(await requestAccountDeletion(identity, { confirm: strField(body, "confirm"), reason: strField(body, "reason") }));
  } catch (e) {
    return handleBillingError(e);
  }
}

export async function GET() {
  try {
    const identity = await getBillingIdentity();
    if (!identity) return jsonError(401, "NOT_LOGGED_IN", "로그인 후 확인할 수 있습니다.");
    const row = await latestDeletionRequest({ userId: identity.userId, memberId: identity.memberId, email: identity.email });
    return jsonOk({ deletion: row ? { id: row.id, status: row.status, requestedAt: row.requested_at, processedAt: row.processed_at } : null });
  } catch (e) {
    return handleBillingError(e);
  }
}
