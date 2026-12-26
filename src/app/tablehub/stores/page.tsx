"use client";

// 매장 등록·온보딩 시작 화면.
// 맨 위에서 가입 유형을 두 갈래(매장 점주용 / 프랜차이즈 본사용)로 고르고,
// 사업자등록증 1장으로 새 매장을 만든다. 이미 있는 매장의 사업자 정보도 여기서 확인·보완한다.
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTh } from "@th/lib/store";
import { PageHead } from "@th/components/ui";
import { BizCertOnboarding } from "@th/components/BizCertOnboarding";
import { BranchInviteCard } from "@th/components/BranchInviteCard";
import { ACCOUNT_TYPE_GUIDE, type AccountType } from "@th/lib/bizcert";
import { STORES } from "@th/lib/stores";
import type { StoreId, StoreSettings } from "@th/lib/types";

type SheetState =
  | { mode: "create"; accountType: AccountType }
  | { mode: "profile"; storeId: StoreId };

function StoreIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 10h16l-1.2-5H5.2Z" /><path d="M5.5 10v9h13v-9" /><path d="M10 19v-5h4v5" /></svg>;
}
function BuildingIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20V5.5L13 3v17" /><path d="M13 9h7v11" /><path d="M7 8h3M7 12h3M7 16h3M16 12h1.5M16 16h1.5M3 20h18" /></svg>;
}
const ICON: Record<AccountType, React.ReactNode> = { store_owner: <StoreIcon />, franchise_hq: <BuildingIcon /> };

