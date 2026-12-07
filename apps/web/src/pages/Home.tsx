import { useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { patch, type ServiceStatus, type Wedding } from "../api";
import { useAuth } from "../auth";
import { formatDate, useLoad } from "../hooks";
import { ErrorBox, Loading, LoginSheet, StatusPill } from "../ui";

type Dash =
  | { loggedIn: boolean; hasWedding: false; nextStep: "login_to_chat" | "start_planning"; services: ServiceStatus[] }
  | {
      loggedIn: true;
      hasWedding: true;
      wedding: Wedding;
      countdown: { date: string | null; daysLeft: number | null; monthOnly: boolean };
      weddingWeek: boolean;
      progress: { done: number; total: number };
      services: ServiceStatus[];
      recentChats: { chatKey: string; lastMessageAt: string | null }[];
      todayTasks: { id: string; title: string; dueDate: string | null }[];
      unreadNotifications: number;
    };

export function Home() {
  const { user, loading: authLoading } = useAuth();
  const { data, error, loading, reload } = useLoad<Dash>(authLoading ? null : `/api/dashboard?u=${user?.id ?? "guest"}`);
  const [params] = useSearchParams();

  if (authLoading || (loading && !data)) return <div className="page"><Loading /></div>;
  if (error) return <div className="page"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return null;
  if (!data.hasWedding && data.nextStep === "start_planning") return <Navigate to="/start" replace />;
  if (!data.hasWedding) return <GuestHome services={data.services} loginFailed={params.get("login") === "failed"} />;
  return <FamilyHome d={data} reload={reload} />;
}

function GuestHome({ services, loginFailed }: { services: ServiceStatus[]; loginFailed: boolean }) {
  const [login, setLogin] = useState(false);
  return (
    <div className="page">
      {loginFailed && <div className="error">Google login did not finish. Please try again.</div>}
      <div className="card gold">
        <h1>Plan your Thanjavur wedding, one step at a time</h1>
        <p>Vivaha is a free wedding planner. Chat in English, Tamil or Thanglish. Vivaha keeps track of everything and helps you find trusted local vendors.</p>
        <button className="btn big" onClick={() => setLogin(true)}>
          💬 Start planning (free)
        </button>
        <Link className="btn secondary" to="/learn">
          Read wedding guides first
        </Link>
      </div>

      <div className="card">
        <h2>How it works</h2>
        <ol style={{ margin: 0, paddingLeft: 20 }}>
          <li>Tell Vivaha about your wedding in chat.</li>
          <li>Vivaha suggests ideas and trusted Thanjavur vendors.</li>
          <li>Vivaha staff gets quotes and books meetings for you.</li>
          <li>Track every service here, until the wedding day.</li>
        </ol>
      </div>

      <h2>Services we help with</h2>
      <p className="muted">Tap one to learn about it.</p>
      <div className="list">
        {services.map((s) => (
          <Link key={s.slug} to={`/learn/${s.slug}`} className="chev">
            <span>{s.name}</span>
          </Link>
        ))}
      </div>
      {login && <LoginSheet reason="Log in to start chatting with Vivaha. It is free." onClose={() => setLogin(false)} returnTo="/start" />}
    </div>
  );
}

function FamilyHome({ d, reload }: { d: Extract<Dash, { hasWedding: true }>; reload: () => void }) {
  const names = [d.wedding.brideName, d.wedding.groomName].filter(Boolean).join(" & ");
  const pct = d.progress.total ? Math.round((d.progress.done / d.progress.total) * 100) : 0;

  async function tick(id: string) {
    await patch(`/api/plan/tasks/${id}`, { done: true }).catch(() => {});
    reload();
  }

  return (
    <div className="page">
      {d.weddingWeek && (
        <div className="card danger">
          <h2>💐 Wedding week</h2>
          <p>Your wedding is this week. Keep these close:</p>
          <div className="row">
            <Link className="btn" to="/contacts">
              📞 Emergency contacts
            </Link>
            <Link className="btn secondary" to="/plan">
              Day-by-day plan
            </Link>
          </div>
        </div>
      )}

      <div className="card countdown">
        {names && <h2>{names}</h2>}
        {d.countdown.date && d.countdown.daysLeft !== null && !d.countdown.monthOnly ? (
          <>
            <div className="big">{d.countdown.daysLeft}</div>
            <div>{d.countdown.daysLeft === 1 ? "day to go" : "days to go"}</div>
            <div className="muted">Wedding on {formatDate(d.countdown.date)}</div>
          </>
        ) : d.countdown.date ? (
          <>
            <div>Wedding in {formatDate(d.countdown.date)}</div>
            <Link to="/profile">Add the exact date when it is fixed</Link>
          </>
        ) : (
          <>
            <p>No wedding date yet.</p>
            <Link className="btn secondary" to="/profile">
              📅 Add wedding date
            </Link>
          </>
        )}
      </div>

      <Link className="btn big" to="/chats/assistant">
        💬 Chat with Vivaha
      </Link>

      <div className="card">
        <div className="row between">
          <h2>Progress</h2>
          <span className="muted">
            {d.progress.done} of {d.progress.total} services booked
          </span>
        </div>
        <div className="progress" aria-label={`${pct}% done`}>
          <div style={{ width: `${pct}%` }} />
        </div>
        <p className="small muted">A service counts as booked when you have confirmed a vendor.</p>
      </div>

      <div className="card">
        <h2>Today’s tasks</h2>
        {d.todayTasks.length === 0 ? (
          <p className="muted">Nothing due today. 🎉</p>
        ) : (
          d.todayTasks.map((t) => (
            <label key={t.id} className="check">
              <input type="checkbox" onChange={() => tick(t.id)} />
              <span>
                {t.title} {t.dueDate && <span className="muted small">· {t.dueDate < todayLocal() ? `was due ${formatDate(t.dueDate)}` : "due today"}</span>}
              </span>
            </label>
          ))
        )}
        <Link to="/plan">See the full plan ›</Link>
      </div>

      <h2>Your services</h2>
      <p className="muted">Tap a service to see vendors, quotes and its status.</p>
      <div className="list">
        {d.services.map((s) => (
          <Link key={s.slug} to={`/services/${s.slug}`} className="chev">
            <span>{s.name}</span>
            <span className="row" style={{ marginLeft: "auto" }}>
              <StatusPill status={s.status} label={s.label} />
            </span>
          </Link>
        ))}
      </div>

      {d.recentChats.length > 0 && (
        <>
          <h2>Recent chats</h2>
          <div className="list">
            {d.recentChats.map((c) => (
              <Link key={c.chatKey} to={`/chats/${c.chatKey}`} className="chev">
                <span>{chatTitle(c.chatKey, d.services)}</span>
              </Link>
            ))}
          </div>
        </>
      )}

      {d.unreadNotifications > 0 && (
        <Link className="card gold" to="/notifications" style={{ textDecoration: "none", color: "inherit" }}>
          🔔 You have {d.unreadNotifications} new update{d.unreadNotifications > 1 ? "s" : ""}. Tap to read.
        </Link>
      )}
    </div>
  );
}

export function chatTitle(chatKey: string, services: { slug: string; name: string }[]) {
  if (chatKey === "assistant") return "Vivaha Assistant";
  const slug = chatKey.replace("service:", "");
  return `${services.find((s) => s.slug === slug)?.name ?? slug} chat`;
}

function todayLocal() {
  return new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
}
