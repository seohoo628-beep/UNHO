import { CHANNELS, syncChannel, kstDate, type Channel, type Db, type Fetcher, type SyncOutcome } from "@/lib/channelSales";
import { smartstore } from "./naverCommerce";
import { coupang } from "./coupang";
import { cafe24 } from "./cafe24";

export const FETCHERS: Record<Channel, Fetcher> = { smartstore, cafe24, coupang };

/** 설정된 채널을 차례로 가져온다. only 를 주면 그 채널만. */
export async function syncAllChannels(db: Db, { days = 3, only }: { days?: number; only?: Channel } = {}): Promise<SyncOutcome[]> {
  const today = kstDate(new Date());
  const out: SyncOutcome[] = [];
  for (const c of CHANNELS) if (!only || only === c) out.push(await syncChannel(db, c, FETCHERS[c], today, days));
  return out;
}
