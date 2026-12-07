// Deploy check: upload a 1x1 test image to Cloudinary with a signed request, then delete it.
// Prints only success or Cloudinary's error message, never the key.
import { createHash } from "node:crypto";
const m = /^cloudinary:\/\/([^:]+):([^@]+)@([\w-]+)$/.exec((process.env.CLOUDINARY_URL ?? "").trim());
if (!m) { console.log("CLOUDINARY_URL not set or not in cloudinary://key:secret@cloud form"); process.exit(process.env.CLOUDINARY_URL ? 1 : 0); }
const [, key, secret, cloud] = m;
const sign = (p) => createHash("sha1").update(Object.keys(p).sort().map((k) => `${k}=${p[k]}`).join("&") + secret).digest("hex");
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const ts = String(Math.floor(Date.now() / 1000));
const up = { folder: "vivaha-check", public_id: `check-${ts}`, timestamp: ts };
const f = new FormData();
f.append("file", png);
for (const [k, v] of Object.entries(up)) f.append(k, v);
f.append("api_key", key); f.append("signature", sign(up));
const r = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: "POST", body: f });
const j = await r.json();
if (!r.ok) { console.log("Cloudinary upload FAILED:", j.error?.message ?? r.status); process.exit(1); }
console.log("Cloudinary upload OK");
const del = { public_id: j.public_id, timestamp: ts };
const d = new FormData();
for (const [k, v] of Object.entries(del)) d.append(k, v);
d.append("api_key", key); d.append("signature", sign(del));
const dr = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/destroy`, { method: "POST", body: d });
console.log("Cloudinary delete:", (await dr.json()).result);
