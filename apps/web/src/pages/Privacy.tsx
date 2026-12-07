import { PageHead } from "../ui";

/** Plain-language privacy policy. DRAFT: the owner must review before launch. */
export function Privacy() {
  return (
    <div className="page">
      <PageHead title="Privacy policy" what="What Vivaha keeps, why, and how to delete it. Written in plain words." />
      <div className="card">
        <h2>What we keep</h2>
        <ul style={{ margin: 0, paddingLeft: 20 }}>
          <li>Your Google name, email and photo, to log you in.</li>
          <li>Your mobile number, only if you add it.</li>
          <li>Your chats with Vivaha, and the wedding details found in them (date, venue, guests, budget, likes and decisions).</li>
          <li>Your checklist, contacts you add, and meeting requests.</li>
        </ul>
      </div>
      <div className="card">
        <h2>Why we keep it</h2>
        <p>To plan your wedding with you, remember what you told us on any device, and get quotes from vendors when you ask.</p>
        <p>Vivaha staff can read chats to help you, fix mistakes and keep the service safe.</p>
        <p>Chat messages are processed by an AI service to write replies. We send only what is needed for the reply.</p>
      </div>
      <div className="card gold">
        <h2>Vendors</h2>
        <p>
          We never give your details to a vendor unless you tap <b>“Yes, share my details”</b> for that vendor. We do not sell your data.
        </p>
      </div>
      <div className="card">
        <h2>How long we keep it</h2>
        <p>We keep your data until after your wedding. Then Vivaha staff archives it and deletes it after a review.</p>
      </div>
      <div className="card">
        <h2>Delete your data</h2>
        <p>Go to Profile, then “Delete my data”. You are logged out at once and everything is deleted within 7 days.</p>
      </div>
      <p className="small muted">Last updated December 2026.</p>
    </div>
  );
}
