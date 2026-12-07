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
  const cleaned = text.replace(/\[v(\d{1,3})\]/gi, (_, n: string) => {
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
