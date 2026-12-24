// 입력값 확인(순수 함수, 화면·서버·테스트 공용).

// ── 이메일 도메인 오타 ───────────────────────────────────────
const DOMAIN_FIX: Record<string, string> = {
  "nave.com": "naver.com", "naver.co": "naver.com", "naver.con": "naver.com", "navr.com": "naver.com", "nvaer.com": "naver.com", "naber.com": "naver.com", "naver.cm": "naver.com", "naverr.com": "naver.com",
  "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmail.co": "gmail.com", "gmail.con": "gmail.com", "gamil.com": "gmail.com", "gmali.com": "gmail.com", "gmail.cm": "gmail.com",
  "hanmail.ner": "hanmail.net", "hanmail.com": "hanmail.net", "hanmai.net": "hanmail.net", "hamail.net": "hanmail.net",
  "daum.ner": "daum.net", "duam.net": "daum.net", "daum.com": "daum.net",
  "nate.co": "nate.com", "nate.con": "nate.com", "kakao.co": "kakao.com",
};
/** 흔한 도메인 오타면 고칠 안내 문구를, 아니면 빈 문자열을 돌려준다. */
export function emailTypo(email: string): string {
  const d = String(email || "").trim().toLowerCase().split("@")[1] ?? "";
  const fix = DOMAIN_FIX[d];
  return fix ? `${d} → ${fix} 아닌가요?` : "";
}

// ── 한국 주소: 시·도와 시·군·구 확인 ─────────────────────────
const SIDO: [RegExp, "metro" | "sejong" | "do"][] = [
  [/^(서울(특별)?시?|서울)$/, "metro"], [/^(부산|대구|인천|광주|대전|울산)(광역)?시?$/, "metro"],
  [/^세종(특별자치)?시?$/, "sejong"],
  [/^(경기|강원|충청북|충청남|충북|충남|전라북|전라남|전북|전남|경상북|경상남|경북|경남)(특별자치)?도?$/, "do"], [/^제주(특별자치)?도?$/, "do"],
];
export interface AddressCheck { ok: boolean; problems: string[] }

/** 도로명·지번 주소에 시·도, 시·군·구, 도로명(또는 동·읍·면)과 번지가 있는지 본다.
 *  예) "서울특별시 올림픽로 269" → 구가 빠졌다고 알려 준다. 쉼표로 뒤집힌 지도 검색 결과 순서도 받는다. */
export function checkAddress(addr: string): AddressCheck {
  const raw = String(addr || "").trim();
  if (!raw) return { ok: false, problems: ["주소를 입력해 주세요."] };
  const tokens = raw.replace(/[(),]/g, " ").split(/\s+/).filter(Boolean);
  const problems: string[] = [];
  let kind: "metro" | "sejong" | "do" | null = null;
  for (const t of tokens) { const hit = SIDO.find(([re]) => re.test(t)); if (hit) { kind = hit[1]; break; } }
  const gu = tokens.some((t) => /^[가-힣]{1,6}구$/.test(t));
  const si = tokens.some((t) => /^[가-힣]{1,6}시$/.test(t) && !SIDO.some(([re]) => re.test(t)));
  const gun = tokens.some((t) => /^[가-힣]{1,6}군$/.test(t));
  const road = tokens.some((t) => /^[가-힣A-Za-z0-9·.]+(로|길|대로)(\d+(번)?길)?$/.test(t));
  const dong = tokens.some((t) => /^[가-힣0-9.]+(동|읍|면|리|가)$/.test(t));
  const num = tokens.some((t) => /^(산\s?)?\d{1,5}(-\d{1,5})?(번지)?$/.test(t));
  if (!kind) problems.push("시·도(예: 서울특별시, 경기도)가 없습니다.");
  if (kind === "metro" && !gu && !gun) problems.push("구·군(예: 송파구)이 없습니다.");
  if (kind === "do" && !si && !gun) problems.push("시·군(예: 성남시)이 없습니다.");
  if (!road && !dong) problems.push("도로명(…로·…길) 또는 동·읍·면이 없습니다.");
  else if (!num) problems.push("건물 번호(번지)가 없습니다.");
  return { ok: problems.length === 0, problems };
}

// ── 계정 정리 확인(자동 삭제 없음, 대표 확인용 안내) ───────────────
export interface AccountLike { id: string; name: string; email: string; status: string }
/** 정리가 필요해 보이는 계정과 이유. 판단과 삭제는 대표가 한다. */
export function reviewAccounts(list: AccountLike[]): { id: string; reasons: string[] }[] {
  const byName = new Map<string, AccountLike[]>();
  const key = (n: string) => n.replace(/\s/g, "");
  for (const m of list) { const k = key(m.name); byName.set(k, [...(byName.get(k) ?? []), m]); }
  const out: { id: string; reasons: string[] }[] = [];
  for (const m of list) {
    const reasons: string[] = [];
    const typo = emailTypo(m.email);
    if (typo) reasons.push(`이메일 도메인 오타로 보입니다(${typo}). 본인 확인 후 올바른 이메일로 다시 가입받고 이 계정은 정리하세요.`);
    const same = (byName.get(key(m.name)) ?? []).filter((x) => x.id !== m.id);
    if (same.length) reasons.push(`같은 이름의 계정이 ${same.length}개 더 있습니다(${same.map((x) => x.email).join(", ")}). 한 사람의 중복 가입인지 확인하세요.`);
    if (/[_\-]|사무실|매장|공용|본사|카운터|office|admin/i.test(m.name) || !/[가-힣]{2,}/.test(m.name)) reasons.push("사람 이름이 아닌 공용 계정으로 보입니다. 쓰는 사람과 권한을 확인하세요.");
    if (reasons.length) out.push({ id: m.id, reasons });
  }
  return out;
}
