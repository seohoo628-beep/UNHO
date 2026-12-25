import type { Metadata } from "next";
import { resolveStoreParam } from "@th/lib/stores";
import { joinMetadata } from "@th/lib/invite";
import JoinClient from "./JoinClient";

// 매장별 초대 링크(/tablehub/join?store=daewoon 등)의 메타태그를 요청마다 만든다.
// store가 없으면 중립 문구만, 있으면 그 매장 이름 하나만 미리보기·가입 화면에 나온다.
export const dynamic = "force-dynamic";

type Props = { searchParams?: { [key: string]: string | string[] | undefined } };
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function generateMetadata({ searchParams }: Props): Metadata {
  return joinMetadata(first(searchParams?.store));
}

export default function JoinPage({ searchParams }: Props) {
  return <JoinClient storeId={resolveStoreParam(first(searchParams?.store))} />;
}
