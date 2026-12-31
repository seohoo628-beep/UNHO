import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

type CookieToSet = { name: string; value: string; options: CookieOptions };

// 외부 호출 시간 제한(미들웨어는 절대 오래 매달리면 안 된다).
const TIMEOUT = Symbol("timeout");
function withTimeout<T>(p: PromiseLike<T>, ms: number): Promise<T | typeof TIMEOUT> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => resolve(TIMEOUT), ms);
    Promise.resolve(p).then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); }
    );
  });
}

// 게스트 여부 판단용 역할 캐시(엣지 인스턴스 내, 5분). 요청마다 users 테이블을 읽지 않게 한다.
const ROLE_TTL = 5 * 60_000;
const roleCache = new Map<string, { at: number; role: string }>();
async function getRoleCached(authId: string, load: () => Promise<string>): Promise<string> {
  const hit = roleCache.get(authId);
  const now = Date.now();
  if (hit && now - hit.at < ROLE_TTL) return hit.role;
  const role = await load();
  roleCache.set(authId, { at: now, role });
  if (roleCache.size > 500) roleCache.clear();
  return role;
}

// 세션 쿠키를 갱신한다. 보호 경로 접근 시 미로그인이면 /login 으로 보낸다.
export async function middleware(request: NextRequest) {
  // ── 서브도메인 앱 라우팅 ─────────────────────────────────
  // fnb.*/dining.* 서브도메인(별도 origin)은 해당 매장 플랫폼 전용으로 동작한다.
  // origin이 분리되므로 운호컴퍼니 앱(scope /)과 겹치지 않아 각각 앱으로 설치된다.
  // host 의 첫 라벨(서브도메인)에 fnb / dining 이 포함되면 해당 매장 전용 origin 으로 본다.
  // 사용자가 어떤 이름(fnb.*, unho-fnb.*, dining-unho.* 등)을 붙였든 폭넓게 매칭한다.
  // 메인 도메인 라벨("unho")·프리뷰 호스트에는 fnb/dining 이 없으므로 안전하다.
  const hostName = (request.headers.get("host") || "").toLowerCase().split(":")[0];
  // 대운목장 & 구도로통닭 매장 홈페이지 전용 도메인(daeunmokjang.*): 루트를 정적 홈페이지로 보여 준다.
  // "daeun" 라벨 판정(매장 운영 플랫폼)보다 먼저 확인해야 한다.
  if (hostName.includes("daeunmokjang")) {
    const p = request.nextUrl.pathname;
    if (p === "/" || p === "/index.html") {
      const url = request.nextUrl.clone();
      url.pathname = "/daeun-home/index.html";
      return NextResponse.rewrite(url);
    }
    // 구도로통닭 신사본점 전용 랜딩(정적, public/gudoro). /gudoro/index.html 직접 접근은 /gudoro 로 301 정리.
    if (p === "/gudoro") {
      const url = request.nextUrl.clone();
      url.pathname = "/gudoro/index.html";
      return NextResponse.rewrite(url);
    }
    if (p === "/gudoro/index.html") {
      const url = request.nextUrl.clone();
      url.pathname = "/gudoro";
      return NextResponse.redirect(url, 301);
    }
    // 중복 URL 정리: /daeun-home, /daeun-home/index.html → / 로 301 (이미지 등 /daeun-home/ 하위 자산은 통과).
    if (p === "/daeun-home" || p === "/daeun-home/" || p === "/daeun-home/index.html") {
      const url = request.nextUrl.clone();
      url.pathname = "/";
      return NextResponse.redirect(url, 301);
    }
    // 파비콘·애플 터치 아이콘(public/daeun-home 전용 파일): 루트 요청을 매장 홈페이지 아이콘으로 연결한다.
    // (네이버 검색광고 비즈채널 검수에서 /favicon.ico 200 응답을 확인한다.)
    if (p === "/favicon.ico" || p === "/apple-touch-icon.png") {
      const url = request.nextUrl.clone();
      url.pathname = "/daeun-home" + p;
      return NextResponse.rewrite(url);
    }
    // 매장 홈페이지 자체 경로와 검색 로봇용 파일(robots.txt·sitemap.xml), 구도로통닭 랜딩은 그대로 내보낸다.
    // (검색엔진이 robots.txt·sitemap.xml을 못 받으면 색인·수집 요청이 막힌다.)
    if (p.startsWith("/daeun-home/") || p.startsWith("/gudoro/") || p === "/robots.txt" || p === "/sitemap.xml") {
      return NextResponse.next();
    }
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }
  // 운호컴퍼니 도메인(unho.*·프리뷰 등, daeunmokjang 제외) 검색 로봇 파일.
  // public/robots.txt·sitemap.xml 은 대운목장 홈페이지(daeunmokjang.vercel.app)용이라
  // 이 호스트에서는 /ceo 를 안내하는 전용 robots·sitemap 으로 바꿔 내보낸다. (로그인 게이트·세션 조회보다 먼저 통과)
  if (!hostName.includes("daeunmokjang")) {
    const seoPath = request.nextUrl.pathname;
    // 파비콘은 매장 홈페이지(daeunmokjang) 전용 아이콘이라 다른 호스트에서는 예전처럼 그대로 404로 둔다(로그인 리다이렉트 금지).
    if (seoPath === "/favicon.ico") {
      return NextResponse.next();
    }
    if (seoPath === "/robots.txt") {
      const url = request.nextUrl.clone();
      url.pathname = "/robots-unho.txt";
      return NextResponse.rewrite(url);
    }
    if (seoPath === "/sitemap.xml") {
      const url = request.nextUrl.clone();
      url.pathname = "/sitemap-unho.xml";
      return NextResponse.rewrite(url);
    }
  }
  // 최운호 대표 디지털 명함(정적 public/card)은 누구나 QR로 바로 여는 공개 정적 페이지다.
  // Supabase 세션 클라이언트를 만들기 전에 즉시 통과시켜, 세션 조회·네트워크 지연이 페이지 로딩을 막지 않게 한다.
  const cardPath = request.nextUrl.pathname;
  if (cardPath === "/card" || cardPath.startsWith("/card/")) {
    return NextResponse.next();
  }
  // 최운호 대표 공식 프로필(정적 public/ceo)도 로그인 없이 여는 공개 정적 페이지다.
  // 색인 대상이므로 /ceo/index.html 중복 주소는 /ceo 로 301 정리하고, 본문·OG 이미지는 그대로 통과시킨다.
  if (cardPath === "/ceo/index.html") {
    const url = request.nextUrl.clone();
    url.pathname = "/ceo";
    return NextResponse.redirect(url, 301);
  }
  if (cardPath === "/ceo" || cardPath.startsWith("/ceo/")) {
    return NextResponse.next();
  }

  const hostLabel = hostName.split(".")[0];
  const subPrefix =
    hostLabel.includes("fnb") ? "/fnb" :
    // 신미집·대운목장은 각각 전용 경로(/sinmi·/daeun)로 분리되어 있다.
    hostLabel.includes("sinmi") ? "/sinmi" :
    hostLabel.includes("daeun") ? "/daeun" :
    hostLabel.includes("dining") ? "/dining" :
    null;
  if (subPrefix && request.nextUrl.pathname === "/") {
    const url = request.nextUrl.clone();
    url.pathname = subPrefix;
    return NextResponse.redirect(url);
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: CookieToSet[]) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // 세션은 쿠키의 JWT에서 읽는다(네트워크 왕복 없음, 만료 시에만 갱신).
  // 인증 서버 검증(getUser)은 각 페이지의 requireAppUser 가 다시 수행하므로
  // 미들웨어는 "로그인 여부에 따른 리다이렉트"만 빠르게 판단한다.
  // 세션 조회가 (Supabase 인증 서버 지연 등으로) 오래 걸리면 미들웨어 전체가 504로 죽는다.
  // 일정 시간 안에 답이 없으면 "판단 보류"로 통과시키고, 실제 인증 검증은 페이지에 맡긴다.
  let user: { id: string } | null = null;
  let sessionKnown = true;
  try {
    const r = await withTimeout(supabase.auth.getSession(), 4000);
    if (r === TIMEOUT) sessionKnown = false;
    else user = r.data.session?.user ?? null;
  } catch {
    sessionKnown = false;
  }

  const path = request.nextUrl.pathname;
  // 정적 파일(매니페스트·아이콘·SW·양식 등)은 항상 공개 — PWA/앱 설치에 필요.
  const isStaticAsset = /\.(png|jpe?g|gif|svg|webp|ico|webmanifest|json|js|mjs|css|txt|html|woff2?|ttf|xml|map)$/i.test(path);
  const isPublic =
    isStaticAsset ||
    path.startsWith("/icons/") ||
    path.startsWith("/store-manifest") || // 매장 앱 호스트 인식 매니페스트(PWA 설치용, 공개)
    path.startsWith("/login") ||
    path.startsWith("/auth") ||
    path.startsWith("/api/auth") ||
    path.startsWith("/api/cron") ||
    path.startsWith("/api/starz-config") || // STARZ 공유 모드 공개 설정
    path.startsWith("/fnb") || // F&B 매장관리 플랫폼: 로그인 없이 공개 접근
    path.startsWith("/tablehub") || // 테이블허브: 비로그인은 체험 모드(예시 데이터, 저장 안 됨)
    path.startsWith("/dining") || // 다이닝(신미집·대운목장) 통합 플랫폼: 로그인 없이 공개 접근
    path.startsWith("/sinmi") || // 신미집 전용 플랫폼: 로그인 없이 공개 접근
    path.startsWith("/daeun") || // 대운목장 전용 플랫폼: 로그인 없이 공개 접근
    path.startsWith("/gudoro") || // 구도로통닭 신사본점 전용 랜딩(정적): 로그인 없이 공개 접근
    path.startsWith("/card") || // 최운호 대표 디지털 명함(정적 public/card): 로그인 없이 공개 접근
    path.startsWith("/ceo") || // 최운호 대표 공식 프로필(정적 public/ceo): 로그인 없이 공개 접근
    path.startsWith("/api/contact") || // 디지털 명함 '연락처 남기기' 접수(공개, 자체 검증·속도 제한)
    path.startsWith("/api/tablehub/pos") || // 테이블허브 POS 수신 별칭 경로 — 라우트가 Bearer 토큰으로 직접 인증
    path.startsWith("/api/tablehub/billing") || // 테이블허브 구독·결제 API — 라우트가 세션·CRON_SECRET·웹훅 서명으로 직접 인증
    path.startsWith("/api/tablehub/account") || // 테이블허브 계정 탈퇴 요청 API — 라우트가 세션으로 직접 인증
    path.startsWith("/api/miniapp") || // 미니앱(마케팅보드) 연동 API — 라우트가 x-api-key 로 직접 인증
    path === "/terms" || path === "/privacy" || path === "/refund" || // 스토어 심사·결제 필수 법무 페이지(공개)
    path.startsWith("/commerce-interview") || // 커머스 마케팅 플랜(정적 계산기): 로그인 없이 공개 접근
    // 플랜 저장소는 라우트 핸들러가 직접 세션·역할을 확인하고 JSON 401 을 돌려준다.
    // 미들웨어가 /login 으로 307 시키면 화면이 응답을 JSON 으로 못 읽어 오류로 보인다.
    path.startsWith("/api/commerce-interview") ||
    path.startsWith("/uno") || // UNO 자기 관리: 로그인 없이 공개 접근
    path.startsWith("/api/uno") || // UNO iCal 피드 등 공개 API
    path.startsWith("/starz"); // STARZ 아이스하키팀 플랫폼: 로그인 없이 공개 접근

  if (!sessionKnown) return response; // 판단 불가 → 통과(페이지의 requireAppUser 가 검증)

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // 게스트(파트너)는 화이트리스트 폴더만 접근. 그 외 내부 경로는 /partner로 돌려보낸다.
  if (user && !isPublic) {
    const guestAllowed =
      path === "/" ||
      path.startsWith("/partner") ||
      path.startsWith("/assets") ||
      path.startsWith("/api/auth") ||
      path.startsWith("/logout");
    if (!guestAllowed) {
      try {
        const uid = user.id;
        const role = await getRoleCached(uid, async () => {
          const r = await withTimeout(supabase.from("users").select("role").eq("auth_id", uid).maybeSingle(), 3000);
          if (r === TIMEOUT) throw new Error("role lookup timeout");
          return (r.data as { role?: string } | null)?.role ?? "";
        });
        if (role === "guest") {
          const url = request.nextUrl.clone();
          url.pathname = "/partner";
          return NextResponse.redirect(url);
        }
      } catch {
        /* 조회 실패 시 통과(페이지·RLS에서 2차 차단) */
      }
    }
  }

  return response;
}

export const config = {
  // 정적 자원과 이미지 최적화 요청은 제외
  // /favicon.ico 는 호스트별로 나눠 내보내야 해서(대운목장 홈페이지 전용) 미들웨어를 거치게 둔다.
  matcher: ["/((?!_next/static|_next/image).*)"],
};
