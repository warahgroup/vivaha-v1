import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { patch, type ServiceStatus, type Wedding } from "../api";
import { useAuth } from "../auth";
import { formatDate, useLoad } from "../hooks";
import { ErrorBox, Loading, LoginSheet, StatusPill } from "../ui";
import { Composer, pendingChatKey, savePending, STARTER_PROMPTS } from "../composer";
import { IconLock, IconPhone, Mark } from "../icons";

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
  // Back from login with a message typed on the landing page: go straight to the chat that sends it.
  const waiting = data.hasWedding ? pendingChatKey() : null;
  if (waiting) return <Navigate to={`/chats/${waiting}`} replace />;
  if (!data.hasWedding) return <GuestHome services={data.services} loginFailed={params.get("login") === "failed"} />;
  return <FamilyHome d={data} reload={reload} />;
}

type LearnItem = { serviceSlug: string; serviceName: string; title: string; cover: { url: string; credit: string | null } | null };

/**
 * The landing page. Chat-first: the message box is the first thing a visitor can use.
 * Typing is free; login is asked only when they send, and the message is sent for them after.
 */
function GuestHome({ services, loginFailed }: { services: ServiceStatus[]; loginFailed: boolean }) {
  const [login, setLogin] = useState(false);
  const { data: learn } = useLoad<{ articles: LearnItem[] }>("/api/learn");
  const covers = (learn?.articles ?? []).filter((a) => a.cover);
  const byService = new Map((learn?.articles ?? []).map((a) => [a.serviceSlug, a]));
  const heroOrder = ["decoration", "mahal", "photography", "catering", "makeup"];
  const hero = [...covers].sort((a, b) => rank(heroOrder, a.serviceSlug) - rank(heroOrder, b.serviceSlug)).slice(0, 3);

  function start(text: string) {
    savePending(text);
    setLogin(true);
  }

  return (
    <div className="landing">
      <div className="landing-inner">
        {loginFailed && <div className="error" style={{ marginBottom: 20 }}>Google login did not finish. Please try again.</div>}
        <section className={`hero${hero.length ? "" : " solo"}`}>
          <div>
            <h1>
              Plan your wedding by <em>simply talking</em> it through.
            </h1>
            <p className="lede">
              Vivaha is a free AI wedding planner for Thanjavur families. Tell it your date, budget and style in English, Tamil or Thanglish. It
              remembers your plan and suggests trusted local vendors.
            </p>
            <div className="composer-card">
              <div className="greet">
                <span className="avatar">
                  <Mark size={20} />
                </span>
                <div>
                  <div className="who">Vivaha</div>
                  <p>Vanakkam! When is the wedding, and what would you like help with first?</p>
                </div>
              </div>
              <Composer onSend={start} placeholder="Type your message…" />
              <div className="prompts" aria-label="Suggested messages">
                {STARTER_PROMPTS.map((p) => (
                  <button key={p} type="button" className="prompt" onClick={() => start(p)}>
                    {p}
                  </button>
                ))}
              </div>
              <p className="composer-note">
                <IconLock size={14} /> Free. You sign in with Google once, so your plan is saved on every device.
              </p>
            </div>
          </div>
          {hero.length > 0 && (
            <div className="hero-photos" aria-hidden="true">
              {hero.map((a) => (
                <figure key={a.serviceSlug}>
                  <img src={a.cover!.url} alt="" loading="eager" />
                  {a.cover!.credit && <figcaption>{a.cover!.credit}</figcaption>}
                </figure>
              ))}
            </div>
          )}
        </section>

        <section className="landing-section" aria-labelledby="how">
          <h2 id="how">How Vivaha works</h2>
          <div className="steps">
            <div className="step">
              <h3>Chat about your wedding</h3>
              <p>Date, guests, budget, the look you want. Vivaha asks one question at a time and remembers every answer.</p>
            </div>
            <div className="step">
              <h3>See trusted vendors</h3>
              <p>Vivaha shows real Thanjavur vendors from its checked list, with sample photos and their usual budget.</p>
            </div>
            <div className="step">
              <h3>Get quotes without chasing</h3>
              <p>Tap “Get a quote” and Vivaha staff contacts the vendor for you. Your number is shared only when you say yes.</p>
            </div>
          </div>
        </section>

        <section className="landing-section" aria-labelledby="services">
          <h2 id="services">Every service, in one plan</h2>
          <p className="muted">Open a guide to see typical prices, how booking works and the questions to ask.</p>
          <div className="tiles">
            {services.map((s) => {
              const a = byService.get(s.slug);
              return (
                <Link key={s.slug} to={`/learn/${s.slug}`} className={`tile${a?.cover ? "" : " noimg"}`}>
                  {a?.cover && <img src={a.cover.url} alt="" loading="lazy" />}
                  <span className="name">{s.name}</span>
                  {a?.cover?.credit && <span className="credit">{a.cover.credit}</span>}
                </Link>
              );
            })}
          </div>
        </section>

        <footer className="landing-foot">
          <span>Vivaha · Thanjavur</span>
          <Link to="/learn">Wedding guides</Link>
          <Link to="/privacy">Privacy policy</Link>
          <span>Free for families</span>
        </footer>
      </div>
      {login && (
        <LoginSheet
          reason="Sign in to send your message. Vivaha will reply as soon as you are in."
          onClose={() => setLogin(false)}
          returnTo="/start?next=/chats/assistant"
        />
      )}
    </div>
  );
}

function rank(order: string[], slug: string) {
  const i = order.indexOf(slug);
  return i === -1 ? 99 : i;
}

function FamilyHome({ d, reload }: { d: Extract<Dash, { hasWedding: true }>; reload: () => void }) {
  const nav = useNavigate();
  const names = [d.wedding.brideName, d.wedding.groomName].filter(Boolean).join(" & ");
  const pct = d.progress.total ? Math.round((d.progress.done / d.progress.total) * 100) : 0;

  async function tick(id: string) {
    await patch(`/api/plan/tasks/${id}`, { done: true }).catch(() => {});
    reload();
  }

  return (
    <div className="page">
      <div className="ask-card">
        <div>
          <p className="hello">{names ? `Vanakkam, ${names}` : "Vanakkam"}</p>
          <h1>What should we plan next?</h1>
        </div>
        <Composer
          onSend={(t) => {
            savePending(t);
            nav("/chats/assistant");
          }}
          placeholder="Ask Vivaha anything about your wedding…"
        />
        <div className="prompts" style={{ marginTop: 0 }}>
          {STARTER_PROMPTS.slice(1, 5).map((p) => (
            <button
              key={p}
              type="button"
              className="prompt"
              onClick={() => {
                savePending(p);
                nav("/chats/assistant");
              }}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {d.weddingWeek && (
        <div className="card danger">
          <h2>Wedding week</h2>
          <p>Your wedding is this week. Keep these close:</p>
          <div className="row">
            <Link className="btn" to="/contacts">
              <IconPhone size={18} /> Emergency contacts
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
              Add wedding date
            </Link>
          </>
        )}
      </div>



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
          <p className="muted">Nothing due today.</p>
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
      <p className="muted">Tap a service to see its guide, your quote requests and its status.</p>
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
          You have {d.unreadNotifications} new update{d.unreadNotifications > 1 ? "s" : ""}. Tap to read.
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
