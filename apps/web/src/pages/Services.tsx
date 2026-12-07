import { useState } from "react";
import { Link, useParams } from "react-router";
import { ApiError, newClientId, patch, post, type ServiceStatus } from "../api";
import { useAuth } from "../auth";
import { formatDate, formatWhen, useLoad } from "../hooks";
import { NeedsLogin } from "../layout";
import { ErrorBox, Loading, PageHead, Sheet, StatusPill } from "../ui";

export function ServiceList() {
  return (
    <NeedsLogin reason="Log in to see your services and their status.">
      <ServiceListInner />
    </NeedsLogin>
  );
}

function ServiceListInner() {
  const { data, error, reload } = useLoad<{ services: ServiceStatus[] }>("/api/wedding");
  return (
    <div className="page">
      <PageHead title="Services" what="Everything you need to book. The status shows how far each one has got." />
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading />
      ) : (
        <div className="list">
          {data.services.map((s) => (
            <Link key={s.slug} to={`/services/${s.slug}`} className="chev">
              <span className="stack" style={{ gap: 0 }}>
                <b>{s.name}</b>
                <span className="small muted">{s.hint}</span>
              </span>
              <span style={{ marginLeft: "auto" }}>
                <StatusPill status={s.status} label={s.label} />
              </span>
            </Link>
          ))}
        </div>
      )}
      <StatusLegend />
    </div>
  );
}

function StatusLegend() {
  return (
    <details className="card">
      <summary>What do the statuses mean?</summary>
      <ul style={{ margin: 0, paddingLeft: 20 }}>
        <li><b>Not started</b>: nothing done yet.</li>
        <li><b>Discussing</b>: Vivaha staff is talking to vendors for you.</li>
        <li><b>Confirmed</b>: you have chosen a vendor.</li>
        <li><b>Advance paid</b>: the booking is locked in.</li>
        <li><b>Completed</b>: the service is done.</li>
      </ul>
      <p className="small muted">Vivaha staff updates the status after talking with you and the vendor.</p>
    </details>
  );
}

type Vendor = { id: string; name: string; area: string | null; about: string | null; isDemo: boolean; images: { id: string; url: string; caption: string | null }[] };
type ServiceData = {
  service: ServiceStatus;
  guide: { title: string; intro: string; steps: string[] } | null;
  vendors: Vendor[];
  requests: { id: string; vendorName: string; status: string; statusText: string }[];
  quotes: { vendorName: string; summary: string; sharedAt: string | null }[];
};

export function ServiceScreen() {
  return (
    <NeedsLogin reason="Log in to see vendors and ask for quotes.">
      <ServiceInner />
    </NeedsLogin>
  );
}

function ServiceInner() {
  const { slug = "" } = useParams();
  const { data, error, reload } = useLoad<ServiceData>(`/api/services/${slug}`);
  const [consentFor, setConsentFor] = useState<Vendor | null>(null);
  const [meeting, setMeeting] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  if (error) return <div className="page"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="page"><Loading /></div>;
  const s = data.service;
  const requested = new Set(data.requests.map((r) => r.vendorName));

  return (
    <div className="page">
      <PageHead title={s.name} back={{ to: "/services", label: "All services" }} />
      <div className="card">
        <div className="row between">
          <b>Status</b>
          <StatusPill status={s.status} label={s.label} />
        </div>
        <p className="muted">{s.hint}</p>
      </div>

      <Link className="btn big" to={`/chats/service:${slug}`}>
        💬 Chat about {s.name.toLowerCase()}
      </Link>

      {done && <div className="ok">{done}</div>}

      {data.requests.length > 0 && (
        <div className="card">
          <h2>Your requests</h2>
          {data.requests.map((r) => (
            <div key={r.id}>
              <b>{r.vendorName}</b>
              <div className="muted small">{r.statusText}</div>
            </div>
          ))}
        </div>
      )}

      {data.quotes.length > 0 && (
        <div className="card green">
          <h2>Quotes shared with you</h2>
          <p className="small muted">Vivaha staff also sent these on WhatsApp. Ask in the chat if you want help comparing them.</p>
          {data.quotes.map((q, i) => (
            <div key={i}>
              <b>{q.vendorName}</b>
              <p style={{ whiteSpace: "pre-wrap" }}>{q.summary}</p>
              {q.sharedAt && <span className="small muted">Shared {formatWhen(q.sharedAt)}</span>}
            </div>
          ))}
        </div>
      )}

      <h2>Trusted vendors</h2>
      <p className="muted">
        Vendors checked by Vivaha. Tap “Get a quote” and Vivaha staff will talk to the vendor for you. Vendors only get your details if you say yes.
      </p>
      {data.vendors.length === 0 && <p className="muted">No vendors listed yet for this service.</p>}
      {data.vendors.map((v) => (
        <div key={v.id} className="card">
          <div className="row between">
            <h3>{v.name}</h3>
            {v.isDemo && <span className="pill demo" title="Sample vendor for testing">Demo</span>}
          </div>
          {v.area && <span className="muted small">📍 {v.area}</span>}
          {v.about && <p>{v.about}</p>}
          {v.images.length > 0 && (
            <div className="thumbs">
              {v.images.map((img) => (
                <img key={img.id} src={img.url} alt={img.caption ?? `${v.name} sample`} loading="lazy" />
              ))}
            </div>
          )}
          {requested.has(v.name) ? (
            <span className="ok small">✓ Quote requested</span>
          ) : (
            <button className="btn secondary" onClick={() => setConsentFor(v)}>
              Get a quote
            </button>
          )}
        </div>
      ))}

      <div className="card gold">
        <h2>Meet the vendor</h2>
        <p>Pick a day and a time of day. Vivaha staff will call you to confirm the meeting. A Vivaha consultant can join you.</p>
        <button className="btn" onClick={() => setMeeting(true)}>
          📅 Book a meeting
        </button>
      </div>

      {data.guide && (
        <div className="card">
          <h2>{data.guide.title}</h2>
          <p>{data.guide.intro}</p>
          <Link to={`/learn/${slug}`}>Read the full guide ›</Link>
        </div>
      )}

      {consentFor && (
        <ConsentSheet
          vendor={consentFor}
          onClose={() => setConsentFor(null)}
          onDone={(msg) => {
            setConsentFor(null);
            setDone(msg);
            reload();
          }}
        />
      )}
      {meeting && (
        <MeetingSheet
          serviceSlug={slug}
          title={`Meeting about ${s.name.toLowerCase()}`}
          onClose={() => setMeeting(false)}
          onDone={(msg) => {
            setMeeting(false);
            setDone(msg);
          }}
        />
      )}
    </div>
  );
}

