import type { Env } from "../env";

/**
 * Where sample photos live. R2 when it is turned on, otherwise Cloudinary's free plan
 * (secret CLOUDINARY_URL = cloudinary://<api_key>:<api_secret>@<cloud_name>).
 * Keys say where each photo is: "img/..." is R2, "cld:<public_id>" is Cloudinary, so old photos
 * keep working after switching.
 */
export type Store = "r2" | "cloudinary" | null;

interface Cld {
  cloud: string;
  key: string;
  secret: string;
}

export function cloudinaryConfig(env: Env): Cld | null {
  const m = /^cloudinary:\/\/([^:]+):([^@]+)@([\w-]+)$/.exec((env.CLOUDINARY_URL ?? "").trim());
  return m ? { key: m[1]!, secret: m[2]!, cloud: m[3]! } : null;
}

export function activeStore(env: Env): Store {
  if (env.IMAGES) return "r2";
  if (cloudinaryConfig(env)) return "cloudinary";
  return null;
}

let fetcher: typeof fetch = (...a) => fetch(...a);
/** Tests swap the network call. */
export function setImageFetchForTests(f: typeof fetch | null) {
  fetcher = f ?? ((...a) => fetch(...a));
}

async function sign(params: Record<string, string>, secret: string) {
  const s = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s + secret));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const FOLDER = "vivaha";

/** Save a checked image. Returns the key to store in the images table. */
export async function putImage(env: Env, id: string, bytes: Uint8Array, kind: { ext: string; type: string }): Promise<string> {
  if (env.IMAGES) {
    const key = `img/${id}.${kind.ext}`;
    await env.IMAGES.put(key, bytes, { httpMetadata: { contentType: kind.type } });
    return key;
  }
  const c = cloudinaryConfig(env);
  if (!c) throw new Error("No image storage configured");
  const params = { folder: FOLDER, public_id: id, timestamp: String(Math.floor(Date.now() / 1000)) };
  const form = new FormData();
  form.append("file", new Blob([bytes as Uint8Array<ArrayBuffer>], { type: kind.type }));
  for (const [k, v] of Object.entries(params)) form.append(k, v);
  form.append("api_key", c.key);
  form.append("signature", await sign(params, c.secret));
  const res = await fetcher(`https://api.cloudinary.com/v1_1/${c.cloud}/image/upload`, { method: "POST", body: form });
  const out = (await res.json().catch(() => ({}))) as { public_id?: string; error?: { message?: string } };
  if (!res.ok || !out.public_id) throw new Error(`Cloudinary upload failed: ${out.error?.message ?? res.status}`);
  return `cld:${out.public_id}`;
}

/** Remove the stored file. Failures are logged, never thrown: the database row is already gone. */
export async function deleteImage(env: Env, key: string) {
  try {
    if (key.startsWith("cld:")) {
      const c = cloudinaryConfig(env);
      if (!c) return;
      const params = { public_id: key.slice(4), timestamp: String(Math.floor(Date.now() / 1000)) };
      const form = new FormData();
      for (const [k, v] of Object.entries(params)) form.append(k, v);
      form.append("api_key", c.key);
      form.append("signature", await sign(params, c.secret));
      await fetcher(`https://api.cloudinary.com/v1_1/${c.cloud}/image/destroy`, { method: "POST", body: form });
    } else {
      await env.IMAGES?.delete(key);
    }
  } catch (e) {
    console.error(JSON.stringify({ at: "imagestore.delete", msg: (e as Error).message }));
  }
}

/** Cloudinary delivery URL, auto format and quality, at most 1600px wide. */
export function cloudinaryUrl(env: Env, key: string) {
  const c = cloudinaryConfig(env);
  return c ? `https://res.cloudinary.com/${c.cloud}/image/upload/f_auto,q_auto,c_limit,w_1600/${key.slice(4)}` : null;
}
