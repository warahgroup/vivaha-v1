import { useState } from "react";
import { Link } from "react-router";
import { LEAD_STATUSES } from "@vivaha/shared/src/enums";
import { patch, post } from "../api";
import { formatDate, formatWhen, useLoad } from "../hooks";
import { ErrorBox, Loading, PageHead } from "../ui";

const LEAD_TEXT: Record<string, string> = {
  new: "New",
  contacted: "Vendor contacted",
  quote_requested: "Quote asked (24h timer)",
  quote_received: "Quote received",
  shared_with_user: "Quote sent to family",
  meeting: "Meeting",
  booked: "Booked",
  lost: "Lost",
};

type Lead = {
  id: string;
  status: string;
  quoteDueAt: string | null;
  nextCallAt: string | null;
  qualityScore: number | null;
  consentAt: string;
  consentText: string | null;
  customerName: string;
  customerPhone: string | null;
  userId: string;
  weddingDate: string | null;
  serviceName: string;
  vendorName: string;
  vendorPhone: string | null;
  quoteOverdue: boolean;
  callDue: boolean;
};
type Quote = { id: string; summary: string; amountNote: string | null; sharedOnWhatsappAt: string | null; createdAt: string };

export function Leads() {
  const [filter, setFilter] = useState("");
  const { data, error, reload } = useLoad<{ leads: Lead[] }>(`/api/admin/leads${filter ? `?status=${filter}` : ""}`);
  const [open, setOpen] = useState<string | null>(null);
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

  return (
    <div className="page">
      <PageHead
        title="Leads"
        what="Quote requests where the family said yes to sharing their details. Overdue quotes and due calls are shown first in red."
      />
      <label className="field" style={{ maxWidth: 280 }}>
        Show
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All open leads</option>
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {LEAD_TEXT[s]}
            </option>
          ))}
        </select>
      </label>
      {msg && <div className="notice">{msg}</div>}
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading />
      ) : data.leads.length === 0 ? (
        <p className="muted">No leads here.</p>
      ) : (
        data.leads.map((l) => (
          <div key={l.id} className={`card ${l.quoteOverdue || l.callDue ? "danger" : ""}`}>
            <div className="row between">
              <b>
                {l.serviceName}: {l.vendorName}
              </b>
              <select value={l.status} style={{ width: "auto" }} onChange={(e) => act(() => patch(`/api/admin/leads/${l.id}`, { status: e.target.value }), "Status saved.")}>
                {LEAD_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {LEAD_TEXT[s]}
                  </option>
                ))}
              </select>
            </div>
            <div className="small">
              Family: <Link to={`/admin/customers/${l.userId}`}>{l.customerName}</Link> · {l.customerPhone ?? "no phone"} · wedding{" "}
              {l.weddingDate ? formatDate(l.weddingDate) : "date unknown"} · score {l.qualityScore ?? "-"}
              <br />
              Vendor phone: {l.vendorPhone ?? "not saved"}
              <br />
              Consent: {formatWhen(l.consentAt)} {l.consentText && <span className="muted">(“{l.consentText}”)</span>}
            </div>
            <div className="row small">
              {l.quoteDueAt && <span className={l.quoteOverdue ? "pill red" : "pill"}>Quote due {formatWhen(l.quoteDueAt)}</span>}
              {l.nextCallAt && <span className={l.callDue ? "pill red" : "pill"}>Call {formatWhen(l.nextCallAt)}</span>}
              <label className="row">
                Call reminder:
                <input
                  type="datetime-local"
                  style={{ width: "auto" }}
                  onChange={(e) =>
                    e.target.value && act(() => patch(`/api/admin/leads/${l.id}`, { nextCallAt: new Date(e.target.value).toISOString() }), "Reminder set.")
                  }
                />
              </label>
              {l.nextCallAt && (
                <button className="linklike" onClick={() => act(() => patch(`/api/admin/leads/${l.id}`, { nextCallAt: null }), "Reminder cleared.")}>
                  clear
                </button>
              )}
            </div>
            <button className="linklike" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(open === l.id ? null : l.id)}>
              {open === l.id ? "Hide quotes" : "Quotes…"}
            </button>
            {open === l.id && <QuotesBlock leadId={l.id} onChange={reload} />}
          </div>
        ))
      )}
    </div>
  );
}

