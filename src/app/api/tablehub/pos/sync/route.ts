// 별칭 경로 — 정식 주소는 POST /tablehub/api/pos/sync (같은 처리기).
// 대표님 지시서에 적힌 /api/tablehub/pos/sync 로 보내도 같은 창구로 들어오게 한다.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export { POST, GET } from "@/app/tablehub/api/pos/sync/route";
