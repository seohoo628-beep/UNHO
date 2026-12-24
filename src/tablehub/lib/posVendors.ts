// 포스 업체 목록(순수, 화면·서버 공용). crypto 를 쓰는 pos.ts 를 화면 번들에 끌어오지 않도록 분리했다.
export const POS_VENDORS = ["okpos", "posbank", "tossplace", "torder", "payhere", "etc"] as const;
export type PosVendor = (typeof POS_VENDORS)[number];
export const POS_VENDOR_LABEL: Record<PosVendor, string> = { okpos: "오케이포스", posbank: "포스뱅크", tossplace: "토스플레이스", torder: "티오더", payhere: "페이히어", etc: "기타·중계 프로그램" };
export function posVendorOf(v: unknown): PosVendor {
  const s = String(v ?? "").trim().toLowerCase().replace(/[\s_-]/g, "");
  const hit = POS_VENDORS.find((x) => x === s) ?? (({ 오케이포스: "okpos", 포스뱅크: "posbank", 토스플레이스: "tossplace", 토스: "tossplace", 티오더: "torder", 페이히어: "payhere" }) as Record<string, PosVendor>)[s];
  return hit ?? "etc";
}

