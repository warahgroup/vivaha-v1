import { useState } from "react";
import { Link } from "react-router";
import { del, patch, post } from "../api";
import { formatDate, useLoad } from "../hooks";
import { NeedsLogin } from "../layout";
import { ErrorBox, Loading, PageHead } from "../ui";

type Task = { id: string; title: string; dueDate: string | null; done: boolean; overdue: boolean; source: string; canDelete: boolean };
type PlanData = { needsDate: boolean; ritualsOn: boolean; tasks: Task[] };
type Meeting = { id: string; date: string; slotText: string; statusText: string; status: string };

export function Plan() {
  return (
    <NeedsLogin reason="Log in to see your wedding checklist.">
      <PlanInner />
    </NeedsLogin>
  );
}

function PlanInner() {
  const { data, error, reload, setData } = useLoad<PlanData>("/api/plan");
  const meetings = useLoad<{ meetings: Meeting[] }>("/api/meetings");
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);

  async function toggle(t: Task) {
    // Show the tick at once; undo if the server says no.
    setData((d) => d && { ...d, tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, done: !t.done } : x)) });
    try {
      await patch(`/api/plan/tasks/${t.id}`, { done: !t.done });
    } catch (e) {
      setErr((e as Error).message);
      void reload();
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await post("/api/plan/tasks", { title, dueDate: due || null });
      setTitle("");
      setDue("");
      void reload();
    } catch (e2) {
      setErr((e2 as Error).message);
    }
  }

  async function remove(t: Task) {
    if (!window.confirm(`Delete “${t.title}”?`)) return;
    await del(`/api/plan/tasks/${t.id}`).catch((e) => setErr((e as Error).message));
    void reload();
  }

  async function rituals(enabled: boolean) {
    await post("/api/plan/rituals", { enabled }).catch((e) => setErr((e as Error).message));
    void reload();
  }

  if (error) return <div className="page"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="page"><Loading /></div>;

  const open = data.tasks.filter((t) => !t.done);
  const done = data.tasks.filter((t) => t.done);

  return (
    <div className="page">
      <PageHead title="Wedding plan" what="Your checklist, made from your wedding date. Tick a task when it is done. You can add your own tasks too." />

      {data.needsDate && (
        <div className="card gold">
          <p>Add your wedding date and Vivaha will make a checklist with due dates for you.</p>
          <Link className="btn" to="/profile">
            📅 Add wedding date
          </Link>
        </div>
      )}

      <ErrorBox error={err} />

      {meetings.data && meetings.data.meetings.length > 0 && (
        <div className="card">
          <h2>Meetings</h2>
          {meetings.data.meetings.map((m) => (
            <div key={m.id} className="row between">
              <span>
                {formatDate(m.date)}, {m.slotText}
              </span>
              <span className="small muted">{m.statusText}</span>
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <h2>To do ({open.length})</h2>
        {open.length === 0 && <p className="muted">All done. 🎉</p>}
        {open.map((t) => (
          <div key={t.id} className="row between">
            <label className="check" style={{ flex: 1 }}>
              <input type="checkbox" checked={false} onChange={() => toggle(t)} />
              <span>
                {t.title}
                <br />
                <span className="small muted">
                  {t.dueDate ? `Due ${formatDate(t.dueDate)}` : "No due date"}
                  {t.source === "ritual" && " · Ritual"}
                </span>{" "}
                {t.overdue && <span className="pill red">Overdue</span>}
              </span>
            </label>
            {t.canDelete && (
              <button className="linklike small" onClick={() => remove(t)}>
                Delete
              </button>
            )}
          </div>
        ))}
      </div>

      <form className="card" onSubmit={add}>
        <h2>Add your own task</h2>
        <label className="field">
          Task
          <input type="text" placeholder="e.g. Buy silk saree" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field">
          Due date <span className="hint">Optional</span>
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
        <button className="btn" disabled={!title.trim()}>
          Add task
        </button>
      </form>

      <div className="card">
        <label className="check">
          <input type="checkbox" checked={data.ritualsOn} onChange={(e) => rituals(e.target.checked)} />
          <span>
            <b>Add Tamil ritual steps</b>
            <br />
            <span className="small muted">Adds steps like nichayathartham and muhurtham to your checklist.</span>
          </span>
        </label>
      </div>

      {done.length > 0 && (
        <div className="card">
          <button className="linklike" onClick={() => setShowDone(!showDone)}>
            {showDone ? "Hide" : "Show"} done tasks ({done.length})
          </button>
          {showDone &&
            done.map((t) => (
              <label key={t.id} className="check">
                <input type="checkbox" checked onChange={() => toggle(t)} />
                <span style={{ textDecoration: "line-through" }} className="muted">
                  {t.title}
                </span>
              </label>
            ))}
        </div>
      )}

      <FamilyLink />
    </div>
  );
}

function FamilyLink() {
  const [link, setLink] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function make() {
    const r = await post<{ path: string }>("/api/share", { enabled: true });
    setLink(window.location.origin + r.path);
    setMsg(null);
  }
  async function stop() {
    await post("/api/share", { enabled: false });
    setLink(null);
    setMsg("Family link turned off. Old links no longer work.");
  }

  return (
    <div className="card">
      <h2>Share with family</h2>
      <p className="muted">Family can see the countdown and this checklist. They cannot see chats, budget or vendors, and cannot change anything.</p>
      {link ? (
        <>
          <input type="text" readOnly value={link} onFocus={(e) => e.target.select()} />
          <div className="row">
            <a className="btn green" href={`https://wa.me/?text=${encodeURIComponent(`Our wedding plan on Vivaha: ${link}`)}`} target="_blank" rel="noreferrer">
              Send on WhatsApp
            </a>
            <button className="btn secondary" onClick={() => navigator.clipboard?.writeText(link)}>
              Copy link
            </button>
          </div>
          <button className="linklike small" onClick={stop}>
            Turn off family link
          </button>
        </>
      ) : (
        <>
          {msg && <div className="ok">{msg}</div>}
          <button className="btn secondary" onClick={make}>
            Make a family link
          </button>
          <p className="small muted">Making a new link stops any old link from working.</p>
        </>
      )}
    </div>
  );
}
