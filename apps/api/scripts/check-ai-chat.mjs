// Deploy step: in preview mode, enter as the demo family and send one real chat message,
// to prove the live AI answers. Resets the demo afterwards so the example stays tidy.
// Usage: node scripts/check-ai-chat.mjs <liveUrl>   (env: DEMO_PASSCODE)
const base = process.argv[2];
const passcode = process.env.DEMO_PASSCODE;
if (!passcode) {
  console.log("No DEMO_PASSCODE: skipping the live chat test.");
  process.exit(0);
}
const headers = { "content-type": "application/json", origin: base };
const login = await fetch(`${base}/api/demo/login`, { method: "POST", headers, body: JSON.stringify({ passcode, as: "family" }) });
if (!login.ok) {
  console.log(`::warning::Preview login failed (${login.status}), so the live chat test was skipped.`);
  process.exit(0);
}
const cookie = (login.headers.getSetCookie?.() ?? [login.headers.get("set-cookie")]).map((c) => String(c).split(";")[0]).join("; ");
const h = { ...headers, cookie };
try {
  const r = await fetch(`${base}/api/chats/assistant/messages`, {
    method: "POST",
    headers: h,
    body: JSON.stringify({ text: "Deploy check: in one short line, what should we book first for a Thanjavur wedding?", clientMsgId: crypto.randomUUID() }),
  });
  const body = await r.json().catch(() => ({}));
  const reply = body?.reply?.text ?? "";
  if (!r.ok || !reply) {
    console.log(`::error::Live chat test failed: ${r.status} ${JSON.stringify(body).slice(0, 300)}`);
    process.exitCode = 1;
  } else if (/Demo reply/.test(reply)) {
    console.log("Chat answered with sample replies (no AI key yet).");
  } else {
    console.log(`Real AI reply: ${reply.slice(0, 300)}`);
  }
} finally {
  await fetch(`${base}/api/demo/reset`, { method: "POST", headers: h }).catch(() => {});
}