/** Ask for the phone number inline when an action needs it. */
function PhoneField({ onSaved }: { onSaved: () => void }) {
  const { refresh } = useAuth();
  const [phone, setPhone] = useState("");
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    try {
      await patch("/api/me", { phone });
      await refresh();
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  return (
    <div className="card gold">
      <label className="field">
        Your mobile number
        <span className="hint">Vivaha staff will call you on this number. We never show it to other users.</span>
        <input type="tel" inputMode="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </label>
      <ErrorBox error={err} />
      <button className="btn" onClick={save} disabled={phone.replace(/\D/g, "").length < 10}>
        Save number
      </button>
    </div>
  );
}

function ConsentSheet({ vendor, onClose, onDone }: { vendor: Vendor; onClose: () => void; onDone: (msg: string) => void }) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [clientMsgId] = useState(newClientId);

  async function yes() {
    setBusy(true);
    setErr(null);
    try {
      const r = await post<{ message: string }>("/api/leads", { vendorId: vendor.id, consent: true, clientMsgId });
      onDone(r.message);
    } catch (e) {
      setErr((e as ApiError).message);
      setBusy(false);
    }
  }

  return (
    <Sheet title={`Get a quote from ${vendor.name}`} onClose={onClose}>
      <p>To get a quote, Vivaha staff will share these with {vendor.name}:</p>
      <ul style={{ margin: 0, paddingLeft: 20 }}>
        <li>Your name and phone number</li>
        <li>Your wedding date, venue and guest count</li>
        <li>What you want for this service</li>
      </ul>
      <p className="muted small">Only for this request. Vivaha staff will message you the quote on WhatsApp. Prices are set by the vendor.</p>
      {!user?.phone && <PhoneField onSaved={() => setErr(null)} />}
      <ErrorBox error={err} />
      <button className="btn big green" onClick={yes} disabled={busy || !user?.phone}>
        {busy ? "Sending…" : "Yes, share my details"}
      </button>
      <button className="btn secondary" onClick={onClose}>
        No, not now
      </button>
    </Sheet>
  );
}

function tomorrowIST() {
  const now = new Date(Date.now() + 5.5 * 3600_000 + 86_400_000);
  return now.toISOString().slice(0, 10);
}

export function MeetingSheet({
  serviceSlug,
  title,
  onClose,
  onDone,
}: {
  serviceSlug?: string;
  title: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const { user } = useAuth();
  const [date, setDate] = useState("");
  const [slot, setSlot] = useState<"morning" | "evening" | "">("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function book() {
    setBusy(true);
    setErr(null);
    try {
      const r = await post<{ message: string }>("/api/meetings", { ...(serviceSlug ? { serviceSlug } : {}), preferredDate: date, slot });
      onDone(r.message);
    } catch (e) {
      setErr((e as ApiError).message);
      setBusy(false);
    }
  }

  return (
    <Sheet title={title} onClose={onClose}>
      <label className="field">
        1. Pick a day
        <input type="date" min={tomorrowIST()} value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <div className="field" style={{ fontWeight: 600 }}>
        2. Pick a time of day
        <div className="row">
          <button className={`btn ${slot === "morning" ? "" : "secondary"}`} onClick={() => setSlot("morning")}>
            ☀️ Morning (10 AM–1 PM)
          </button>
          <button className={`btn ${slot === "evening" ? "" : "secondary"}`} onClick={() => setSlot("evening")}>
            🌙 Evening (4–7 PM)
          </button>
        </div>
      </div>
      {date && <p className="muted">You picked {formatDate(date)}{slot ? `, ${slot}` : ""}.</p>}
      {!user?.phone && <PhoneField onSaved={() => setErr(null)} />}
      <ErrorBox error={err} />
      <button className="btn big" onClick={book} disabled={busy || !date || !slot || !user?.phone}>
        {busy ? "Sending…" : "Request this meeting"}
      </button>
      <p className="small muted">This is a request. Vivaha staff will call you to confirm the exact time.</p>
    </Sheet>
  );
}
