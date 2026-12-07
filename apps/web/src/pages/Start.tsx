import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { post, patch } from "../api";
import { useAuth } from "../auth";
import { NeedsLogin } from "../layout";
import { ErrorBox, PageHead } from "../ui";

/** First step after Google login: the privacy tick box, then the wedding is created and chat opens. */
export function Start() {
  return (
    <NeedsLogin reason="Log in with Google to start planning. It is free.">
      <StartInner />
    </NeedsLogin>
  );
}

function StartInner() {
  const { user, refresh } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [agree, setAgree] = useState(user?.consentGiven ?? false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error | null>(null);

  async function begin() {
    setBusy(true);
    setErr(null);
    try {
      if (!user?.consentGiven) await patch("/api/me", { consent: true });
      await post("/api/wedding");
      await refresh();
      const next = params.get("next");
      nav(next && next.startsWith("/") && next !== "/start" ? next : "/chats/assistant", { replace: true });
    } catch (e) {
      setErr(e as Error);
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <PageHead title={`Welcome${user?.name ? `, ${user.name.split(" ")[0]}` : ""}!`} what="One last step before we start planning your wedding." />
      <div className="card">
        <h2>How Vivaha works</h2>
        <ol style={{ margin: 0, paddingLeft: 20 }}>
          <li>You chat with Vivaha about your wedding, in English, Tamil or Thanglish.</li>
          <li>Vivaha remembers your date, budget, guests and what you like.</li>
          <li>When you want, Vivaha staff gets quotes from trusted Thanjavur vendors for you.</li>
        </ol>
      </div>
      <div className="card gold">
        <h2>Your privacy</h2>
        <p>
          We save your chats and wedding details so Vivaha can help you. We share your details with a vendor <b>only when you tap “Yes, share my
          details”</b> for that vendor. You can delete everything any time from Profile.
        </p>
        <label className="check">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>
            I agree to the <Link to="/privacy">privacy policy</Link>.
          </span>
        </label>
      </div>
      <ErrorBox error={err} />
      <button className="btn big" disabled={!agree || busy} onClick={begin}>
        {busy ? "Starting…" : "Start planning"}
      </button>
    </div>
  );
}
