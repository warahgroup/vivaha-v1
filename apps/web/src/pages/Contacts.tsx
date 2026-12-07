import { useState } from "react";
import { del, post } from "../api";
import { useLoad } from "../hooks";
import { NeedsLogin } from "../layout";
import { ErrorBox, Loading, PageHead } from "../ui";

type Contact = { id: string; name: string; relation: string; phone: string; whatsappUrl: string };
const RELATIONS = ["Bride", "Groom", "Bride's father", "Bride's mother", "Groom's father", "Groom's mother", "Planner", "Family", "Vendor", "Other"];

export function Contacts() {
  return (
    <NeedsLogin reason="Log in to keep your important wedding contacts in one place.">
      <Inner />
    </NeedsLogin>
  );
}

function Inner() {
  const { data, error, reload } = useLoad<{ contacts: Contact[] }>("/api/contacts");
  const [name, setName] = useState("");
  const [relation, setRelation] = useState(RELATIONS[0]!);
  const [phone, setPhone] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await post("/api/contacts", { name, relation, phone });
      setName("");
      setPhone("");
      void reload();
    } catch (e2) {
      setErr((e2 as Error).message);
    }
  }

  async function remove(c: Contact) {
    if (!window.confirm(`Remove ${c.name}?`)) return;
    await del(`/api/contacts/${c.id}`).catch((e) => setErr((e as Error).message));
    void reload();
  }

  return (
    <div className="page">
      <PageHead title="Emergency contacts" what="The people you may need fast on the wedding days. Tap WhatsApp to message them." />
      <ErrorBox error={error} retry={reload} />
      {!data ? (
        <Loading />
      ) : data.contacts.length === 0 ? (
        <p className="muted">No contacts yet. Add the bride, groom, parents and key vendors below.</p>
      ) : (
        <div className="list">
          {data.contacts.map((c) => (
            <div key={c.id}>
              <span className="stack" style={{ gap: 0 }}>
                <b>{c.name}</b>
                <span className="small muted">
                  {c.relation} · {c.phone}
                </span>
                <button className="linklike small" style={{ alignSelf: "flex-start" }} onClick={() => remove(c)}>
                  Remove
                </button>
              </span>
              <a className="btn green small" href={c.whatsappUrl} target="_blank" rel="noreferrer">
                WhatsApp
              </a>
            </div>
          ))}
        </div>
      )}

      <form className="card" onSubmit={add}>
        <h2>Add a contact</h2>
        <label className="field">
          Name
          <input type="text" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          Who is this?
          <select value={relation} onChange={(e) => setRelation(e.target.value)}>
            {RELATIONS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Mobile number
          <input type="tel" inputMode="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <ErrorBox error={err} />
        <button className="btn" disabled={!name.trim() || phone.replace(/\D/g, "").length < 10}>
          Add contact
        </button>
      </form>
    </div>
  );
}
