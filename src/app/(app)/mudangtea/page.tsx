import { redirect } from "next/navigation";

// 예전 주소. 영업현황은 /sales 로 옮겼다(즐겨찾기·알림 링크가 깨지지 않게 넘겨 준다).
export default function Page() {
  redirect("/sales");
}
