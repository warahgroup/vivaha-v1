import { useState } from "react";
import { post } from "../api";
import { formatDate, useLoad } from "../hooks";
import { NeedsLogin } from "../layout";
import { ErrorBox, Loading, PageHead, Sheet } from "../ui";
import { formatBudget } from "@vivaha/shared/src/enums";

type Item = { id: string; label: string; value: unknown; flagged: boolean; updatedAt: string };
type Group = { scope: string; title: string; items: Item[] };

export function MyDetails() {
  return (
    <NeedsLogin reason="Log in to see what Vivaha remembers about your wedding.">
      <Inner />
    </NeedsLogin>
  );
}

/** Turn a stored value into plain words. */
function show(v: unknown): string {
  if (v === null || v === undefined) return "-";
  if (typeof v === "string") return /^\d{4}-\d{2}(-\d{2})?$/.test(v) ? formatDate(v) : v;
  if (typeof v === "number" || typeof v === "boolean") return String(v === true ? "Yes" : v === false ? "No" : v);
  if (Array.isArray(v)) return v.length ? v.map(show).join(", ") : "None yet";
  if (typeof v === "object") {
    const budget = formatBudget(v);
    if (budget) return budget;
    return Object.entries(v as Record<string, unknown>)
      .map(([k, x]) => `${k.replace(/_/g, " ")}: ${show(x)}`)
      .join("; ");
  }
  return String(v);
}

function Inner() {
  const { data, error, reload } = useLoad<{ groups: Group[] }>("/api/memory");
  const [wrong, setWrong] = useState<Item | null>(null);
  return (
    <div className="page">
      <PageHead
        title="My wedding details"
        what="This is what Vivaha remembers from your chats. If something is wrong, tap “This is wrong” and Vivaha staff will fix it."
      />
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading />
      ) : data.groups.length === 0 ? (
        <p className="muted">Nothing saved yet. Chat with Vivaha and details will appear here.</p>
      ) : (
        data.groups.map((g) => (
          <div key={g.scope} className="card">
            <h2>{g.title}</h2>
            {g.items.map((it) => (
              <div key={it.id} className="row between" style={{ alignItems: "flex-start" }}>
                <span style={{ flex: 1 }}>
                  <span className="small muted">{it.label}</span>
                  <br />
                  {show(it.value)}
                </span>
                {it.flagged ? (
                  <span className="pill discussing">Being checked</span>
                ) : (
                  <button className="linklike small" onClick={() => setWrong(it)}>
                    This is wrong
                  </button>
                )}
              </div>
            ))}
          </div>
        ))
      )}
      {wrong && <WrongSheet item={wrong} onClose={() => setWrong(null)} onDone={() => (setWrong(null), reload())} />}
    </div>
  );
}

function WrongSheet({ item, onClose, onDone }: { item: Item; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  async function send() {
    try {
      await post(`/api/memory/${item.id}/flag`, note.trim() ? { note: note.trim() } : {});
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  return (
    <Sheet title="Tell us what is wrong" onClose={onClose}>
      <p>
        <b>{item.label}</b>: {show(item.value)}
      </p>
      <p className="muted small">Vivaha will stop using this detail until staff checks it.</p>
      <label className="field">
        What is correct? <span className="hint">Optional</span>
        <textarea value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </label>
      <ErrorBox error={err} />
      <button className="btn" onClick={send}>
        Send to Vivaha staff
      </button>
    </Sheet>
  );
}
