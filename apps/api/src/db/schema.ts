/**
 * Vivaha database schema (Cloudflare D1 / SQLite), defined with Drizzle.
 *
 * Conventions
 * - ids are ULIDs (time-sortable text), except Better Auth's own tables, which
 *   generate their own string ids.
 * - times are stored as integer milliseconds since epoch (UTC).
 * - closed value sets come from @vivaha/shared and are also enforced by CHECK
 *   constraints, so bad data cannot get in even through a raw SQL console.
 * - everything a wedding owns is deleted with it (ON DELETE CASCADE), which is
 *   how "delete my data" stays complete.
 * - fields marked ADMIN-ONLY must never be sent in a user-facing response.
 */
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";
import {
  AI_STATUSES,
  ALERT_STATUSES,
  ALERT_TYPES,
  BUDGET_BANDS,
  CHAT_KINDS,
  EXTRACT_STATUSES,
  FACT_SET_BY,
  FACT_STATUSES,
  JOB_STATUSES,
  LEAD_STATUSES,
  MEETING_SLOTS,
  MEETING_STATUSES,
  MESSAGE_ROLES,
  MUHURTHAM_KINDS,
  PLAN_TASK_SOURCES,
  SERVICE_STATUSES,
  USER_ROLES,
  USER_STATUSES,
  VENDOR_PARTNER_STATUSES,
} from "@vivaha/shared";

// ---------- helpers ----------

const nowMs = sql`(cast(unixepoch('subsec') * 1000 as integer))`;
const id = () => text("id").primaryKey().$defaultFn(() => ulid());
const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" }).notNull().default(nowMs);
const updatedAt = () =>
  integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(nowMs)
    .$onUpdate(() => new Date());
const ts = (name: string) => integer(name, { mode: "timestamp_ms" });
const bool = (name: string) => integer(name, { mode: "boolean" });

/** SQL `col IN ('a','b')` for a CHECK constraint. Values are our own constants, never user input. */
const oneOf = (column: string, values: readonly string[]) =>
  sql.raw(`${column} IN (${values.map((v) => `'${v}'`).join(", ")})`);

// =====================================================================
// Accounts (Better Auth core tables + our extra user fields)
// =====================================================================

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: bool("email_verified").notNull().default(false),
    image: text("image"),
    // Vivaha fields
    role: text("role", { enum: USER_ROLES }).notNull().default("user"),
    status: text("status", { enum: USER_STATUSES }).notNull().default("active"),
    blockedReason: text("blocked_reason"),
    phone: text("phone"),
    /** Set by abuse rules. While in the future, the AI does not answer. */
    chatPausedUntil: ts("chat_paused_until"),
    /** When the user ticked the privacy consent box. No chat before this. */
    consentAt: ts("consent_at"),
    /** The user asked to delete their data. Chat stops; data is removed within 7 days. */
    deleteRequestedAt: ts("delete_requested_at"),
    /** Admin's soft score to prioritise leads. ADMIN-ONLY. */
    leadQualityScore: integer("lead_quality_score"),
    lastActiveAt: ts("last_active_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("users_role_ck", oneOf("role", USER_ROLES)),
    check("users_status_ck", oneOf("status", USER_STATUSES)),
  ],
);

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    expiresAt: ts("expires_at").notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const accounts = sqliteTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("accounts_user_idx").on(t.userId),
    uniqueIndex("accounts_provider_uq").on(t.providerId, t.accountId),
  ],
);

