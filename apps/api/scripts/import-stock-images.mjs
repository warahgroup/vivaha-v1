// Deploy step: put the free-licence example photos (seed/stock-images.json) on the Learn guides.
// For each photo not yet in the database: read its licence and author from Wikimedia Commons (again,
// live), skip it unless the licence is CC0 / public domain / CC BY / CC BY-SA, download a 1600px copy,
// upload it to Cloudinary, and add it to the images table and the service's Learn guide.
// Safe to run on every deploy: each photo is imported once (marker row in job_runs), so a photo the
// admin deletes, or takes off a guide, does not come back.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const m = /^cloudinary:\/\/([^:]+):([^@]+)@([\w-]+)$/.exec((process.env.CLOUDINARY_URL ?? "").trim());
if (!m) {
  console.log("No CLOUDINARY_URL: skipping example photos.");
  process.exit(0);
}
const [, apiKey, secret, cloud] = m;
const UA = "VivahaImageImport/1.0 (wedding planning app; one-time import of a few Commons images)";
const ALLOWED = /^(CC0( 1\.0)?|Public domain|CC BY(-SA)? [0-9.]+)$/i;
const sql = (s) => (s == null ? "NULL" : `'${String(s).replace(/'/g, "''")}'`);

function d1(command) {
  const out = execFileSync("pnpm", ["exec", "wrangler", "d1", "execute", "vivaha", "--remote", "--json", "--command", command], { encoding: "utf8" });
  return JSON.parse(out)[0].results;
}

const { images } = JSON.parse(readFileSync("seed/stock-images.json", "utf8"));
const have = new Set(d1("SELECT id FROM job_runs WHERE id LIKE 'stock:%'").map((r) => r.id.slice(6)));
const todo = images.filter((i) => !have.has(i.slug));
console.log(`${images.length} example photos listed, ${todo.length} to import.`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Wikimedia asks bots to go slowly: wait between calls and back off when told "too many requests". */
async function politeFetch(url) {
  for (let attempt = 0; attempt < 5; attempt++) {
    await sleep(attempt === 0 ? 1500 : 10_000 * attempt);
    const r = await fetch(url, { headers: { "user-agent": UA } });
    if (r.status !== 429 && r.status !== 503) return r;
    console.log(`  Wikimedia busy (${r.status}), waiting...`);
  }
  throw new Error("Wikimedia kept saying too many requests");
}

const added = [];
for (const it of todo) {
  try {
    const api = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent("File:" + it.title)}&prop=imageinfo&iiprop=url|size|extmetadata&iiextmetadatafilter=LicenseShortName|Artist&iiurlwidth=1600&format=json`;
    const meta = await politeFetch(api);
    if (!meta.ok) throw new Error(`Commons ${meta.status}`);
    const page = Object.values((await meta.json()).query.pages)[0];
    const info = page?.imageinfo?.[0];
    if (!info) throw new Error("not found on Commons");
    const licence = info.extmetadata?.LicenseShortName?.value ?? "";
    if (!ALLOWED.test(licence)) throw new Error(`licence not allowed: ${licence || "unknown"}`);
    const author = (info.extmetadata?.Artist?.value ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 80) || "Unknown";
    const img = await politeFetch(info.thumburl ?? info.url);
    if (!img.ok) throw new Error(`download ${img.status}`);
    const bytes = new Uint8Array(await img.arrayBuffer());
    const ts = String(Math.floor(Date.now() / 1000));
    const params = { folder: "vivaha", public_id: `stock-${it.slug}`, timestamp: ts };
    const signature = createHash("sha1").update(Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join("&") + secret).digest("hex");
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: img.headers.get("content-type") ?? "image/jpeg" }));
    for (const [k, v] of Object.entries(params)) form.append(k, v);
    form.append("api_key", apiKey);
    form.append("signature", signature);
    const up = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: "POST", body: form });
    const res = await up.json();
    if (!up.ok) throw new Error(`Cloudinary: ${res.error?.message ?? up.status}`);
    const credit = `${author}, ${licence}, Wikimedia Commons`.slice(0, 200);
    added.push({ ...it, key: `cld:${res.public_id}`, credit, w: res.width, h: res.height });
    console.log(`ok   ${it.slug} (${licence})`);
  } catch (e) {
    console.log(`skip ${it.slug}: ${e.message}`);
  }
}

if (added.length) {
  const now = Date.now();
  const lines = added.flatMap((a) => [
    `INSERT OR IGNORE INTO job_runs (id, job, started_at, finished_at, status, detail) VALUES (${sql("stock:" + a.slug)}, 'stock_image', ${now}, ${now}, 'ok', ${sql(a.title)});`,
    `INSERT OR IGNORE INTO images (id, r2_key, service_id, caption, tags, license, is_demo, width, height) SELECT ${sql("stk_" + a.slug)}, ${sql(a.key)}, id, ${sql(a.caption)}, 'example', ${sql(a.credit)}, 0, ${a.w ?? "NULL"}, ${a.h ?? "NULL"} FROM services WHERE slug = ${sql(a.service)};`,
  ]);
  writeFileSync("/tmp/stock.sql", lines.join("\n") + "\n");
  execFileSync("pnpm", ["exec", "wrangler", "d1", "execute", "vivaha", "--remote", "--file", "/tmp/stock.sql"], { stdio: "inherit" });
}

// Put the photos imported in this run on their service's Learn guide (keeps any photos admin added).
const guides = added.length ? d1("SELECT a.id, s.slug, a.image_ids_json FROM learn_articles a JOIN services s ON s.id = a.service_id") : [];
const updates = [];
for (const g of guides) {
  const now = JSON.parse(g.image_ids_json || "[]");
  const want = added.filter((a) => a.service === g.slug).map((a) => "stk_" + a.slug).filter((id) => !now.includes(id));
  if (want.length) updates.push(`UPDATE learn_articles SET image_ids_json = ${sql(JSON.stringify([...now, ...want]))} WHERE id = ${sql(g.id)};`);
}
if (updates.length) {
  writeFileSync("/tmp/stock-guides.sql", updates.join("\n") + "\n");
  execFileSync("pnpm", ["exec", "wrangler", "d1", "execute", "vivaha", "--remote", "--file", "/tmp/stock-guides.sql"], { stdio: "inherit" });
}
console.log(`Imported ${added.length} photos; updated ${updates.length} Learn guides.`);
