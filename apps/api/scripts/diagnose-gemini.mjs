// Manual check: how fast does each Gemini model answer this key right now?
// Prints status and seconds only, never the key. Run by the "Diagnose AI" workflow.
const key = process.env.GEMINI_API_KEY;
if (!key) { console.log("No GEMINI_API_KEY"); process.exit(1); }
const models = ["gemini-3.6-flash", "gemini-3.5-flash", "gemini-3.6-flash-lite", "gemini-3.5-flash-lite", "gemini-2.5-flash", "gemini-2.5-flash-lite"];
const system = "You are Vivaha, a wedding planner for Thanjavur. " + "Vendor list line about a local vendor and its usual budget. ".repeat(150);
for (const model of models) {
  for (const level of [undefined, "low", "minimal"]) {
    if (level && !model.startsWith("gemini-3")) continue;
    const t = Date.now();
    let status = "?";
    let note = "";
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: "In one short line, what should we book first?" }] }],
          generationConfig: { maxOutputTokens: 600, ...(level ? { thinkingConfig: { thinkingLevel: level } } : {}) },
        }),
        signal: AbortSignal.timeout(45_000),
      });
      status = r.status;
      const b = await r.json().catch(() => ({}));
      note = b.error ? `${b.error.status}: ${String(b.error.message).slice(0, 120)}` : (b.candidates?.[0]?.finishReason ?? "");
    } catch (e) { status = e.name; }
    console.log(`${model} thinking=${level ?? "default"}: ${status} in ${((Date.now() - t) / 1000).toFixed(1)}s ${note}`);
  }
}
