import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { images, services, vendors } from "../db/schema";

/** Most vendor cards under one reply. */
export const MAX_CARDS = 4;

/**
 * The AI marks vendors to show with tags like [v2] (numbers from its VENDORS list).
 * Turn them into vendor ids, and remove them from the text the family reads.
 * Unknown numbers are ignored, so the AI can never show a vendor that is not on the list.
 */
export function takeVendorTags(text: string, refs: readonly string[]): { text: string; vendorIds: string[] } {
  const ids: string[] = [];
  // "([v2])" or "**[v2]**" written inline: drop the brackets or bold marks with the tag.
  const cleaned = text.replace(/\s*\(\s*\[v(\d{1,3})\]\s*\)|\*\*\s*\[v(\d{1,3})\]\s*\*\*|\[v(\d{1,3})\]/gi, (_, a?: string, b?: string, c?: string) => {
    const n = a ?? b ?? c ?? "";
    const id = refs[Number(n) - 1];
    if (id && !ids.includes(id) && ids.length < MAX_CARDS) ids.push(id);
    return "";
  });
  const tidy = cleaned
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""))
    .filter((l, i, all) => !(l.trim() === "" && (all[i - 1] ?? "").trim() === ""))
    .join("\n")
    .replace(/^\s*[-•*]\s*$/gm, "")
    .trim();
  return { text: tidy || (ids.length ? "Here are some options:" : ""), vendorIds: ids };
}

export type VendorCard = {
  id: string;
  name: string;
  area: string | null;
  about: string | null;
  budgetRange: string | null;
  serviceSlug: string;
  serviceName: string;
  isDemo: boolean;
  images: { id: string; url: string; caption: string | null }[];
};

/** What a family may see about a vendor: never phone, price notes or admin notes. Only active vendors, and sample (demo) vendors only in preview mode. */
export async function loadVendorCards(db: Db, ids: string[], opts: { includeDemo?: boolean } = {}): Promise<Map<string, VendorCard>> {
  const unique = [...new Set(ids)].slice(0, 100);
  const out = new Map<string, VendorCard>();
  if (!unique.length) return out;
  const rows = await db
    .select({
      id: vendors.id,
      name: vendors.name,
      area: vendors.area,
      about: vendors.about,
      budgetRange: vendors.budgetRange,
      isDemo: vendors.isDemo,
      serviceSlug: services.slug,
      serviceName: services.name,
    })
    .from(vendors)
    .innerJoin(services, eq(services.id, vendors.serviceId))
    .where(and(inArray(vendors.id, unique), eq(vendors.active, true), opts.includeDemo ? undefined : eq(vendors.isDemo, false)));
  const imgs = rows.length
    ? await db
        .select({ id: images.id, vendorId: images.vendorId, caption: images.caption })
        .from(images)
        .where(inArray(images.vendorId, rows.map((r) => r.id)))
    : [];
  for (const r of rows) {
    out.set(r.id, {
      ...r,
      images: imgs.filter((i) => i.vendorId === r.id).slice(0, 6).map((i) => ({ id: i.id, url: `/api/images/${i.id}`, caption: i.caption })),
    });
  }
  return out;
}

/** Vendor ids stored on a message, safely parsed. */
export function messageVendorIds(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, MAX_CARDS) : [];
  } catch {
    return [];
  }
}

/**
 * Main chat only: the AI ends a reply with [switch:decoration] when it asks whether to move
 * to that service's chat. Keep only the last valid tag (a known service), normalised to the
 * end of the text so the app can show a "Yes, switch" button. Unknown slugs are dropped.
 */
export function takeSwitchTag(text: string, slugs: readonly string[]): string {
  let slug: string | null = null;
  const cleaned = text.replace(/\[switch:([a-z][a-z0-9_]{1,39})\]/gi, (_, s: string) => {
    if (slugs.includes(s.toLowerCase())) slug = s.toLowerCase();
    return "";
  }).trim();
  return slug ? `${cleaned}\n[switch:${slug}]` : cleaned;
}

/** Split a stored reply into the text the family reads and the service it offers to switch to. */
export function splitSwitchTag(text: string): { text: string; switchTo: string | null } {
  const m = /\n?\[switch:([a-z][a-z0-9_]{1,39})\]\s*$/.exec(text);
  return m ? { text: text.slice(0, m.index).trimEnd(), switchTo: m[1]! } : { text, switchTo: null };
}
