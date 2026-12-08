import type { Metadata, Viewport } from "next";
import "./tablehub.css";
import { ThProvider } from "@th/lib/store";
import { Shell } from "@th/components/Shell";

export const metadata: Metadata = {
  title: "TABLEHUB · 외식 통합 운영",
  description: "더블랙 · 대운목장&구도로통닭 · 새벽국밥 · 마티뇽서울 매출·손익·식자재·예약·근태 통합 운영",
  manifest: "/store-manifest/tablehub",
  applicationName: "TABLEHUB",
  appleWebApp: { capable: true, title: "테이블허브", statusBarStyle: "default" },
  icons: {
    icon: [{ url: "/icons/tablehub-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/tablehub-180.png", sizes: "180x180", type: "image/png" }],
  },
};
export const viewport: Viewport = { themeColor: "#121916", viewportFit: "cover" };

// 저장해 둔 화면 모드를 그리기 전에 적용해 깜빡임을 막는다. 기본은 어두운 화면.
const THEME_SCRIPT = `try{var t=localStorage.getItem("th-theme");if(t==="light")document.currentScript.parentElement.setAttribute("data-theme","light")}catch(e){}`;

export default function TablehubLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="th" data-theme="dark" suppressHydrationWarning>
      <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      <ThProvider><Shell>{children}</Shell></ThProvider>
    </div>
  );
}
