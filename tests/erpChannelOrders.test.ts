import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cafe24DateTime,
  cafe24StatusToErp,
  isMarketPlaceOrder,
  mapCafe24OrderToErp,
  mapCafe24OrdersToErp,
} from "../src/lib/erpChannelOrders";

// 카페24 Admin API v2 orders 응답(embed=items,receivers,buyer) 모양 — 실제 응답은 flat/배열 두 모양이 모두 올 수 있어 둘 다 픽스처로 둔다.
const FLAT = {
  order_id: "20261227-0000012",
  order_date: "2026-12-27T09:10:00+09:00",
  payment_date: "2026-12-27T09:11:00+09:00",
  order_status: "N20",
  order_place_id: "cafe24",
  canceled: "F",
  payment_amount: "32850",
  actual_order_amount: { payment_amount: 32850, order_price_amount: 36500 },
  buyer_name: "홍길동",
  buyer_cellphone: "010-1111-2222",
  receiver_name: "홍길동",
  receiver_cellphone: "010-1111-2222",
  receiver_zipcode: "06214",
  receiver_address1: "서울시 강남구 테헤란로 1",
  receiver_address2: "101동 101호",
  shipping_message: "문 앞",
  items: [
    {
      order_item_code: "20261227-0000012-01",
      product_no: 63,
      product_name: "[연말연초 완벽 대비] 주당의비결 정제 1박스",
      option_value: "1박스",
      quantity: 1,
      product_price: "36500",
      payment_amount: "32850",
    },
  ],
};

const EMBEDDED = {
  order_id: "20261223-0000005",
  order_date: "2026-12-23T10:00:00+09:00",
  payment_date: "2026-12-23T10:01:00+09:00",
  order_status: "N40",
  order_place_id: "cafe24",
  canceled: "F",
  payment_amount: "64800",
  buyer: { name: "김하나", cellphone: "010-2222-3333" },
  receivers: [
    {
      receiver_name: "김하나",
      receiver_cellphone: "010-2222-3333",
      receiver_zipcode: "04426",
      receiver_address1: "서울특별시 용산구 이촌로 248",
      receiver_address2: "",
      shipping_message: "",
    },
  ],
  items: [
    {
      order_item_code: "20261223-0000005-01",
      product_no: 64,
      product_name: "[공식] 주당의비결 정제 + 튜브앰플 1+1 듀오 세트",
      option_value: "",
      quantity: 1,
      payment_amount: "64800",
    },
  ],
};

test("카페24 주문 → ERP 공통 스키마(flat 필드)", () => {
  const o = mapCafe24OrderToErp(FLAT);
  assert.ok(o);
  assert.equal(o.채널, "카페24:주당의비결");
  assert.equal(o.회사, "운호컴퍼니");
  assert.equal(o.채널주문번호, "20261227-0000012");
  assert.equal(o.주문일시, "2026-12-27 09:11:00");
  assert.equal(o.상태, "신규");
  assert.equal(o.구매자, "홍길동");
  assert.equal(o.수취인, "홍길동");
  assert.equal(o.연락처, "010-1111-2222");
  assert.equal(o.우편번호, "06214");
  assert.equal(o.주소, "서울시 강남구 테헤란로 1 101동 101호");
  assert.equal(o.배송메모, "문 앞");
  assert.equal(o.결제금액, 32850);
  assert.equal(o.상품목록.length, 1);
  assert.equal(o.상품목록[0].채널상품코드, "63");
  assert.equal(o.상품목록[0].옵션, "1박스");
  assert.equal(o.상품목록[0].수량, 1);
  assert.equal(o.상품목록[0].금액, 32850);
  assert.equal(o.상품목록[0].상품주문번호, "20261227-0000012-01");
});

test("카페24 주문 → ERP 공통 스키마(receivers·buyer embed)", () => {
  const o = mapCafe24OrderToErp(EMBEDDED);
  assert.ok(o);
  assert.equal(o.상태, "출고완료");
  assert.equal(o.구매자, "김하나");
  assert.equal(o.수취인, "김하나");
  assert.equal(o.연락처, "010-2222-3333");
  assert.equal(o.주소, "서울특별시 용산구 이촌로 248");
  assert.equal(o.결제금액, 64800);
  assert.equal(o.상품목록[0].채널상품코드, "64");
});

test("마켓 연동 주문(스마트스토어·쿠팡)은 제외하고, 취소는 상태 취소로", () => {
  const market = { ...FLAT, order_id: "20261227-0000099", order_place_id: "shopn" };
  assert.equal(isMarketPlaceOrder(market), true);
  assert.equal(mapCafe24OrderToErp(market), null);
  const cp = { ...FLAT, order_id: "20261227-0000100", market_id: "coupang" };
  assert.equal(mapCafe24OrderToErp(cp), null);
  const canceled = { ...FLAT, order_id: "20261227-0000001", canceled: "T", order_status: "C40" };
  assert.equal(mapCafe24OrderToErp(canceled)?.상태, "취소");
  const list = mapCafe24OrdersToErp([FLAT, market, EMBEDDED, canceled]);
  assert.deepEqual(list.map((o) => o.채널주문번호), ["20261227-0000012", "20261223-0000005", "20261227-0000001"]);
});

test("카페24 상태 코드 매핑", () => {
  assert.equal(cafe24StatusToErp("N00"), "입금전");
  assert.equal(cafe24StatusToErp("N10"), "신규");
  assert.equal(cafe24StatusToErp("N20"), "신규");
  assert.equal(cafe24StatusToErp("N21"), "출고완료");
  assert.equal(cafe24StatusToErp("N30"), "출고완료");
  assert.equal(cafe24StatusToErp("N40"), "출고완료");
  assert.equal(cafe24StatusToErp("N50"), "출고완료");
  assert.equal(cafe24StatusToErp("C40"), "취소");
  assert.equal(cafe24StatusToErp("R40"), "반품");
  assert.equal(cafe24StatusToErp("E40"), "교환");
  assert.equal(cafe24StatusToErp("배송준비중"), "신규");
  assert.equal(cafe24StatusToErp("배송완료"), "출고완료");
  assert.equal(cafe24DateTime("2026-12-27T09:11:00+09:00"), "2026-12-27 09:11:00");
});

test("items 가 비어 있으면 빈 줄 1개로 남긴다(주문 자체는 버리지 않는다)", () => {
  const o = mapCafe24OrderToErp({ ...FLAT, order_id: "20261227-0000002", items: [] });
  assert.ok(o);
  assert.equal(o.상품목록.length, 1);
  assert.equal(o.상품목록[0].수량, 0);
});
