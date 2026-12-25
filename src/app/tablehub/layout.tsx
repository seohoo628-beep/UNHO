import type { Metadata, Viewport } from "next";
import "./tablehub.css";
import { ThProvider } from "@th/lib/store";
import { Shell } from "@th/components/Shell";
import { baseTablehubMetadata } from "@th/lib/invite";

export const metadata: Metadata = {
  ...baseTablehubMetadata(),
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
