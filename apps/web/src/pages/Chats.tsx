import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { ApiError, get, newClientId, post, type Message, type VendorCard } from "../api";
import { ConsentSheet } from "./Services";
import { useAuth } from "../auth";
import { formatWhen, useLoad } from "../hooks";
import { NeedsLogin } from "../layout";
import { ErrorBox, Loading, PageHead } from "../ui";

type ChatItem = { chatKey: string; title: string; lastMessageAt: string | null };

export function ChatList() {
  return (
    <NeedsLogin reason="Log in with Google to chat with Vivaha. It is free.">
      <ChatListInner />
    </NeedsLogin>
  );
}

function ChatListInner() {
  const { data, error, reload } = useLoad<{ chats: ChatItem[] }>("/api/chats");
  return (
    <div className="page">
      <PageHead
        title="Chats"
        what="Use the main chat for anything. Each service also has its own chat, so details about one service stay together."
      />
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading />
      ) : (
        <div className="list">
          {data.chats.map((c, i) => (
            <Link key={c.chatKey} to={`/chats/${c.chatKey}`} className="chev">
              <span className="stack" style={{ gap: 0 }}>
                <b>{i === 0 ? "⭐ " : ""}{c.title}</b>
                <span className="small muted">{c.lastMessageAt ? `Last message ${formatWhen(c.lastMessageAt)}` : "Not started"}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** Ready-made answers, so families can reply with one tap. They are sent as normal messages. */
const QUICK: Record<string, string[]> = {
  assistant: [
    "We have not fixed the date yet",
    "Around 300 guests",
    "Around 500 guests",
    "Budget ₹5 to 10 lakh",
    "Traditional style",
    "Simple and elegant",
    "What should we book first?",
    "Show me vendors",
  ],
  service: ["Show me vendors", "Show me sample photos", "What should I ask the vendor?", "What affects the price?", "I want a quote"],
};

type Pending = { text: string; clientMsgId: string };

export function ChatScreen() {
  return (
    <NeedsLogin reason="Log in with Google to chat with Vivaha. It is free.">
      <ChatInner />
    </NeedsLogin>
  );
}

function ChatInner() {
  const { chatKey = "assistant" } = useParams();
  const { user, refresh } = useAuth();
  const [msgs, setMsgs] = useState<Message[] | null>(null);
  const [title, setTitle] = useState("Vivaha Assistant");
  const [hasMore, setHasMore] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState<Pending | null>(null);
  const [failed, setFailed] = useState<{ p: Pending; message: string; canRetry: boolean } | null>(null);
  const [loadErr, setLoadErr] = useState<ApiError | null>(null);
  const [quoteFor, setQuoteFor] = useState<VendorCard | null>(null);
  const [requested, setRequested] = useState<Set<string>>(new Set());
  const [quoteDone, setQuoteDone] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    setMsgs(null);
    get<{ messages: Message[]; hasMore: boolean }>(`/api/chats/${chatKey}/messages`)
      .then((r) => live && (setMsgs(r.messages), setHasMore(r.hasMore)))
      .catch((e) => live && setLoadErr(e as ApiError));
    get<{ chats: ChatItem[] }>("/api/chats")
      .then((r) => live && setTitle(r.chats.find((c) => c.chatKey === chatKey)?.title ?? "Chat"))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [chatKey]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [msgs, sending]);

  async function loadOlder() {
    if (!msgs?.length) return;
    const r = await get<{ messages: Message[]; hasMore: boolean }>(`/api/chats/${chatKey}/messages?before=${msgs[0]!.id}`);
    setMsgs([...r.messages, ...msgs]);
    setHasMore(r.hasMore);
  }

  async function send(p: Pending) {
    setSending(p);
    setFailed(null);
    try {
      const r = await post<{ message: Message; reply: Message }>(`/api/chats/${chatKey}/messages`, { text: p.text, clientMsgId: p.clientMsgId });
      setMsgs((m) => [...(m ?? []).filter((x) => x.id !== r.message.id), r.message, r.reply]);
    } catch (e) {
      const err = e as ApiError;
      if (err.code === "paused") void refresh();
      // Busy/offline: the message is saved (or never left), so the same id can be retried safely.
      setFailed({ p, message: err.message, canRetry: ["ai_busy", "offline", "server_error"].includes(err.code) });
    } finally {
      setSending(null);
    }
  }

  function submit(t: string) {
    const clean = t.trim();
    if (!clean || sending) return;
    setText("");
    void send({ text: clean, clientMsgId: newClientId() });
  }

  const paused = user?.chatPausedUntil && new Date(user.chatPausedUntil) > new Date();
  const isService = chatKey.startsWith("service:");
  const quick = isService ? QUICK.service! : QUICK.assistant!;

  return (
    <div className="chat">
      <div className="chat-head">
        <div className="row between">
          <Link className="back" to="/chats">
            ‹ All chats
          </Link>
          {isService && <Link to={`/services/${chatKey.slice(8)}`}>Service page ›</Link>}
        </div>
        <h2 style={{ margin: 0 }}>{title}</h2>
        <p className="small muted" style={{ margin: 0 }}>
          Type in English, Tamil or Thanglish. Vivaha remembers what you say.
        </p>
      </div>

      <div className="chat-msgs" aria-live="polite">
        <ErrorBox error={loadErr} />
        {!msgs && !loadErr && <Loading />}
        {hasMore && (
          <button className="btn secondary small" onClick={loadOlder}>
            Show older messages
          </button>
        )}
        {msgs?.length === 0 && (
          <div className="bubble assistant">
            {isService
              ? `Vanakkam! Ask me anything about ${title.replace(" chat", "").toLowerCase()}: ideas, what to ask vendors, or sample photos.`
              : "Vanakkam! 🙏 I am Vivaha, your wedding planning helper for Thanjavur. To start, when is the wedding? If the date is not fixed, just tell me the month."}
          </div>
        )}
        {msgs?.map((m) => (
          <div key={m.id} className="msg-group">
            <div className={`bubble ${m.role === "user" ? "user" : "assistant"}`}>
              {m.text}
              <div className="meta">{formatWhen(m.createdAt)}</div>
            </div>
            {m.vendors && m.vendors.length > 0 && (
              <div className="vendor-cards">
                {m.vendors.map((v) => (
                  <VendorCardView key={v.id} v={v} onQuote={() => setQuoteFor(v)} requested={requested.has(v.id)} />
                ))}
              </div>
            )}
          </div>
        ))}
        {sending && (
          <>
            <div className="bubble user">{sending.text}</div>
            <div className="typing">Vivaha is typing…</div>
          </>
        )}
        {failed && (
          <div className="error">
            {failed.message}{" "}
            {failed.canRetry && (
              <button className="btn small" onClick={() => send(failed.p)}>
                Try again
              </button>
            )}
          </div>
        )}
        {quoteDone && <div className="ok">{quoteDone}</div>}
        <div ref={bottom} />
      </div>
      {quoteFor && (
        <ConsentSheet
          vendor={quoteFor}
          onClose={() => setQuoteFor(null)}
          onDone={(msg) => {
            setRequested((s) => new Set(s).add(quoteFor.id));
            setQuoteFor(null);
            setQuoteDone(msg);
          }}
        />
      )}

      <div className="chat-input">
        {paused ? (
          <div className="notice">Chat is paused until {formatWhen(user!.chatPausedUntil)} because many messages came very fast. Please wait a few minutes.</div>
        ) : (
          <>
            <div className="quick" aria-label="Quick replies">
              {quick.map((q) => (
                <button key={q} onClick={() => submit(q)} disabled={Boolean(sending)}>
                  {q}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit(text);
              }}
            >
              <textarea
                aria-label="Your message"
                placeholder="Type your message…"
                value={text}
                maxLength={2000}
                rows={1}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer: fine)").matches) {
                    e.preventDefault();
                    submit(text);
                  }
                }}
              />
              <button className="btn" type="submit" disabled={!text.trim() || Boolean(sending)}>
                Send
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

/** A vendor the AI suggested: name, usual budget and sample photos. No phone number, ever. */
function VendorCardView({ v, onQuote, requested }: { v: VendorCard; onQuote: () => void; requested: boolean }) {
  return (
    <div className="vendor-card">
      {v.images.length > 0 && (
        <div className="vendor-photos">
          {v.images.map((img) => (
            <img key={img.id} src={img.url} alt={img.caption ?? `${v.name} sample`} loading="lazy" />
          ))}
        </div>
      )}
      <div className="vendor-body">
        <div className="row between">
          <b>{v.name}</b>
          {v.isDemo && <span className="pill demo">Demo</span>}
        </div>
        <div className="small muted">
          {v.serviceName}
          {v.area ? ` · 📍 ${v.area}` : ""}
        </div>
        <div className="vendor-budget">
          {v.budgetRange ? (
            <>
              Usual budget: <b>{v.budgetRange}</b>
            </>
          ) : (
            <span className="muted">Budget: ask for a quote</span>
          )}
        </div>
        {v.images.length === 0 && <div className="small muted">Sample photos coming soon.</div>}
        {requested ? (
          <span className="ok small">✓ Quote requested</span>
        ) : (
          <button className="btn small" onClick={onQuote}>
            Get a quote
          </button>
        )}
      </div>
    </div>
  );
}
