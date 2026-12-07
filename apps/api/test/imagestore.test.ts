import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { activeStore, cloudinaryConfig, cloudinaryUrl, deleteImage, putImage, setImageFetchForTests } from "../src/lib/imagestore";
import type { Env } from "../src/env";

const CLD = { ...env, IMAGES: undefined, CLOUDINARY_URL: "cloudinary://123456:s3cr3t@demo-cloud" } as Env;
afterEach(() => setImageFetchForTests(null));

describe("image storage", () => {
  it("prefers R2, falls back to Cloudinary, else none", () => {
    expect(activeStore(env as Env)).toBe("r2");
    expect(activeStore(CLD)).toBe("cloudinary");
    expect(activeStore({ ...CLD, CLOUDINARY_URL: undefined } as Env)).toBeNull();
    expect(cloudinaryConfig({ ...CLD, CLOUDINARY_URL: "nonsense" } as Env)).toBeNull();
  });

  it("uploads to Cloudinary with a correct server-side signature", async () => {
    const sent: { url: string; form: FormData }[] = [];
    setImageFetchForTests(async (url, init) => {
      sent.push({ url: String(url), form: init!.body as FormData });
      return Response.json({ public_id: "vivaha/IMG1" });
    });
    const key = await putImage(CLD, "IMG1", new Uint8Array([0xff, 0xd8, 0xff]), { ext: "jpg", type: "image/jpeg" });
    expect(key).toBe("cld:vivaha/IMG1");
    const f = sent[0]!.form;
    expect(sent[0]!.url).toBe("https://api.cloudinary.com/v1_1/demo-cloud/image/upload");
    expect(f.get("api_key")).toBe("123456");
    const ts = f.get("timestamp") as string;
    const expected = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(`folder=vivaha&public_id=IMG1&timestamp=${ts}s3cr3t`));
    expect(f.get("signature")).toBe([...new Uint8Array(expected)].map((b) => b.toString(16).padStart(2, "0")).join(""));
    expect(cloudinaryUrl(CLD, key)).toBe("https://res.cloudinary.com/demo-cloud/image/upload/f_auto,q_auto,c_limit,w_1600/vivaha/IMG1");
  });

  it("reports a Cloudinary failure and deletes by public id", async () => {
    setImageFetchForTests(async () => Response.json({ error: { message: "Invalid Signature" } }, { status: 401 }));
    await expect(putImage(CLD, "X", new Uint8Array([1]), { ext: "jpg", type: "image/jpeg" })).rejects.toThrow("Invalid Signature");
    const urls: string[] = [];
    setImageFetchForTests(async (url) => (urls.push(String(url)), Response.json({ result: "ok" })));
    await deleteImage(CLD, "cld:vivaha/IMG1");
    expect(urls).toEqual(["https://api.cloudinary.com/v1_1/demo-cloud/image/destroy"]);
  });

  it("matches Cloudinary's documented signature example", async () => {
    const d = await crypto.subtle.digest("SHA-1", new TextEncoder().encode("timestamp=1315060510abcd"));
    expect([...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("")).toBe("a21ad0f63beb4de2e5575204b79ab90bffb02c10");
  });
});
