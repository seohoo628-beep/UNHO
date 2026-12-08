// 붙여넣은 문구(예약 알림·카드 승인 문자)를 규칙으로 읽는다. AI 키가 없어도 동작하는 기본 경로.
import { parseAmount, parseDateTime, parseTime } from "./importer";

export interface ParsedResv { name: string; phone: string; date: string; time: string; party: number; channel: string; request: string; resvNo: string }
export interface ParsedTx { date: string; time: string; amount: number; type: "매출" | "지출"; vendor: string; pay: string; memo: string }

/** 여러 건이 붙어 있으면 빈 줄 또는 반복되는 머리 문구로 나눈다. */
export function splitBlocks(text: string): string[] {
  const t = text.replace(/\r/g, "").trim();
  if (!t) return [];
  let blocks = t.split(/\n\s*\n+/).map((b) => b.trim()).filter(Boolean);
  if (blocks.length === 1) {
    const parts = t.split(/\n(?=\[[^\]]+\])/).map((b) => b.trim()).filter(Boolean);
    if (parts.length > 1) blocks = parts;
  }
  return blocks;
}

const pick = (text: string, labels: string[]) => {
  for (const l of labels) {
    const m = text.match(new RegExp(`${l}\\s*[:：]?\\s*([^\\n]+)`));
    if (m) return m[1].trim();
  }
  return "";
};

function channelOf(text: string): string {
  if (/캐치테이블/i.test(text)) return "캐치테이블";
  if (/네이버/.test(text)) return "네이버";
  if (/테이블링/.test(text)) return "테이블링";
  if (/카카오/.test(text)) return "카카오";
  return "기타";
}

export function parseReservationText(text: string, baseYear = new Date().getFullYear()): ParsedResv[] {
  return splitBlocks(text).map((b) => {
    const name = (pick(b, ["예약자명", "예약자", "고객명", "성함", "이름"]).match(/^[^\s(/,]+/)?.[0] ?? "").replace(/님$/, "");
    const phone = (b.match(/01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/)?.[0] ?? "").replace(/\D/g, "");
    const dateRaw = pick(b, ["예약일시", "방문일시", "이용일시", "예약일", "방문일", "일시", "날짜"]) || (b.match(/\d{4}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}[^\n]*/)?.[0] ?? b.match(/\d{1,2}\s*월\s*\d{1,2}\s*일[^\n]*/)?.[0] ?? "");
    const dt = parseDateTime(dateRaw, baseYear);
    const time = dt?.time || parseTime(pick(b, ["예약시간", "방문시간", "시간"]));
    const partyRaw = pick(b, ["예약인원", "방문인원", "인원수", "인원"]) || (b.match(/(\d+)\s*명/)?.[0] ?? "");
    return {
      name, phone, date: dt?.date ?? "", time,
      party: parseAmount(partyRaw.match(/\d+/)?.[0] ?? "") || 0,
      channel: channelOf(b),
      request: pick(b, ["요청사항", "요청", "메모"]),
      resvNo: pick(b, ["예약번호"]).match(/[\w-]+/)?.[0] ?? "",
    };
  }).filter((r) => r.name || r.date);
}

/** 카드 승인·계좌 입출금 문자. 예: "[Web발신] 신한카드 승인 홍*동 15,000원 일시불 12/08 12:31 ○○마트" */
export function parseTxText(text: string, baseYear = new Date().getFullYear()): ParsedTx[] {
  const lines = splitBlocks(text.replace(/\n(?=\[)/g, "\n\n"));
  return lines.map((b) => {
    const amt = b.match(/([\d,]+)\s*원/);
    const amount = amt ? parseAmount(amt[1]) : 0;
    const dm = b.match(/(\d{4}[-./]\d{1,2}[-./]\d{1,2}|\d{1,2}[/.]\d{1,2})\s*(\d{1,2}:\d{2})?/);
    const dt = dm ? parseDateTime(dm[1].replace("/", "-"), baseYear) : null;
    const isIn = /입금/.test(b) && !/출금/.test(b);
    const cancel = /취소/.test(b);
    const pay = /카드/.test(b) ? "카드" : /입금|출금|이체/.test(b) ? "계좌" : "기타";
    const tail = b.replace(/\[[^\]]*\]/g, " ").split(/\s+/).filter((w) => w && !/[\d,]+원|\d{1,2}[/.:]\d{1,2}|승인|일시불|카드|누적|잔액|출금|입금|취소|\*/.test(w));
    return { date: dt?.date ?? "", time: dm?.[2] ?? "", amount: cancel ? -amount : amount, type: (isIn ? "매출" : "지출") as "매출" | "지출", vendor: tail.slice(-1)[0] ?? "", pay, memo: b.replace(/\s+/g, " ").slice(0, 80) };
  }).filter((t) => t.amount !== 0);
}

/** 연락처 마스킹: 010-****-1234 */
export function maskPhone(p?: string): string {
  const d = String(p ?? "").replace(/\D/g, "");
  if (d.length < 8) return d ? "****" : "";
  return `${d.slice(0, 3)}-****-${d.slice(-4)}`;
}
export function maskName(n?: string): string {
  const s = String(n ?? "").trim();
  return s.length <= 1 ? s : s[0] + "○".repeat(Math.min(2, s.length - 1));
}
