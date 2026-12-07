# Vivaha remaining issues

Date: 7 December 2026.

## Needs warah (cannot be done from code)

| Issue | Why it is open | What is needed |
|---|---|---|
| **Repo is public** (critical) | Only the owner can change visibility. The weekly backup (Sunday 21:30 UTC, first on 13 Dec) uploads the whole database as an Actions artifact, readable by anyone on a public repo. | GitHub → vivaha-v1 → Settings → General → Danger Zone → Change visibility → Private. Treat the vendor notes already pushed as seen. |
| **Deploy these changes** | Deploying to production needs warah's go-ahead. | Run the "Deploy to Cloudflare" workflow (Actions tab), or say "deploy" in the project thread. No migration is needed. |
| **GitHub Actions not starting** | The CI run for `7320d15` ended in `startup_failure` with no jobs; no run appeared for `1ac415a`. Workflows are unchanged. | Check GitHub → Settings → Billing and Actions (spending limit, payment, or Actions disabled). If the repo goes private, Actions minutes on the free plan apply. |
| Backup report secrets (M6) | `backup.yml` needs `VIVAHA_URL` and `BACKUP_WEBHOOK_SECRET`; they are probably not set, so the job would end red and the health check would alert after ~8 days. | Add both GitHub secrets after the repo is private (or enable R2). |
| Real Google login never tested end to end | Turnstile blocks the automated browser. | On a phone: sign in, accept privacy, send a chat, log out, sign in on a second device, check the same chat is there. |
| Keep preview mode off in production (L5) | With preview on, 20 wrong passcodes lock everyone out for 10 minutes and the demo admin can read real chats. | Leave `DEMO_MODE` off on the live site. |
| R2 not enabled | Needs card details. Cloudinary covers photos, so this is optional. | Enable later if wanted, then re-run the deploy. |

## Not built, by decision

warah chose "only fixes and redesign" on 7 Dec 2026. These were also outside the V1 rules.

| Feature from the brief | What it would take |
|---|---|
| Vendor registration, approval, dashboard, services, packages, availability, portfolio uploads, quotations by vendors | A vendor role on Google login, vendor-owned records with ownership checks on every route, an approval flow in admin, and vendor screens. |
| Customer accepts or rejects a quote in the app; bookings, cancellation, booking history | `bookings` table linked to lead and quote, status flow, family and admin screens, notifications. |
| Commission percentage, calculation, pending/paid, dashboard | `commissions` table with a unique key per booking (no duplicates), excluded on cancellation, admin dashboard. Example rule: ₹50,000 × 10% = ₹5,000. |
| Admin sends text and images into a customer's chat | A `staff` message role (already in the web types), an admin composer, image picker from the library, push notification, and the AI told that staff spoke. |
| Image attachments from families, streaming replies, free-form "new conversation" threads | V1 chat is text-only with whole replies and fixed conversations (main plus one per service). |
| Post-wedding vendor ratings and reviews | Table exists (`vendor_ratings`); screens not built. |
| Password login and forgot password | Not planned: Google login only. |

## Known limitations

- The offline demo AI (local and preview mode) shows the first vendors on its list, not ones matching the request; the real AI picks from the service's list.
- Browser tests run locally against preview mode; they are not part of CI because CI has no Worker running. They must never be pointed at the live site.
- DJ, transport and return gifts have only sample vendors, which are now hidden from families. Until real vendors are added there, the AI says it has no vendor to suggest yet.
