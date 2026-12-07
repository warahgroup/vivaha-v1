import { useEffect, useState } from "react";
import { Link } from "react-router";
import { BUDGET_BANDS, BUDGET_BAND_LABELS } from "@vivaha/shared/src/enums";
import { ApiError, patch, post, type Wedding } from "../api";
import { useAuth } from "../auth";
import { formatDate, useLoad } from "../hooks";
import { NeedsLogin } from "../layout";
import { ErrorBox, Loading, PageHead, Sheet } from "../ui";

export function Profile() {
  return (
    <NeedsLogin reason="Log in to see your profile.">
      <Inner />
    </NeedsLogin>
  );
}

function Inner() {
  const { user, refresh, logout } = useAuth();
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [phoneMsg, setPhoneMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function savePhone() {
    try {
      await patch("/api/me", { phone });
      await refresh();
      setPhoneMsg({ ok: true, text: "Saved." });
    } catch (e) {
      setPhoneMsg({ ok: false, text: (e as Error).message });
    }
  }

  return (
    <div className="page">
      <PageHead title="Profile" what="Your account and your wedding details. Changes here also update what Vivaha remembers." />

      <WeddingForm />

      <div className="card">
        <h2>Your account</h2>
        <p>
          {user?.name}
          <br />
          <span className="muted small">{user?.email} (Google)</span>
        </p>
        <label className="field">
          Mobile number <span className="hint">Optional. Vivaha staff uses it only to call you about quotes and meetings.</span>
          <input type="tel" inputMode="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        {phoneMsg && <div className={phoneMsg.ok ? "ok" : "error"}>{phoneMsg.text}</div>}
        <button className="btn secondary" onClick={savePhone}>
          Save number
        </button>
      </div>

      <div className="card">
        <h2>Privacy</h2>
        <Link to="/my-details">See what Vivaha remembers ›</Link>
        <Link to="/privacy">Privacy policy ›</Link>
        <button className="linklike" style={{ alignSelf: "flex-start", color: "var(--danger)" }} onClick={() => setDeleting(true)}>
          Delete my data
        </button>
      </div>

      <button className="btn secondary" onClick={logout}>
        Log out
      </button>

      {deleting && <DeleteSheet onClose={() => setDeleting(false)} />}
    </div>
  );
}

function WeddingForm() {
  const { data, error, reload } = useLoad<{ wedding: Wedding }>("/api/wedding");
  const [w, setW] = useState<Wedding | null>(null);
  const [monthOnly, setMonthOnly] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error" | "notice"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) {
      setW(data.wedding);
      setMonthOnly(data.wedding.weddingDate?.length === 7);
    }
  }, [data]);

  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!w) return <Loading />;

  const set = (k: keyof Wedding, v: unknown) => setW({ ...w, [k]: v } as Wedding);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!w) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await patch<{ wedding: Wedding; dateWarning: string | null }>("/api/wedding", {
        version: w.version,
        brideName: w.brideName ?? "",
        groomName: w.groomName ?? "",
        weddingDate: w.weddingDate || null,
        venueText: w.venueText ?? "",
        guestCount: w.guestCount || null,
        budgetBand: w.budgetBand || null,
      });
      setW(r.wedding);
      setMsg(r.dateWarning ? { kind: "notice", text: `Saved. Please note: ${r.dateWarning}` } : { kind: "ok", text: "Saved." });
    } catch (e2) {
      const err = e2 as ApiError;
      if (err.code === "changed_elsewhere" && err.data.wedding) setW(err.data.wedding as Wedding);
      setMsg({ kind: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={save}>
      <h2>Wedding details</h2>
      <div className="grid2">
        <label className="field">
          Bride’s name
          <input type="text" value={w.brideName ?? ""} maxLength={80} onChange={(e) => set("brideName", e.target.value)} />
        </label>
        <label className="field">
          Groom’s name
          <input type="text" value={w.groomName ?? ""} maxLength={80} onChange={(e) => set("groomName", e.target.value)} />
        </label>
      </div>
      <div className="field" style={{ fontWeight: 600 }}>
        Wedding date
        <div className="row">
          <label className="check" style={{ fontWeight: 400 }}>
            <input
              type="checkbox"
              checked={monthOnly}
              onChange={(e) => {
                setMonthOnly(e.target.checked);
                set("weddingDate", w.weddingDate ? (e.target.checked ? w.weddingDate.slice(0, 7) : null) : null);
              }}
            />
            Only the month is fixed
          </label>
        </div>
        {monthOnly ? (
          <input type="month" value={w.weddingDate?.slice(0, 7) ?? ""} onChange={(e) => set("weddingDate", e.target.value || null)} />
        ) : (
          <input type="date" value={w.weddingDate?.length === 10 ? w.weddingDate : ""} onChange={(e) => set("weddingDate", e.target.value || null)} />
        )}
        {w.weddingDate && <span className="hint">{formatDate(w.weddingDate)}</span>}
      </div>
      <label className="field">
        Venue / mahal <span className="hint">If you have one in mind</span>
        <input type="text" value={w.venueText ?? ""} maxLength={160} onChange={(e) => set("venueText", e.target.value)} />
      </label>
      <div className="grid2">
        <label className="field">
          Number of guests
          <input
            type="number"
            min={1}
            max={20000}
            inputMode="numeric"
            value={w.guestCount ?? ""}
            onChange={(e) => set("guestCount", e.target.value ? Number(e.target.value) : null)}
          />
        </label>
        <label className="field">
          Total budget
          <select value={w.budgetBand ?? ""} onChange={(e) => set("budgetBand", e.target.value || null)}>
            <option value="">Not decided</option>
            {BUDGET_BANDS.map((b) => (
              <option key={b} value={b}>
                {BUDGET_BAND_LABELS[b]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {msg && <div className={msg.kind}>{msg.text}</div>}
      <button className="btn" disabled={busy}>
        {busy ? "Saving…" : "Save wedding details"}
      </button>
    </form>
  );
}

function DeleteSheet({ onClose }: { onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  async function go() {
    try {
      await post("/api/me/delete", { confirm: typed });
      setDone(true);
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  if (done) {
    return (
      <Sheet title="Delete request received" onClose={() => (window.location.href = "/")}>
        <p>You are logged out. Your wedding, chats and memory will be deleted within 7 days.</p>
        <button className="btn" onClick={() => (window.location.href = "/")}>
          OK
        </button>
      </Sheet>
    );
  }
  return (
    <Sheet title="Delete my data" onClose={onClose}>
      <p>
        This deletes your wedding, all chats, everything Vivaha remembers, and your account. Vendors who already got your details for a quote will not be
        contacted again.
      </p>
      <p>
        <b>This cannot be undone.</b> You will be logged out now, and everything is deleted within 7 days.
      </p>
      <label className="field">
        Type DELETE to confirm
        <input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} autoCapitalize="characters" />
      </label>
      <ErrorBox error={err} />
      <button className="btn danger" disabled={typed !== "DELETE"} onClick={go}>
        Delete everything
      </button>
    </Sheet>
  );
}
