// Manual check run by the "Diagnose AI" workflow: ask each model the same Thanglish and Tamil
// questions and print the replies and timings, so a person can judge language quality.
// Keys come from the environment and are never printed.
const SYSTEM = "You are Vivaha, a friendly wedding planner for Thanjavur, Tamil Nadu. Reply in the user's own style: English, Thanglish (Tamil in English letters) or Tamil script. Keep replies short (2-3 lines). Never promise prices.";
const QUESTIONS = [
  "Enga wedding March la, 400 guests. Mahal first book pannanuma illa catering first ah?",
  "எங்கள் திருமணத்திற்கு அலங்காரம் எவ்வளவு செலவாகும்? சிம்பிளா இருக்கணும்.",
  "Photographer venum, candid style, budget 50k kulla. Enna pannalam?",
];
const groq = (model) => async (q) => {
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify({ model, max_completion_tokens: 400, messages: [{ role: "system", content: SYSTEM }, { role: "user", content: q }] }),
    signal: AbortSignal.timeout(30_000),
  });
  const b = await r.json().catch(() => ({}));
  return r.ok ? b.choices?.[0]?.message?.content : `HTTP ${r.status} ${b.error?.message ?? ""}`;
};
const gemini = (model) => async (q) => {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [{ role: "user", parts: [{ text: q }] }], generationConfig: { maxOutputTokens: 400, thinkingConfig: { thinkingLevel: "low" } } }),
    signal: AbortSignal.timeout(30_000),
  });
  const b = await r.json().catch(() => ({}));
  return r.ok ? b.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") : `HTTP ${r.status}`;
};
const models = [];
if (process.env.GROQ_API_KEY) for (const m of ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "llama-3.1-8b-instant"]) models.push([`groq ${m}`, groq(m)]);
else console.log("No GROQ_API_KEY secret yet.");
if (process.env.GEMINI_API_KEY) models.push(["gemini-3.5-flash-lite", gemini("gemini-3.5-flash-lite")]);
for (const [name, ask] of models) {
  console.log(`\n===== ${name} =====`);
  for (const q of QUESTIONS) {
    const t = Date.now();
    let a;
    try { a = await ask(q); } catch (e) { a = e.name; }
    console.log(`Q: ${q}\nA (${((Date.now() - t) / 1000).toFixed(1)}s): ${String(a).trim()}\n`);
  }
}
