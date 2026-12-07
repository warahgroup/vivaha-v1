import { useState } from "react";
import { Link } from "react-router";
import { NeedsLogin } from "../layout";
import { PageHead } from "../ui";
import { MeetingSheet } from "./Services";
import { IconPhone } from "../icons";

/** Talk to a person. No phone number is shown: staff calls the family back. */
export function Expert() {
  return (
    <NeedsLogin reason="Log in so Vivaha staff knows who to call.">
      <Inner />
    </NeedsLogin>
  );
}

function Inner() {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  return (
    <div className="page">
      <PageHead title="Talk to a Vivaha expert" what="Want to talk to a person instead of the chat? Pick a time and a Vivaha wedding expert will call you." />
      {done ? (
        <div className="ok">{done}</div>
      ) : (
        <button className="btn big" onClick={() => setOpen(true)}>
          <IconPhone size={18} /> Ask an expert to call me
        </button>
      )}
      <div className="card">
        <h2>When is this useful?</h2>
        <ul style={{ margin: 0, paddingLeft: 20 }}>
          <li>You want advice on the whole wedding plan.</li>
          <li>You are unsure which vendor to pick.</li>
          <li>Something went wrong with a booking.</li>
        </ul>
        <p className="small muted">
          For quick questions, the <Link to="/chats/assistant">Vivaha chat</Link> answers right away.
        </p>
      </div>
      {open && (
        <MeetingSheet
          title="When should we call?"
          onClose={() => setOpen(false)}
          onDone={(m) => {
            setOpen(false);
            setDone(m);
          }}
        />
      )}
    </div>
  );
}
