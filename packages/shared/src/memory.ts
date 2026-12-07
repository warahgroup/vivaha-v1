import { z } from "zod";
import { BUDGET_BANDS, CORE_SERVICES } from "./enums";

/**
 * Memory fact whitelist.
 *
 * The AI extractor may only write the keys below. Anything else it returns is
 * dropped and logged. Each key says where it may live:
 *   - "wedding": shared wedding memory (scope = "wedding")
 *   - "service": a service chat's own memory (scope = a service slug)
 * and a zod schema that its value must pass, including length limits, so a
 * confused or manipulated model cannot write junk or huge blobs into memory.
 */

const shortText = (max: number) => z.string().trim().min(1).max(max);
/** Lists may be empty: "no longer likes any sample" is a real fact. */
const textList = (itemMax: number, maxItems = 20) => z.array(shortText(itemMax)).max(maxItems);

const budget = z
  .object({
    band: z.enum(BUDGET_BANDS).optional(),
    amountInr: z.number().int().positive().max(1_000_000_000).optional(),
    note: shortText(160).optional(),
  })
  .strict()
  .refine((b) => b.band !== undefined || b.amountInr !== undefined || b.note !== undefined, {
    message: "budget needs at least one of band, amountInr, note",
  });

/** YYYY-MM-DD, or YYYY-MM when only the month is known. */
const weddingDate = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/, "use YYYY-MM-DD or YYYY-MM");

type Where = "wedding" | "service";

interface FactDef {
  where: Where;
  label: string;
  schema: z.ZodType;
  /** Restrict a service-scoped key to certain services. */
  services?: readonly string[];
}

export const FACT_DEFINITIONS = {
  // Shared wedding memory
  wedding_date: { where: "wedding", label: "Wedding date", schema: weddingDate },
  venue: { where: "wedding", label: "Venue", schema: shortText(160) },
  guest_count: { where: "wedding", label: "Guest count", schema: z.number().int().min(1).max(20000) },
  budget: { where: "wedding", label: "Overall budget", schema: budget },
  bride_name: { where: "wedding", label: "Bride's name", schema: shortText(80) },
  groom_name: { where: "wedding", label: "Groom's name", schema: shortText(80) },
  family_side: {
    where: "wedding",
    label: "Planning for",
    schema: z.enum(["bride", "groom", "both", "other"]),
  },
  contact_consent: {
    where: "wedding",
    label: "OK to share contact with vendors",
    schema: z.boolean(),
  },
  reply_language: {
    where: "wedding",
    label: "Reply language",
    schema: z.enum(["english", "thanglish", "tamil_script"]),
  },
  wedding_decisions: { where: "wedding", label: "Decisions made", schema: textList(200) },
  wedding_open_questions: { where: "wedding", label: "Still to decide", schema: textList(200) },

  // Per-service memory
  service_budget: { where: "service", label: "Budget for this service", schema: budget },
  style_preferences: { where: "service", label: "Style likes", schema: textList(160) },
  liked_samples: { where: "service", label: "Samples you liked", schema: textList(120) },
  disliked_samples: { where: "service", label: "Samples you did not like", schema: textList(120) },
  preferred_vendors: { where: "service", label: "Vendors you liked", schema: textList(64, 10) },
  rejected_vendors: { where: "service", label: "Vendors you said no to", schema: textList(64, 10) },
  decisions: { where: "service", label: "Decisions made", schema: textList(200) },
  open_questions: { where: "service", label: "Still to decide", schema: textList(200) },
  photography_style: {
    where: "service",
    label: "Photography style",
    schema: shortText(200),
    services: ["photography"],
  },
  food_preferences: {
    where: "service",
    label: "Food preferences",
    schema: shortText(300),
    services: ["catering"],
  },
} as const satisfies Record<string, FactDef>;

export type FactKey = keyof typeof FACT_DEFINITIONS;

/** Most items a list fact may hold. The extractor drops the oldest item to make room. */
export const LIST_MAX_ITEMS: Partial<Record<FactKey, number>> = {
  wedding_decisions: 20,
  wedding_open_questions: 20,
  style_preferences: 20,
  liked_samples: 20,
  disliked_samples: 20,
  preferred_vendors: 10,
  rejected_vendors: 10,
  decisions: 20,
  open_questions: 20,
};
export const FACT_KEYS = Object.keys(FACT_DEFINITIONS) as FactKey[];

export const WEDDING_SCOPE = "wedding" as const;
const CORE_SLUGS = new Set<string>(CORE_SERVICES.map((s) => s.slug));

/** Service slugs are lowercase words joined by underscores. Admin-added services follow the same rule. */
export const SERVICE_SLUG_RE = /^[a-z][a-z0-9_]{1,39}$/;

export type FactCheck =
  | { ok: true; key: FactKey; scope: string; value: unknown }
  | { ok: false; reason: string };

/**
 * Validate one fact proposed by the extractor (or typed by an admin).
 * Returns the parsed (trimmed, typed) value on success.
 */
export function checkFact(scope: string, key: string, value: unknown): FactCheck {
  if (!Object.hasOwn(FACT_DEFINITIONS, key)) return { ok: false, reason: `unknown key: ${key}` };
  const def: FactDef = FACT_DEFINITIONS[key as FactKey];

  if (def.where === "wedding" && scope !== WEDDING_SCOPE) {
    return { ok: false, reason: `${key} belongs to the wedding scope` };
  }
  if (def.where === "service") {
    if (scope === WEDDING_SCOPE || !SERVICE_SLUG_RE.test(scope)) {
      return { ok: false, reason: `${key} needs a service scope` };
    }
    if (def.services && !def.services.includes(scope)) {
      return { ok: false, reason: `${key} is only for ${def.services.join(", ")}` };
    }
  }

  const parsed = def.schema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, reason: `${key}: ${parsed.error.issues[0]?.message ?? "invalid"}` };
  }
  return { ok: true, key: key as FactKey, scope, value: parsed.data };
}

export function isCoreService(slug: string): boolean {
  return CORE_SLUGS.has(slug);
}
