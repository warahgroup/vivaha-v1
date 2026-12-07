// Deploy step: if GROQ_API_KEY is set, prove the chosen Groq model answers a Thanglish question.
// A failure is only a warning: chat then falls back to Gemini. The key is never printed.
const key = process.env.GROQ_API_KEY;
const model = process.env.GROQ_MODEL;
if (!key) { console.log("No GROQ_API_KEY: chat uses Gemini."); process.exit(0); }
const t = Date.now();
try {
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      max_completion_tokens: 300,
      ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
      messages: [{ role: "system", content: "You are a Thanjavur wedding planner. Reply in the user's style, one line." }, { role: "user", content: "Mahal first ah catering first ah?" }],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const b = await r.json().catch(() => ({}));
  const s = ((Date.now() - t) / 1000).toFixed(1);
  if (r.ok) console.log(`Groq ${model} answered in ${s}s: ${String(b.choices?.[0]?.message?.content).slice(0, 200)}`);
  else console.log(`::warning::Groq ${model} failed (${r.status} ${b.error?.message ?? ""}). Chat will use Gemini.`);
} catch (e) {
  console.log(`::warning::Groq check failed (${e.name}). Chat will use Gemini.`);
}
