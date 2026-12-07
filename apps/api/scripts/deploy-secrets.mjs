// Used by the deploy workflow. Prints a JSON object of secrets for `wrangler secret bulk`:
// - secrets given as GitHub secrets are always (re)sent;
// - secrets the app can make itself (auth secret, push keys) are made once, only if Cloudflare has none yet.
// Nothing is printed to the log except names.
import { readFileSync, writeFileSync } from "node:fs";
import { webcrypto as crypto } from "node:crypto";

const existing = new Set(JSON.parse(readFileSync(process.argv[2], "utf8") || "[]").map((s) => s.name));
const siteUrl = process.argv[3];
const out = {};

const FROM_GITHUB = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "BOOTSTRAP_ADMIN_EMAIL", "TURNSTILE_SECRET", "GEMINI_API_KEY", "GROQ_API_KEY", "BACKUP_WEBHOOK_SECRET", "DEMO_PASSCODE", "CLOUDINARY_URL"];
for (const k of FROM_GITHUB) if (process.env[k]) out[k] = process.env[k];

const b64url = (buf) => Buffer.from(buf).toString("base64url");
if (!existing.has("BETTER_AUTH_SECRET")) out.BETTER_AUTH_SECRET = b64url(crypto.getRandomValues(new Uint8Array(32)));
if (!existing.has("VAPID_PRIVATE_KEY")) {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  out.VAPID_PUBLIC_KEY = b64url(await crypto.subtle.exportKey("raw", kp.publicKey));
  out.VAPID_PRIVATE_KEY = (await crypto.subtle.exportKey("jwk", kp.privateKey)).d;
  out.VAPID_SUBJECT = siteUrl;
}

writeFileSync(process.argv[4], JSON.stringify(out));
console.log("Secrets to set:", Object.keys(out).join(", ") || "none");
