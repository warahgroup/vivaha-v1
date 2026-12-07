import { Link, useParams } from "react-router";
import { useAuth } from "../auth";
import { useLoad } from "../hooks";
import { ErrorBox, Loading, PageHead } from "../ui";
import { IconChat } from "../icons";

export function LearnList() {
  const { data, error, reload } = useLoad<{ articles: { serviceSlug: string; serviceName: string; title: string; intro: string }[] }>("/api/learn");
  return (
    <div className="page">
      <PageHead title="Learn" what="Short guides for each wedding service: what it is, usual price range, and how to book." />
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading />
      ) : (
        <div className="list">
          {data.articles.map((a) => (
            <Link key={a.serviceSlug} to={`/learn/${a.serviceSlug}`} className="chev">
              <span className="stack" style={{ gap: 0 }}>
                <b>{a.serviceName}</b>
                <span className="small muted">{a.title}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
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
  const { data, error, reload } = useLoad<{ article: Article }>(`/api/learn/${slug}`);
  if (error) return <div className="page"><ErrorBox error={error} retry={reload} /></div>;
  if (!data) return <div className="page"><Loading /></div>;
  const a = data.article;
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
    </div>
  );
}
