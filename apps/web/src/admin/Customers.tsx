import { useState } from "react";
import { Link, useParams } from "react-router";
import { FACT_DEFINITIONS, SERVICE_STATUSES, SERVICE_STATUS_LABELS } from "@vivaha/shared";
import { api, get, patch, post } from "../api";
import { formatDate, formatWhen, useLoad } from "../hooks";
import { ErrorBox, Loading, PageHead } from "../ui";

type Row = {
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  status: string;
  role: string;
  lastActiveAt: string | null;
  leadQualityScore: number | null;
  weddingDate: string | null;
  daysLeft: number | null;
  confirmed: number;
};

export function Customers() {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const { data, error, reload } = useLoad<{ customers: Row[] }>(`/api/admin/customers?q=${encodeURIComponent(search)}`);
  return (
    <div className="page">
      <PageHead title="Customers" what="Everyone who logged in, newest first. Search by name, email, phone or wedding date (e.g. 2027-02)." />
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q);
        }}
      >
        <input type="search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1 }} />
        <button className="btn">Search</button>
      </form>
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading />
      ) : (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Phone</th>
                <th>Wedding</th>
                <th>Booked</th>
                <th>Lead score</th>
                <th>Last active</th>
              </tr>
            </thead>
            <tbody>
              {data.customers.map((c) => (
                <tr key={c.userId}>
                  <td>
                    <Link to={`/admin/customers/${c.userId}`}>{c.name}</Link>
                    <br />
                    <span className="small muted">{c.email}</span>{" "}
                    {c.status === "blocked" && <span className="pill red">Blocked</span>}
                    {c.role === "admin" && <span className="pill">Admin</span>}
                  </td>
                  <td>{c.phone ?? "-"}</td>
                  <td>
                    {c.weddingDate ? formatDate(c.weddingDate) : "-"}
                    {c.daysLeft !== null && <div className="small muted">{c.daysLeft} days</div>}
                  </td>
                  <td>{c.confirmed}</td>
                  <td>{c.leadQualityScore ?? "-"}</td>
                  <td className="small">{formatWhen(c.lastActiveAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="small muted">Lead score is a rough guide for who to call first (activity, consistency, spam signals). It is never shown to users.</p>
    </div>
  );
}

type Fact = { id: string; scope: string; key: string; value: unknown; setBy: string; status: string; version: number; updatedAt: string };
type Detail = {
  user: { id: string; name: string; email: string; phone: string | null; role: string; status: string; blockedReason: string | null; chatPausedUntil: string | null; consentAt: string | null; leadQualityScore: number | null; createdAt: string };
  wedding: { id: string; brideName: string | null; groomName: string | null; weddingDate: string | null; venueText: string | null; guestCount: number | null; budgetBand: string | null; archivedAt: string | null } | null;
  services?: { slug: string; name: string; status: string }[];
  chats?: { id: string; chatKey: string; lastMessageAt: string | null; summaryText: string | null; messageCount: number }[];
  facts?: Fact[];
  aiNotes?: { id: string; text: string; active: boolean; createdAt: string }[];
  notes?: { id: string; text: string; createdAt: string }[];
};

export function CustomerDetail() {
  const { userId = "" } = useParams();
  const { data, error, reload } = useLoad<Detail>(`/api/admin/customers/${userId}`);
  const [msg, setMsg] = useState<string | null>(null);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setMsg(null);
    try {
      await fn();
      setMsg(ok);
      void reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  if (error) return <div className="page"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="page"><Loading /></div>;
  const u = data.user;
  const w = data.wedding;

  return (
    <div className="page">
      <PageHead title={u.name} back={{ to: "/admin/customers", label: "Customers" }} />
      {msg && <div className="notice">{msg}</div>}

      <div className="card">
        <h2>Account</h2>
        <p>
          {u.email} · {u.phone ?? "no phone"}
          <br />
          <span className="small muted">
            Joined {formatWhen(u.createdAt)} · consent {u.consentAt ? formatWhen(u.consentAt) : "not given"} · lead score {u.leadQualityScore ?? "-"}
          </span>
        </p>
        {u.chatPausedUntil && new Date(u.chatPausedUntil) > new Date() && <div className="notice">Chat paused until {formatWhen(u.chatPausedUntil)}</div>}
        {u.status === "blocked" ? (
          <>
            <div className="error">Blocked: {u.blockedReason}</div>
            <button className="btn secondary" onClick={() => act(() => post(`/api/admin/users/${u.id}/unblock`), "Unblocked.")}>
              Unblock
            </button>
          </>
        ) : (
          <button
            className="btn secondary"
            onClick={() => {
              const reason = window.prompt("Why block this user? (The AI will stop replying to them.)");
              if (reason) void act(() => post(`/api/admin/users/${u.id}/block`, { reason }), "Blocked.");
            }}
          >
            Block user
          </button>
        )}
        <div className="row">
          <span className="small">Role: {u.role}</span>
          <button
            className="linklike small"
            onClick={() => {
              const role = u.role === "admin" ? "user" : "admin";
              if (window.confirm(`Make ${u.name} ${role === "admin" ? "an admin" : "a normal user"}?`))
                void act(() => patch(`/api/admin/users/${u.id}/role`, { role }), "Role changed.");
            }}
          >
            {u.role === "admin" ? "Remove admin" : "Make admin"}
          </button>
          <button
            className="linklike small"
            style={{ color: "var(--danger)" }}
            onClick={() => {
              const confirmEmail = window.prompt(`Delete ${u.name} and all their data now? Type their email to confirm.`);
              if (confirmEmail) void act(() => post(`/api/admin/users/${u.id}/delete`, { confirmEmail }), "Deleted.");
            }}
          >
            Delete user now
          </button>
        </div>
      </div>

      {!w ? (
        <p className="muted">No wedding yet (has not finished the start screen).</p>
      ) : (
        <>
          <div className="card">
            <h2>Wedding</h2>
            <p>
              {[w.brideName, w.groomName].filter(Boolean).join(" & ") || "Names not given"} · {w.weddingDate ? formatDate(w.weddingDate) : "no date"} ·{" "}
              {w.venueText ?? "no venue"} · {w.guestCount ?? "?"} guests · budget {w.budgetBand ?? "?"}
            </p>
            {w.archivedAt && <div className="notice">Archived {formatWhen(w.archivedAt)}</div>}
            <button
              className="linklike small"
              style={{ alignSelf: "flex-start" }}
              onClick={() => act(() => post(`/api/admin/weddings/${w.id}/archive`, { archived: !w.archivedAt }), w.archivedAt ? "Unarchived." : "Archived.")}
            >
              {w.archivedAt ? "Unarchive" : "Archive wedding (after the wedding)"}
            </button>
          </div>

          <div className="card">
            <h2>Service status</h2>
            <p className="small muted">Changing a status sends the family a notification.</p>
            {data.services!.map((s) => (
              <div key={s.slug} className="row between">
                <span>{s.name}</span>
                <select
                  value={s.status}
                  style={{ width: "auto" }}
                  onChange={(e) => act(() => patch(`/api/admin/weddings/${w.id}/services/${s.slug}`, { status: e.target.value }), `${s.name} updated.`)}
                >
                  {SERVICE_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {SERVICE_STATUS_LABELS[st].label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <ChatsBlock chats={data.chats!} />
          <FactsBlock weddingId={w.id} facts={data.facts!} act={act} />

          <div className="card">
            <h2>Instructions for the AI</h2>
            <p className="small muted">The AI reads active notes for this family on every reply, e.g. “Wants short answers”.</p>
            {data.aiNotes!.map((n) => (
              <div key={n.id} className="row between">
                <span style={n.active ? {} : { textDecoration: "line-through", color: "var(--muted)" }}>{n.text}</span>
                <button className="linklike small" onClick={() => act(() => patch(`/api/admin/ai-notes/${n.id}`, { active: !n.active }), "Saved.")}>
                  {n.active ? "Turn off" : "Turn on"}
                </button>
              </div>
            ))}
            <NoteForm label="Add AI instruction" onSave={(text) => act(() => post(`/api/admin/weddings/${w.id}/ai-notes`, { text }), "AI note added.")} />
          </div>

          <div className="card">
            <h2>Staff notes</h2>
            <p className="small muted">Only staff see these. The AI does not.</p>
            {data.notes!.map((n) => (
              <div key={n.id}>
                {n.text} <span className="small muted">· {formatWhen(n.createdAt)}</span>
              </div>
            ))}
            <NoteForm label="Add staff note" onSave={(text) => act(() => post(`/api/admin/weddings/${w.id}/notes`, { text }), "Note added.")} />
          </div>
        </>
      )}
    </div>
  );
}

function NoteForm({ label, onSave }: { label: string; onSave: (text: string) => void }) {
  const [t, setT] = useState("");
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        if (t.trim()) onSave(t.trim());
        setT("");
      }}
    >
      <input type="text" placeholder={label} value={t} maxLength={1000} onChange={(e) => setT(e.target.value)} style={{ flex: 1 }} />
      <button className="btn small">Add</button>
    </form>
  );
}

type Msg = { id: string; role: string; text: string; aiStatus: string; extractStatus: string; createdAt: string };

function ChatsBlock({ chats }: { chats: NonNullable<Detail["chats"]> }) {
  const [open, setOpen] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  async function show(id: string) {
    if (open === id) return setOpen(null);
    setOpen(id);
    setMsgs([]);
    let after = "";
    const all: Msg[] = [];
    for (let i = 0; i < 20; i++) {
      const r = await get<{ messages: Msg[]; hasMore: boolean }>(`/api/admin/chats/${id}/messages${after ? `?after=${after}` : ""}`);
      all.push(...r.messages);
      if (!r.hasMore || !r.messages.length) break;
      after = r.messages[r.messages.length - 1]!.id;
    }
    setMsgs(all);
  }
  return (
    <div className="card">
      <h2>Chats</h2>
      {chats.length === 0 && <p className="muted">No chats yet.</p>}
      {chats.map((c) => (
        <div key={c.id} className="stack">
          <button className="linklike" style={{ alignSelf: "flex-start" }} onClick={() => show(c.id)}>
            {c.chatKey} ({c.messageCount} messages) {open === c.id ? "▲" : "▼"}
          </button>
          {open === c.id && (
            <div className="stack" style={{ background: "var(--ivory)", padding: 8, borderRadius: 10 }}>
              {c.summaryText && (
                <div className="notice small">
                  <b>Summary of older messages:</b> {c.summaryText}
                </div>
              )}
              {msgs.map((m) => (
                <div key={m.id} className={`bubble ${m.role === "user" ? "user" : "assistant"}`} style={{ maxWidth: "95%" }}>
                  {m.text}
                  <div className="meta">
                    {formatWhen(m.createdAt)}
                    {m.role === "user" && ` · AI: ${m.aiStatus} · memory: ${m.extractStatus}`}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function FactsBlock({ weddingId, facts, act }: { weddingId: string; facts: Fact[]; act: (fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [val, setVal] = useState("");
  const [history, setHistory] = useState<{ id: string; rows: unknown[] } | null>(null);
  const [newScope, setNewScope] = useState("wedding");
  const [newKey, setNewKey] = useState("");
  const [newVal, setNewVal] = useState("");

  function parse(s: string): unknown {
    try {
      return JSON.parse(s);
    } catch {
      return s;
    }
  }

  return (
    <div className="card">
      <h2>Memory (what the AI knows)</h2>
      <p className="small muted">
        Values are JSON: text in quotes, lists in [ ]. Your changes are locked: the AI can never overwrite them. Blocked facts are hidden from the AI.
      </p>
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Scope</th>
              <th>Fact</th>
              <th>Value</th>
              <th>Set by</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {facts.map((f) => (
              <tr key={f.id}>
                <td>{f.scope}</td>
                <td>
                  {(FACT_DEFINITIONS as Record<string, { label: string }>)[f.key]?.label ?? f.key}{" "}
                  {f.status !== "active" && <span className={`pill ${f.status === "flagged" ? "discussing" : "red"}`}>{f.status}</span>}
                </td>
                <td>
                  {editing === f.id ? (
                    <div className="stack">
                      <textarea value={val} onChange={(e) => setVal(e.target.value)} />
                      <div className="row">
                        <button
                          className="btn small"
                          onClick={() => act(() => patch(`/api/admin/facts/${f.id}`, { value: parse(val), status: "active" }), "Fact saved.").then(() => setEditing(null))}
                        >
                          Save
                        </button>
                        <button className="linklike small" onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <pre className="json">{JSON.stringify(f.value)}</pre>
                  )}
                </td>
                <td className="small">
                  {f.setBy}
                  <br />
                  {formatWhen(f.updatedAt)}
                </td>
                <td className="small">
                  <div className="stack" style={{ gap: 2 }}>
                    <button
                      className="linklike"
                      onClick={() => {
                        setEditing(f.id);
                        setVal(JSON.stringify(f.value));
                      }}
                    >
                      Edit
                    </button>
                    {f.status === "flagged" && (
                      <button className="linklike" onClick={() => act(() => patch(`/api/admin/facts/${f.id}`, { status: "active" }), "Marked as correct.")}>
                        Looks right
                      </button>
                    )}
                    <button className="linklike" onClick={() => act(() => patch(`/api/admin/facts/${f.id}`, { status: f.status === "blocked" ? "active" : "blocked" }), "Saved.")}>
                      {f.status === "blocked" ? "Unblock" : "Block"}
                    </button>
                    <button
                      className="linklike"
                      onClick={async () => setHistory({ id: f.id, rows: (await get<{ changes: unknown[] }>(`/api/admin/facts/${f.id}/history`)).changes })}
                    >
                      History
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {history && (
        <div className="stack">
          <div className="row between">
            <b>History</b>
            <button className="linklike small" onClick={() => setHistory(null)}>
              Close
            </button>
          </div>
          <pre className="json">{JSON.stringify(history.rows, null, 1)}</pre>
        </div>
      )}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void act(() => api(`/api/admin/weddings/${weddingId}/facts`, "POST", { scope: newScope, key: newKey, value: parse(newVal) }), "Fact added.");
        }}
      >
        <b>Add or replace a fact</b>
        <div className="grid2">
          <label className="field">
            Scope <span className="hint">wedding, or a service slug like decoration</span>
            <input type="text" value={newScope} onChange={(e) => setNewScope(e.target.value)} />
          </label>
          <label className="field">
            Fact
            <select value={newKey} onChange={(e) => setNewKey(e.target.value)}>
              <option value="">Choose…</option>
              {Object.entries(FACT_DEFINITIONS).map(([k, d]) => (
                <option key={k} value={k}>
                  {(d as { label: string }).label} ({k})
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          Value (JSON)
          <input type="text" placeholder='e.g. "Grand Mahal" or ["red roses"]' value={newVal} onChange={(e) => setNewVal(e.target.value)} />
        </label>
        <button className="btn small" disabled={!newKey || !newVal}>
          Save fact
        </button>
      </form>
    </div>
  );
}