function QuotesBlock({ leadId, onChange }: { leadId: string; onChange: () => void }) {
  const { data, reload } = useLoad<{ quotes: Quote[] }>(`/api/admin/leads/${leadId}/quotes`);
  const [summary, setSummary] = useState("");
  const [amount, setAmount] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      await post(`/api/admin/leads/${leadId}/quotes`, { summary, ...(amount ? { amountNote: amount } : {}) });
      setSummary("");
      setAmount("");
      void reload();
      onChange();
    } catch (e2) {
      setErr((e2 as Error).message);
    }
  }
  async function shared(id: string) {
    await post(`/api/admin/quotes/${id}/shared`);
    void reload();
    onChange();
  }

  return (
    <div className="stack" style={{ background: "var(--ivory)", padding: 8, borderRadius: 10 }}>
      {data?.quotes.map((q) => (
        <div key={q.id} className="stack" style={{ gap: 2 }}>
          <span style={{ whiteSpace: "pre-wrap" }}>{q.summary}</span>
          {q.amountNote && <span className="small muted">Admin only: {q.amountNote}</span>}
          {q.sharedOnWhatsappAt ? (
            <span className="small ok">Sent to family {formatWhen(q.sharedOnWhatsappAt)}</span>
          ) : (
            <button className="btn small green" style={{ alignSelf: "flex-start" }} onClick={() => shared(q.id)}>
              I sent this on WhatsApp
            </button>
          )}
        </div>
      ))}
      <form className="stack" onSubmit={add}>
        <label className="field">
          Quote summary <span className="hint">The family and the AI will see this after you mark it sent. No vendor phone numbers.</span>
          <textarea value={summary} maxLength={600} onChange={(e) => setSummary(e.target.value)} />
        </label>
        <label className="field">
          Amount note <span className="hint">Admin only. Never shown to the family or the AI.</span>
          <input type="text" value={amount} maxLength={300} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <ErrorBox error={err} />
        <button className="btn small" disabled={!summary.trim()}>
          Save quote
        </button>
      </form>
    </div>
  );
}

type Meeting = {
  id: string;
  preferredDate: string;
  slot: string;
  status: string;
  staffNote: string | null;
  customerName: string;
  customerPhone: string | null;
  userId: string;
  leadId: string | null;
  createdAt: string;
};

export function Meetings() {
  const { data, error, reload } = useLoad<{ meetings: Meeting[] }>("/api/admin/meetings");
  const [msg, setMsg] = useState<string | null>(null);
  async function set(m: Meeting, status: string) {
    const staffNote = window.prompt("Note for the family (optional), e.g. exact time:") ?? undefined;
    try {
      await patch(`/api/admin/meetings/${m.id}`, { status, ...(staffNote ? { staffNote } : {}) });
      setMsg("Saved. The family got a notification.");
      void reload();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }
  return (
    <div className="page">
      <PageHead title="Meetings" what="Meeting and call-back requests. Call the family, then mark it confirmed, done or cancelled." />
      {msg && <div className="notice">{msg}</div>}
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading />
      ) : data.meetings.length === 0 ? (
        <p className="muted">No meetings.</p>
      ) : (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Day</th>
                <th>Family</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.meetings.map((m) => (
                <tr key={m.id}>
                  <td>
                    {formatDate(m.preferredDate)}
                    <br />
                    <span className="small muted">{m.slot}</span>
                  </td>
                  <td>
                    <Link to={`/admin/customers/${m.userId}`}>{m.customerName}</Link>
                    <br />
                    <span className="small">{m.customerPhone ?? "no phone"}</span>
                    {!m.leadId && <div className="small muted">General call-back / expert</div>}
                  </td>
                  <td>
                    {m.status}
                    {m.staffNote && <div className="small muted">{m.staffNote}</div>}
                  </td>
                  <td>
                    <div className="row">
                      {m.status === "requested" && (
                        <button className="btn small" onClick={() => set(m, "confirmed")}>
                          Confirm
                        </button>
                      )}
                      {(m.status === "requested" || m.status === "confirmed") && (
                        <>
                          <button className="btn small secondary" onClick={() => set(m, "done")}>
                            Done
                          </button>
                          <button className="linklike small" onClick={() => set(m, "cancelled")}>
                            Cancel
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
