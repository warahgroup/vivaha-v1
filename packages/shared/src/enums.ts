// Every closed set of values in Vivaha lives here, so the API, the database
// and the web app can never disagree on spelling.

export const CITY = "Thanjavur" as const;

export const USER_ROLES = ["user", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ["active", "blocked"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** Service status. Changed only by an admin. Order matters: progress counts "confirmed" and later. */
export const SERVICE_STATUSES = [
  "not_started",
  "discussing",
  "confirmed",
  "advance_paid",
  "completed",
] as const;
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

export const SERVICE_STATUS_LABELS: Record<ServiceStatus, { label: string; hint: string }> = {
  not_started: { label: "Not started", hint: "Nothing done yet. Open the chat to begin." },
  discussing: { label: "Discussing", hint: "Vivaha staff is talking to vendors for you." },
  confirmed: { label: "Confirmed", hint: "You have chosen a vendor." },
  advance_paid: { label: "Advance paid", hint: "Advance is paid. The booking is locked in." },
  completed: { label: "Completed", hint: "This service is done." },
};

/** Statuses that count as "done enough" for the dashboard progress bar. */
export const PROGRESS_STATUSES: readonly ServiceStatus[] = ["confirmed", "advance_paid", "completed"];

/** The 8 V1 services. Admin can add more later; these are seeded by migration. */
export const CORE_SERVICES = [
  { slug: "decoration", name: "Decoration" },
  { slug: "photography", name: "Photography" },
  { slug: "catering", name: "Catering" },
  { slug: "dj", name: "DJ" },
  { slug: "mahal", name: "Mahal / Venue" },
  { slug: "makeup", name: "Makeup" },
  { slug: "transport", name: "Transport" },
  { slug: "return_gifts", name: "Return gifts" },
] as const;

export const CHAT_KINDS = ["assistant", "service"] as const;
export type ChatKind = (typeof CHAT_KINDS)[number];

export const MESSAGE_ROLES = ["user", "assistant"] as const;
export type MessageRole = (typeof MESSAGE_ROLES)[number];

/** Outcome of the AI step for one message. User messages start as "pending". */
export const AI_STATUSES = ["pending", "ok", "busy", "failed", "refused"] as const;
export type AiStatus = (typeof AI_STATUSES)[number];

/** Memory extraction state per message. "skipped" = nothing to extract (e.g. assistant reply). */
export const EXTRACT_STATUSES = ["pending", "done", "failed", "skipped"] as const;
export type ExtractStatus = (typeof EXTRACT_STATUSES)[number];
export const MAX_EXTRACT_ATTEMPTS = 3;

export const FACT_SET_BY = ["ai", "admin", "user"] as const;
export type FactSetBy = (typeof FACT_SET_BY)[number];

/** active = used by the AI; blocked = admin hid it from the AI; flagged = user said "this is wrong". */
export const FACT_STATUSES = ["active", "blocked", "flagged"] as const;
export type FactStatus = (typeof FACT_STATUSES)[number];

export const LEAD_STATUSES = [
  "new",
  "contacted",
  "quote_requested",
  "quote_received",
  "shared_with_user",
  "meeting",
  "booked",
  "lost",
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const MEETING_SLOTS = ["morning", "evening"] as const;
export type MeetingSlot = (typeof MEETING_SLOTS)[number];

export const MEETING_STATUSES = ["requested", "confirmed", "done", "cancelled"] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

export const PLAN_TASK_SOURCES = ["auto", "user", "ritual"] as const;
export type PlanTaskSource = (typeof PLAN_TASK_SOURCES)[number];

export const ALERT_TYPES = [
  "new_lead",
  "meeting_request",
  "spam_pause",
  "wrong_fact_flag",
  "ai_failure",
  "extract_failure",
  "job_failure",
  "backup_failure",
  "delete_request",
] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

export const ALERT_STATUSES = ["open", "done"] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

export const MUHURTHAM_KINDS = ["good", "avoid"] as const;
export type MuhurthamKind = (typeof MUHURTHAM_KINDS)[number];

export const JOB_STATUSES = ["running", "ok", "failed"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** Admin-only: has Vivaha talked to this vendor yet? Families never see this. */
export const VENDOR_PARTNER_STATUSES = ["not_contacted", "contacted", "partner"] as const;
export type VendorPartnerStatus = (typeof VENDOR_PARTNER_STATUSES)[number];
export const VENDOR_PARTNER_LABELS: Record<VendorPartnerStatus, string> = {
  not_contacted: "Not contacted yet",
  contacted: "Talking to them",
  partner: "Agreed to work with Vivaha",
};

export const BUDGET_BANDS = [
  "under_3l",
  "3l_to_5l",
  "5l_to_10l",
  "10l_to_20l",
  "above_20l",
] as const;
export type BudgetBand = (typeof BUDGET_BANDS)[number];

export const BUDGET_BAND_LABELS: Record<BudgetBand, string> = {
  under_3l: "Under ₹3 lakh",
  "3l_to_5l": "₹3 to 5 lakh",
  "5l_to_10l": "₹5 to 10 lakh",
  "10l_to_20l": "₹10 to 20 lakh",
  above_20l: "Above ₹20 lakh",
};

/** Rupees in Indian words: 800000 -> "₹8 lakh", 15000000 -> "₹1.5 crore", 45000 -> "₹45,000". */
export function formatInr(amount: number): string {
  const trim = (n: number) => String(Math.round(n * 100) / 100);
  if (amount >= 10_000_000) return `₹${trim(amount / 10_000_000)} crore`;
  if (amount >= 100_000) return `₹${trim(amount / 100_000)} lakh`;
  return `₹${amount.toLocaleString("en-IN")}`;
}

/** The band an exact amount falls in, so an exact budget still sorts with the ranges. */
export function bandForAmount(amount: number): BudgetBand {
  if (amount < 300_000) return "under_3l";
  if (amount < 500_000) return "3l_to_5l";
  if (amount < 1_000_000) return "5l_to_10l";
  if (amount <= 2_000_000) return "10l_to_20l";
  return "above_20l";
}

/** A budget fact ({band?, amountInr?, note?}) in plain words, e.g. "₹8 lakh (flexible)". Null if it is not a budget. */
export function formatBudget(v: unknown): string | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const b = v as { band?: unknown; amountInr?: unknown; note?: unknown };
  const keys = Object.keys(b);
  if (!keys.length || keys.some((k) => !["band", "amountInr", "note"].includes(k))) return null;
  const main =
    typeof b.amountInr === "number"
      ? formatInr(b.amountInr)
      : typeof b.band === "string" && b.band in BUDGET_BAND_LABELS
        ? BUDGET_BAND_LABELS[b.band as BudgetBand]
        : null;
  const note = typeof b.note === "string" && b.note ? b.note : null;
  if (main && note) return `${main} (${note})`;
  return main ?? note;
}

/** What the user sees for each lead status: plain words, no jargon. */
export const LEAD_STATUS_FOR_USER: Record<LeadStatus, string> = {
  new: "Vivaha staff will contact the vendor soon",
  contacted: "Vivaha staff is talking to the vendor",
  quote_requested: "Waiting for the vendor's quote",
  quote_received: "Quote received. Staff will share it on WhatsApp",
  shared_with_user: "Quote shared on WhatsApp",
  meeting: "Meeting being arranged",
  booked: "Booked",
  lost: "Closed",
};

export const MEETING_SLOT_LABELS: Record<MeetingSlot, string> = {
  morning: "Morning (10 AM to 1 PM)",
  evening: "Evening (4 PM to 7 PM)",
};

export const MEETING_STATUS_FOR_USER: Record<MeetingStatus, string> = {
  requested: "Vivaha staff will call you to confirm the meeting",
  confirmed: "Meeting confirmed",
  done: "Meeting done",
  cancelled: "Meeting cancelled",
};