export default function StoresPage() {
  const th = useTh();
  const router = useRouter();
  const [accountType, setAccountType] = useState<AccountType | null>(null);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [hqReady, setHqReady] = useState<{ storeId: StoreId } | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("th-account-type");
      if (saved === "store_owner" || saved === "franchise_hq") setAccountType(saved);
    } catch { /* 저장소를 못 쓰면 기본 선택 없이 보여 준다 */ }
  }, []);

  function pick(t: AccountType) {
    setAccountType(t);
    try { localStorage.setItem("th-account-type", t); } catch { /* 무시 */ }
  }

  const selected = accountType ? ACCOUNT_TYPE_GUIDE[accountType] : null;
  const mine = STORES.filter((s) => th.stores.includes(s.id));
  const settingsOf = (id: StoreId) => th.all<StoreSettings>("settings").find((s) => s.storeId === id);
  // 한 번 등록한 프랜차이즈 본사는 다시 들어와도 안내가 이어진다(별도 상태 저장 없이 설정 기록의 accountType 으로 판단).
  const hqStore = mine.find((s) => settingsOf(s.id)?.accountType === "franchise_hq");
  const hqStoreId = hqReady?.storeId ?? hqStore?.id;
  const hqSettings = hqStoreId ? settingsOf(hqStoreId) : null;
  const showHq = !!hqSettings;
  const hqName = hqSettings?.brandName || hqSettings?.storeName?.replace(/\s*본사$/, "") || "브랜드";

  return (
    <>
      <PageHead eyebrow="START TABLEHUB" title="매장 등록" lead="가입 유형을 고르고 사업자등록증 사진 한 장으로 시작하세요." />

      <section className="th-acct" aria-label="가입 유형 선택">
        <div className="th-acct-head">
          <div className="th-eyebrow">시작 유형</div>
          <h2>어떤 매장으로 시작하세요?</h2>
          <p>한 매장을 운영하시면 점주용, 여러 지점을 한곳에서 보시면 프랜차이즈 본사용을 고르세요.</p>
        </div>
        <div className="th-acct-grid">
          {(["store_owner", "franchise_hq"] as AccountType[]).map((t) => {
            const g = ACCOUNT_TYPE_GUIDE[t];
            const on = accountType === t;
            return (
              <button type="button" key={t} className={`th-acctcard${on ? " on" : ""}`} aria-pressed={on} onClick={() => pick(t)}>
                <span className="ico" aria-hidden="true">{ICON[t]}</span>
                <span className="kind">{t === "store_owner" ? "1개 매장" : "다점포"}</span>
                <b>{g.title}</b>
                <strong>{g.short}</strong>
                <span className="desc">{g.description}</span>
                <span className="pick">{on ? "선택됨" : "이 유형으로 시작"}<i aria-hidden="true">›</i></span>
              </button>
            );
          })}
        </div>
      </section>

      {selected && accountType && !showHq && (
        <section className="th-acctnext" aria-label={`${selected.title} 시작`}>
          <div className="grow">
            <div className="th-eyebrow">{selected.title} 선택됨</div>
            <h2>{accountType === "store_owner" ? "사업자등록증 1장이면 매장이 열립니다" : "브랜드명과 본사 사업자등록증을 먼저 등록하세요"}</h2>
            <p>{accountType === "store_owner"
              ? "상호·사업자등록번호·대표자·주소·업태·종목·개업일을 읽어 입력하고, 업종에 맞는 기본 지출 카테고리까지 세팅합니다."
              : "등록하면 전 지점 비교·통합 대시보드와 지점 초대 준비 안내로 이어집니다. 지점 데이터는 지점을 등록하고 연결하는 대로 합쳐집니다."}</p>
          </div>
          <button type="button" className="th-btn pri th-acctcta" onClick={() => setSheet({ mode: "create", accountType })}>{selected.cta}</button>
        </section>
      )}

      {showHq && (
        <section className="th-hq" aria-label="프랜차이즈 본사 준비">
          <div className="th-hqtop">
            <span className="th-tag dark">프랜차이즈 본사 등록 완료</span>
            <h2>{hqName} 본사 준비 완료</h2>
            <p>본사 사업자등록증과 브랜드명을 저장했습니다. 이제 지점을 받을 준비를 하세요.</p>
          </div>
          <div className="th-hqgrid">
            <div className="th-hqcard">
              <b>1. 전 지점 비교·통합 대시보드</b>
              <p>지점이 2곳 이상 모이면 매출·손익·순익을 나란히 비교하고, 통합 리포트에서 지점별 흐름을 한 화면에 봅니다.</p>
              <div className="th-actions">
                <Link className="th-btn sm pri" href="/tablehub/hq">전 매장 신호등·랭킹</Link>
                <Link className="th-btn sm" href="/tablehub/report">통합 리포트 보기</Link>
                <Link className="th-btn sm" href="/tablehub/pnl">지점 손익 비교</Link>
              </div>
            </div>
            <div className="th-hqcard th-hqinv">
              <b>2. 지점 초대 링크</b>
              <p>지점명과 권한(매니저·직원)을 골라 1회용 초대 링크를 만듭니다. 링크로 들어온 사람은 그 지점 매장 하나에만 연결되고 다른 지점 데이터는 볼 수 없습니다.</p>
              {hqStoreId && <BranchInviteCard hqStoreId={hqStoreId} brandName={hqName} />}
            </div>
          </div>
          <button type="button" className="th-btn pri" onClick={() => router.push("/tablehub")}>본사 홈으로 이동</button>
        </section>
      )}

      <div className="th-stores">
        <div className="th-cardhead">
          <div><h2>내 매장</h2><div className="th-muted th-small">{mine.length ? `${mine.length}곳 · 사업자 정보는 언제든 다시 확인할 수 있습니다` : "아직 등록된 매장이 없습니다. 위에서 시작 유형을 고르고 사업자등록증을 올려 주세요."}</div></div>
        </div>
        {mine.length > 0 && (
          <div className="th-storegrid">
            {mine.map((s) => {
              const st = settingsOf(s.id);
              const confirmed = !!(st?.bizNo && st?.onboardedAt);
              return (
                <article className="th-card th-storecard" key={s.id}>
                  <div className="top">
                    <div className={`th-mark m-${s.id}`}>{s.mark}</div>
                    <div className="grow">
                      <h3>{s.name}</h3>
                      <div className="th-small th-muted">{s.concept}</div>
                    </div>
                    <span className={`th-tag ${confirmed ? "good" : "warn"}`}>{confirmed ? "사업자 정보 확인됨" : "사업자 정보 미확인"}</span>
                  </div>
                  {st?.bizNo && (
                    <dl className="th-storefacts">
                      <div><dt>사업자등록번호</dt><dd>{st.bizNo}</dd></div>
                      {st.ceo && <div><dt>대표자</dt><dd>{st.ceo}</dd></div>}
                      {st.openDate && <div><dt>개업일</dt><dd>{st.openDate}</dd></div>}
                      {st.address && <div className="wide"><dt>사업장 주소</dt><dd>{st.address}</dd></div>}
                      {st.categoryPresetLabel && <div className="wide"><dt>기본 지출 카테고리</dt><dd>{st.categoryPresetLabel}</dd></div>}
                    </dl>
                  )}
                  {st?.expenseCategories?.length ? (
                    <div className="th-storechips">{st.expenseCategories.map((c) => <span key={c}>{c}</span>)}</div>
                  ) : null}
                  <div className="th-actions">
                    <button type="button" className="th-btn sm" onClick={() => setSheet({ mode: "profile", storeId: s.id })}>사업자등록증으로 정보 확인</button>
                    <button type="button" className="th-btn sm ghost" onClick={() => { th.setScope(s.id); router.push("/tablehub"); }}>이 매장 홈으로</button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {th.mode !== "live" && <p className="th-small th-muted th-storesnote">체험 모드에서는 여기서 등록한 매장이 이 탭 안에서만 보이며 새로고침하면 사라집니다. 로그인한 대표 계정에서는 저장되어 계정에 붙습니다.</p>}

      {sheet && (
        <BizCertOnboarding
          mode={sheet.mode}
          accountType={sheet.mode === "create" ? sheet.accountType : undefined}
          storeId={sheet.mode === "profile" ? sheet.storeId : undefined}
          onClose={() => setSheet(null)}
          onDone={(r) => {
            setSheet(null);
            if (sheet.mode === "create" && sheet.accountType === "franchise_hq") {
              setHqReady({ storeId: r.storeId });
              return;
            }
            if (sheet.mode === "create") router.push("/tablehub");
          }}
        />
      )}
    </>
  );
}