export const verifications = sqliteTable("verifications", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: ts("expires_at").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// =====================================================================
// Wedding
// =====================================================================

export const weddings = sqliteTable(
  "weddings",
  {
    id: id(),
    /** One wedding per account (V1). */
    ownerUserId: text("owner_user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    brideName: text("bride_name"),
    groomName: text("groom_name"),
    /** YYYY-MM-DD, or YYYY-MM when only the month is known. */
    weddingDate: text("wedding_date"),
    venueText: text("venue_text"),
    guestCount: integer("guest_count"),
    budgetBand: text("budget_band", { enum: BUDGET_BANDS }),
    city: text("city").notNull().default("Thanjavur"),
    /** Token for the read-only family share page. Null = sharing off. */
    shareToken: text("share_token").unique(),
    archivedAt: ts("archived_at"),
    /** Optimistic lock for edits from two devices at once. */
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("weddings_budget_ck", sql`budget_band IS NULL OR ${oneOf("budget_band", BUDGET_BANDS)}`),
    check("weddings_city_ck", sql`city = 'Thanjavur'`),
    check("weddings_guests_ck", sql`guest_count IS NULL OR guest_count BETWEEN 1 AND 20000`),
  ],
);

export const services = sqliteTable("services", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  sort: integer("sort").notNull().default(100),
  active: bool("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const weddingServices = sqliteTable(
  "wedding_services",
  {
    id: id(),
    weddingId: text("wedding_id")
      .notNull()
      .references(() => weddings.id, { onDelete: "cascade" }),
    serviceId: text("service_id")
      .notNull()
      .references(() => services.id),
    /** Changed only by an admin. */
    status: text("status", { enum: SERVICE_STATUSES }).notNull().default("not_started"),
    statusChangedBy: text("status_changed_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("wedding_services_uq").on(t.weddingId, t.serviceId),
    check("wedding_services_status_ck", oneOf("status", SERVICE_STATUSES)),
  ],
);

// =====================================================================
// Chat and memory
// =====================================================================

export const chats = sqliteTable(
  "chats",
  {
    id: id(),
    weddingId: text("wedding_id")
      .notNull()
      .references(() => weddings.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: CHAT_KINDS }).notNull(),
    serviceId: text("service_id").references(() => services.id),
    /** "assistant" or "service:<slug>". Unique per wedding, so no duplicate chats. */
    chatKey: text("chat_key").notNull(),
    lastMessageAt: ts("last_message_at"),
    /** Layer C: rolling summary of older messages. */
    summaryText: text("summary_text"),
    /** Last message id folded into summaryText. */
    summaryUptoMsgId: text("summary_upto_msg_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("chats_wedding_key_uq").on(t.weddingId, t.chatKey),
    check("chats_kind_ck", oneOf("kind", CHAT_KINDS)),
    check(
      "chats_service_ck",
      sql`(kind = 'assistant' AND service_id IS NULL) OR (kind = 'service' AND service_id IS NOT NULL)`,
    ),
  ],
);

/** Layer A: every message, stored before the AI runs. Never edited by the AI. */
export const messages = sqliteTable(
  "messages",
  {
    id: id(),
    chatId: text("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    weddingId: text("wedding_id")
      .notNull()
      .references(() => weddings.id, { onDelete: "cascade" }),
    role: text("role", { enum: MESSAGE_ROLES }).notNull(),
    text: text("text").notNull(),
    /** Sent by the browser; makes a double-tap or network retry a no-op. Null for assistant rows. */
    clientMsgId: text("client_msg_id"),
    /** For an assistant row: the user message it answers. */
    replyToId: text("reply_to_id"),
    aiStatus: text("ai_status", { enum: AI_STATUSES }).notNull().default("pending"),
    extractStatus: text("extract_status", { enum: EXTRACT_STATUSES }).notNull().default("pending"),
    extractAttempts: integer("extract_attempts").notNull().default(0),
    /** For an assistant row: vendors shown as cards under the reply (JSON array of vendor ids). */
    vendorIdsJson: text("vendor_ids_json"),
    tokensIn: integer("tokens_in"),
    tokensOut: integer("tokens_out"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("messages_client_uq").on(t.chatId, t.clientMsgId),
    index("messages_chat_idx").on(t.chatId, t.id),
    index("messages_extract_idx").on(t.extractStatus, t.id),
    index("messages_wedding_time_idx").on(t.weddingId, t.createdAt),
    /** One reply per user message, even if two retries race. */
    uniqueIndex("messages_reply_uq").on(t.replyToId),
    check("messages_role_ck", oneOf("role", MESSAGE_ROLES)),
    check("messages_ai_ck", oneOf("ai_status", AI_STATUSES)),
    check("messages_extract_ck", oneOf("extract_status", EXTRACT_STATUSES)),
    check("messages_len_ck", sql`length(text) BETWEEN 1 AND 4000`),
  ],
);

/**
 * Layer B: structured memory. One row per (wedding, scope, key).
 * scope = "wedding" for shared memory, or a service slug.
 * Keys and values are validated against the whitelist in @vivaha/shared.
 */
export const memoryFacts = sqliteTable(
  "memory_facts",
  {
    id: id(),
    weddingId: text("wedding_id")
      .notNull()
      .references(() => weddings.id, { onDelete: "cascade" }),
    scope: text("scope").notNull(),
    key: text("key").notNull(),
    valueJson: text("value_json").notNull(),
    sourceMsgId: text("source_msg_id"),
    setBy: text("set_by", { enum: FACT_SET_BY }).notNull(),
    status: text("status", { enum: FACT_STATUSES }).notNull().default("active"),
    /** Bumped on every change; writes must match the version they read. */
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("memory_facts_uq").on(t.weddingId, t.scope, t.key),
    check("memory_facts_set_by_ck", oneOf("set_by", FACT_SET_BY)),
    check("memory_facts_status_ck", oneOf("status", FACT_STATUSES)),
    check("memory_facts_json_ck", sql`json_valid(value_json) AND length(value_json) <= 8000`),
  ],
);

/** Every change to a fact, by the AI, an admin or the user. */
export const memoryFactChanges = sqliteTable(
  "memory_fact_changes",
  {
    id: id(),
    factId: text("fact_id")
      .notNull()
      .references(() => memoryFacts.id, { onDelete: "cascade" }),
    weddingId: text("wedding_id")
      .notNull()
      .references(() => weddings.id, { onDelete: "cascade" }),
    oldValueJson: text("old_value_json"),
    newValueJson: text("new_value_json"),
    oldStatus: text("old_status"),
    newStatus: text("new_status"),
    actorType: text("actor_type", { enum: FACT_SET_BY }).notNull(),
    actorId: text("actor_id"),
    sourceMsgId: text("source_msg_id"),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [index("memory_fact_changes_fact_idx").on(t.factId, t.id)],
);

/** Admin advice given to the AI, for one wedding or one vendor. */
export const aiNotes = sqliteTable(
  "ai_notes",
  {
    id: id(),
    weddingId: text("wedding_id").references(() => weddings.id, { onDelete: "cascade" }),
    vendorId: text("vendor_id").references(() => vendors.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    active: bool("active").notNull().default(true),
    authorId: text("author_id").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("ai_notes_wedding_idx").on(t.weddingId),
    index("ai_notes_vendor_idx").on(t.vendorId),
    check(
      "ai_notes_target_ck",
      sql`(wedding_id IS NOT NULL AND vendor_id IS NULL) OR (wedding_id IS NULL AND vendor_id IS NOT NULL)`,
    ),
    check("ai_notes_len_ck", sql`length(text) BETWEEN 1 AND 1000`),
  ],
);

/** Internal staff notes. ADMIN-ONLY, never sent to the AI or the user. */
export const adminNotes = sqliteTable(
  "admin_notes",
  {
    id: id(),
    weddingId: text("wedding_id")
      .notNull()
      .references(() => weddings.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    authorId: text("author_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("admin_notes_wedding_idx").on(t.weddingId, t.id)],
);

// =====================================================================
// Vendors, leads, quotes, meetings
// =====================================================================

export const vendors = sqliteTable(
  "vendors",
  {
    id: id(),
    serviceId: text("service_id")
      .notNull()
      .references(() => services.id),
    name: text("name").notNull(),
    area: text("area"),
    about: text("about"),
    /** ADMIN-ONLY. */
    phone: text("phone"),
    /** ADMIN-ONLY. */
    priceNotes: text("price_notes"),
    /** Families see this on the vendor card in chat, e.g. "₹40,000 to ₹1.5 lakh". A rough guide, set by admin. */
    budgetRange: text("budget_range"),
    /** ADMIN-ONLY. Has Vivaha talked to this vendor yet? */
    partnerStatus: text("partner_status", { enum: VENDOR_PARTNER_STATUSES }).notNull().default("partner"),
    /** ADMIN-ONLY. Source, Google rating, website, address. */
    adminNotes: text("admin_notes"),
    isDemo: bool("is_demo").notNull().default(false),
    active: bool("active").notNull().default(true),
    ratingAvg: real("rating_avg"),
    ratingCount: integer("rating_count").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("vendors_service_idx").on(t.serviceId, t.active),
    check("vendors_partner_status_ck", oneOf("partner_status", VENDOR_PARTNER_STATUSES)),
  ],
);

export const images = sqliteTable(
  "images",
  {
    id: id(),
    r2Key: text("r2_key").notNull().unique(),
    serviceId: text("service_id").references(() => services.id),
    vendorId: text("vendor_id").references(() => vendors.id, { onDelete: "set null" }),
    caption: text("caption"),
    tags: text("tags"),
    isDemo: bool("is_demo").notNull().default(false),
    license: text("license"),
    width: integer("width"),
    height: integer("height"),
    createdAt: createdAt(),
  },
  (t) => [
    index("images_service_idx").on(t.serviceId),
    index("images_vendor_idx").on(t.vendorId),
  ],
);

export const leads = sqliteTable(
  "leads",
  {
    id: id(),
    weddingId: text("wedding_id")
      .notNull()
      .references(() => weddings.id, { onDelete: "cascade" }),
    serviceId: text("service_id")
      .notNull()
      .references(() => services.id),
    vendorId: text("vendor_id")
      .notNull()
      .references(() => vendors.id),
    /** A lead cannot exist without the user's yes. */
    consentAt: ts("consent_at").notNull(),
    /** The message where the user said yes: proof of consent. */
    consentMsgId: text("consent_msg_id"),
    status: text("status", { enum: LEAD_STATUSES }).notNull().default("new"),
    quoteDueAt: ts("quote_due_at"),
    nextCallAt: ts("next_call_at"),
    /** ADMIN-ONLY. */
    qualityScore: integer("quality_score"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("leads_wedding_vendor_uq").on(t.weddingId, t.vendorId),
    index("leads_status_idx").on(t.status, t.quoteDueAt),
    check("leads_status_ck", oneOf("status", LEAD_STATUSES)),
  ],
);

export const quotes = sqliteTable(
  "quotes",
  {
    id: id(),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    /** Plain-words summary the AI may use to compare quotes. */
    summary: text("summary").notNull(),
    /** ADMIN-ONLY. */
    amountNote: text("amount_note"),
    sharedOnWhatsappAt: ts("shared_on_whatsapp_at"),
    createdBy: text("created_by").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("quotes_lead_idx").on(t.leadId)],
);

export const meetings = sqliteTable(
  "meetings",
  {
    id: id(),
    weddingId: text("wedding_id")
      .notNull()
      .references(() => weddings.id, { onDelete: "cascade" }),
    leadId: text("lead_id").references(() => leads.id, { onDelete: "set null" }),
    /** YYYY-MM-DD */
    preferredDate: text("preferred_date").notNull(),
    slot: text("slot", { enum: MEETING_SLOTS }).notNull(),
    status: text("status", { enum: MEETING_STATUSES }).notNull().default("requested"),
    confirmedAt: ts("confirmed_at"),
    confirmedBy: text("confirmed_by"),
    staffNote: text("staff_note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("meetings_status_idx").on(t.status, t.preferredDate),
    index("meetings_wedding_idx").on(t.weddingId),
    check("meetings_slot_ck", oneOf("slot", MEETING_SLOTS)),
    check("meetings_status_ck", oneOf("status", MEETING_STATUSES)),
    check("meetings_date_ck", sql`preferred_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`),
  ],
);

export const vendorRatings = sqliteTable(
  "vendor_ratings",
  {
    id: id(),
    weddingId: text("wedding_id")
      .notNull()
      .references(() => weddings.id, { onDelete: "cascade" }),
    vendorId: text("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "cascade" }),
    stars: integer("stars").notNull(),
    comment: text("comment"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("vendor_ratings_uq").on(t.weddingId, t.vendorId),
    check("vendor_ratings_stars_ck", sql`stars BETWEEN 1 AND 5`),
  ],
);

// =====================================================================
// Plan, Learn, contacts
// =====================================================================

export const planTasks = sqliteTable(
  "plan_tasks",
  {
    id: id(),
    weddingId: text("wedding_id")
      .notNull()
      .references(() => weddings.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    /** YYYY-MM-DD */
    dueDate: text("due_date"),
    doneAt: ts("done_at"),
    source: text("source", { enum: PLAN_TASK_SOURCES }).notNull(),
    /** For auto/ritual tasks: which template made it, so regenerating never duplicates. */
    templateKey: text("template_key"),
    sort: integer("sort").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("plan_tasks_wedding_idx").on(t.weddingId, t.dueDate),
    uniqueIndex("plan_tasks_template_uq").on(t.weddingId, t.templateKey),
    check("plan_tasks_source_ck", oneOf("source", PLAN_TASK_SOURCES)),
  ],
);

export const learnArticles = sqliteTable("learn_articles", {
  id: id(),
  serviceId: text("service_id")
    .notNull()
    .unique()
    .references(() => services.id),
  title: text("title").notNull(),
  intro: text("intro").notNull(),
  priceRange: text("price_range"),
  stepsJson: text("steps_json").notNull().default("[]"),
  faqJson: text("faq_json").notNull().default("[]"),
  imageIdsJson: text("image_ids_json").notNull().default("[]"),
  published: bool("published").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const emergencyContacts = sqliteTable(
  "emergency_contacts",
  {
    id: id(),
    weddingId: text("wedding_id")
      .notNull()
      .references(() => weddings.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    relation: text("relation").notNull(),
    phone: text("phone").notNull(),
    sort: integer("sort").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("emergency_contacts_wedding_idx").on(t.weddingId)],
);

export const muhurthamDays = sqliteTable(
  "muhurtham_days",
  {
    /** YYYY-MM-DD */
    date: text("date").primaryKey(),
    kind: text("kind", { enum: MUHURTHAM_KINDS }).notNull(),
    note: text("note"),
  },
  (t) => [check("muhurtham_kind_ck", oneOf("kind", MUHURTHAM_KINDS))],
);

// =====================================================================
// Notifications and admin alerts
// =====================================================================

export const notifications = sqliteTable(
  "notifications",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    link: text("link"),
    readAt: ts("read_at"),
    /** When a Web Push was sent for it (null = not yet). */
    pushedAt: ts("pushed_at"),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.id), index("notifications_push_idx").on(t.pushedAt)],
);

export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("push_subscriptions_user_idx").on(t.userId)],
);

/** The admin Inbox. Anything that needs a person lands here. */
export const adminAlerts = sqliteTable(
  "admin_alerts",
  {
    id: id(),
    type: text("type", { enum: ALERT_TYPES }).notNull(),
    weddingId: text("wedding_id").references(() => weddings.id, { onDelete: "cascade" }),
    /** Id of the lead, meeting, fact, message or job this is about. */
    refId: text("ref_id"),
    detail: text("detail"),
    status: text("status", { enum: ALERT_STATUSES }).notNull().default("open"),
    doneAt: ts("done_at"),
    doneBy: text("done_by"),
    /** When admins were sent a push about it. */
    pushedAt: ts("pushed_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("admin_alerts_status_idx").on(t.status, t.id),
    index("admin_alerts_push_idx").on(t.pushedAt),
    check("admin_alerts_type_ck", oneOf("type", ALERT_TYPES)),
    check("admin_alerts_status_ck", oneOf("status", ALERT_STATUSES)),
  ],
);

// =====================================================================
// Abuse, audit, jobs
// =====================================================================

export const abuseEvents = sqliteTable(
  "abuse_events",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    rule: text("rule").notNull(),
    detail: text("detail"),
    createdAt: createdAt(),
  },
  (t) => [index("abuse_events_user_idx").on(t.userId, t.id)],
);

/** Fixed-window counters for rate limits (D1 instead of KV, to stay inside free write limits). */
export const rateCounters = sqliteTable(
  "rate_counters",
  {
    key: text("key").notNull(),
    windowStart: integer("window_start").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
);

/** Every admin write. Kept even if the actor is later removed. */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: id(),
    actorId: text("actor_id").notNull(),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id").notNull(),
    beforeJson: text("before_json"),
    afterJson: text("after_json"),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_log_entity_idx").on(t.entity, t.entityId),
    index("audit_log_actor_idx").on(t.actorId, t.id),
  ],
);

export const jobRuns = sqliteTable(
  "job_runs",
  {
    id: id(),
    job: text("job").notNull(),
    startedAt: ts("started_at").notNull(),
    finishedAt: ts("finished_at"),
    status: text("status", { enum: JOB_STATUSES }).notNull().default("running"),
    detail: text("detail"),
  },
  (t) => [
    index("job_runs_job_idx").on(t.job, t.id),
    check("job_runs_status_ck", oneOf("status", JOB_STATUSES)),
  ],
);
