import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useAuth } from "../auth";
import { useLoad } from "../hooks";
import { ErrorBox, Loading, LoginSheet, PageHead } from "../ui";
import { savePending } from "../composer";
import { IconChat } from "../icons";

type LearnItem = { serviceSlug: string; serviceName: string; title: string; intro: string; cover: { url: string; credit: string | null } | null };

export function LearnList() {
  const { data, error, reload } = useLoad<{ articles: LearnItem[] }>("/api/learn");
  return (
    <div className="page wide">
      <PageHead
        title="Wedding guides"
        what="One short guide per service: what it is, the usual price in Thanjavur, how booking works, and good questions to ask Vivaha."
        back={{ to: "/more", label: "More" }}
      />
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading />
      ) : (
        <div className="tiles" style={{ marginTop: 0 }}>
          {data.articles.map((a) => (
            <Link key={a.serviceSlug} to={`/learn/${a.serviceSlug}`} className={`tile${a.cover ? "" : " noimg"}`}>
              {a.cover && <img src={a.cover.url} alt="" loading="lazy" />}
              <span className="name">{a.serviceName}</span>
              {a.cover?.credit && <span className="credit">{a.cover.credit}</span>}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** Questions a family could ask next: the guide's own questions first, then a few useful ones. */
function questionsFor(a: Article) {
  const name = a.serviceName.toLowerCase();
  const own = a.faq.map((f) => f.q);
  const general = [
    `What budget should we keep for ${name}?`,
    `What should I ask a ${name} vendor before booking?`,
    `Show me ${name} vendors Vivaha trusts in Thanjavur.`,
  ];
  return [...own, ...general].slice(0, 6);
}

type Article = {
  serviceName: string;
  title: string;
  intro: string;
  priceRange: string | null;
  steps: string[];
  faq: { q: string; a: string }[];
  images: { id: string; url: string; caption: string | null; credit: string | null }[];
  chatKey: string;
};

export function LearnArticle() {
  const { slug = "" } = useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const [login, setLogin] = useState(false);
  const { data, error, reload } = useLoad<{ article: Article }>(`/api/learn/${slug}`);
  if (error) return <div className="page"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="page"><Loading /></div>;
  const a = data.article;
  function ask(q: string) {
    savePending(q, a.chatKey);
    if (user) nav(`/chats/${a.chatKey}`);
    else setLogin(true);
  }
  return (
    <div className="page">
      <PageHead title={a.title} back={{ to: "/learn", label: "All guides" }} />
      <p>{a.intro}</p>
      {a.images.length > 0 && (
        <>
          <div className="photo-strip">
            {a.images.map((i) => (
              <figure key={i.id}>
                <img src={i.url} alt={i.caption ?? `${a.serviceName} example`} loading="lazy" />
                {i.caption && <figcaption>{i.caption}</figcaption>}
              </figure>
            ))}
          </div>
          <p className="small muted">
            Example photos, not from Vivaha vendors.
            {a.images.some((i) => i.credit) && <> Credits: {a.images.filter((i) => i.credit).map((i) => i.credit).join("; ")}.</>}
          </p>
        </>
      )}
      {a.priceRange && (
        <div className="card gold">
          <b>Usual price range in Thanjavur</b>
          <p>{a.priceRange}</p>
          <p className="small muted">A rough guide only. Each vendor sets their own price.</p>
        </div>
      )}
      {a.steps.length > 0 && (
        <div className="card">
          <h2>How to book</h2>
          <ol style={{ margin: 0, paddingLeft: 20 }}>
            {a.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </div>
      )}
      <div className="card gold">
        <h2>Ask Vivaha</h2>
        <p className="muted" style={{ margin: 0 }}>
          Tap a question and Vivaha answers it in your {a.serviceName.toLowerCase()} chat, using what it knows about your wedding.
        </p>
        <div className="prompts" style={{ marginTop: 4 }}>
          {questionsFor(a).map((q) => (
            <button key={q} type="button" className="prompt" onClick={() => ask(q)}>
              {q}
            </button>
          ))}
        </div>
      </div>
      {a.faq.length > 0 && (
        <div className="card">
          <h2>Common questions</h2>
          {a.faq.map((f, i) => (
            <details key={i}>
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      )}
      <Link className="btn big" to={user ? `/chats/${a.chatKey}` : "/start"}>
        <IconChat size={18} /> Ask Vivaha about {a.serviceName.toLowerCase()}
      </Link>
      {login && (
        <LoginSheet
          reason="Sign in to send your question. Vivaha will answer as soon as you are in."
          onClose={() => setLogin(false)}
          returnTo={`/start?next=${encodeURIComponent(`/chats/${a.chatKey}`)}`}
        />
      )}
    </div>
  );
}
