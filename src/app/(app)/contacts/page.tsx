import { requireAppUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isCeoUser } from "@/lib/ceo";
import { seoulToday } from "@/lib/time";
import ContactsClient, { type Contact } from "./ContactsClient";
import {
  buildMatchHints,
  isContactChannel,
  isImportance,
  type BusinessCardHintSource,
  type CrmLeadHintSource,
  type MatchHint,
  type OutreachLog,
  type OutreachMeta,
  type OutreachStore,
} from "@/lib/contactsOutreach";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireAppUser();
  if (!isCeoUser(user)) redirect("/");

  const supabase = createSupabaseServerClient();
  let items: Contact[] = [];
  let dbReady = true;

  // select * 로 조회 → 아직 없는 컬럼(마이그레이션 전)이 있어도 안전.
  // 0115 컬럼·기록 테이블은 따로 프로브해서, 없으면 화면이 이 기기(localStorage)에 임시 저장하도록 알려 준다.
  const [res, probe, cardsRes, leadsRes] = await Promise.all([
    supabase.from("contacts").select("*").order("name", { ascending: true }).limit(2000),
    supabase
      .from("contacts")
      .select("id,importance,recontact_days,last_contacted_at,next_contact_at")
      .limit(2000),
    supabase
      .from("business_cards")
      .select("id,name,company,position,mobile,office_phone,email")
      .limit(5000),
    supabase
      .from("crm_leads")
      .select("id,name,kind,contact,stage,next_follow_up")
      .limit(1000),
  ]);

  if (res.error && (res.error.code === "42P01" || /contacts/.test(res.error.message ?? ""))) {
    dbReady = false;
  } else if (!res.error) {
    items = (res.data ?? []).map((r: any) => ({
      id: r.id,
      name: r.name ?? "",
      category: r.category ?? "",
      job: r.job ?? "",
      title: r.title ?? "",
      company: r.company ?? "",
      agency: r.agency ?? "",
      groupWork: r.group_work ?? "",
      contact: r.contact ?? "",
      contact2: r.contact2 ?? "",
      email: r.email ?? "",
      birthday: r.birthday ?? "",
      birthYear: r.birth_year ?? null,
      hometown: r.hometown ?? "",
      education: r.education ?? "",
      address: r.address ?? "",
      whereMet: r.where_met ?? "",
      marital: r.marital ?? "",
      hasChildren: !!r.has_children,
      childrenNames: r.children_names ?? "",
      note: r.note ?? "",
    }));
  }

  // 0115 마이그레이션 적용 여부: 컬럼 프로브 + 기록 테이블 조회가 모두 되면 서버 동기화.
  const columnsReady = dbReady && !probe.error;
  const meta: Record<string, OutreachMeta> = {};
  if (columnsReady) {
    for (const r of (probe.data ?? []) as any[]) {
      meta[r.id] = {
        importance: isImportance(r.importance) ? r.importance : "normal",
        recontactDays:
          typeof r.recontact_days === "number" && r.recontact_days > 0 ? r.recontact_days : null,
        lastContactedAt: r.last_contacted_at ? String(r.last_contacted_at).slice(0, 10) : null,
        nextContactAt: r.next_contact_at ? String(r.next_contact_at).slice(0, 10) : null,
      };
    }
  }

  let logs: OutreachLog[] = [];
  let logsReady = false;
  if (columnsReady) {
    const logsRes = await supabase
      .from("contact_outreach_logs")
      .select("id,contact_id,channel,note,contacted_at,next_contact_at,created_at")
      .order("contacted_at", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(2000);
    if (!logsRes.error) {
      logsReady = true;
      logs = ((logsRes.data ?? []) as any[]).map((r) => ({
        id: String(r.id),
        contactId: String(r.contact_id),
        channel: isContactChannel(r.channel) ? r.channel : "sms",
        note: r.note ?? "",
        contactedAt: String(r.contacted_at).slice(0, 10),
        nextContactAt: r.next_contact_at ? String(r.next_contact_at).slice(0, 10) : null,
        createdAt: r.created_at ?? new Date().toISOString(),
      }));
    }
  }
  const migrationReady = columnsReady && logsReady;

  // 명함·B2B 리드와 같은 번호/이메일인 인맥에 연결 힌트(테이블이 없거나 권한이 없으면 빈 값).
  const cards: BusinessCardHintSource[] = cardsRes.error
    ? []
    : ((cardsRes.data ?? []) as any[]).map((r) => ({
        id: String(r.id),
        name: r.name,
        company: r.company,
        position: r.position,
        mobile: r.mobile,
        officePhone: r.office_phone,
        email: r.email,
      }));
  const leads: CrmLeadHintSource[] = leadsRes.error
    ? []
    : ((leadsRes.data ?? []) as any[]).map((r) => ({
        id: String(r.id),
        name: r.name,
        kind: r.kind,
        contact: r.contact,
        stage: r.stage,
        nextFollowUp: r.next_follow_up,
      }));
  const hints: Record<string, MatchHint> = buildMatchHints(
    items.map((c) => ({ id: c.id, contact: c.contact, contact2: c.contact2, email: c.email })),
    cards,
    leads
  );

  const initialOutreach: OutreachStore = { version: 1, meta, logs };

  return (
    <ContactsClient
      items={items}
      dbReady={dbReady}
      migrationReady={migrationReady}
      initialOutreach={initialOutreach}
      hints={hints}
      today={seoulToday()}
    />
  );
}
