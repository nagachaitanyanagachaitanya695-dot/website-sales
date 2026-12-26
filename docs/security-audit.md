# Security audit — 26 Dec 2026

Checked against a common "14 holes in vibe-coded apps" list. Only holes 1, 2 and 8 of that list were
available, so the rest were checked against the usual items on such lists.

| # | Hole | Result |
|---|------|--------|
| 1 | Admin pages open to anyone | **Safe.** Every `/api` route names the roles allowed, checked on the server before the handler runs. Hiding a tab in the app is not what protects it. Tested. |
| 2 | Change the ID in the URL (IDOR) | **Safe.** Agents' bookings and earnings use the logged-in user's id, never one from the URL. A business assigned to another agent returns "not found". |
| 8 | Make yourself admin at signup | **Safe.** `/api/apply` saves only named fields; role is always `agent` and only the owner approves. Admins cannot create or edit admins or the owner. Tested. |
| – | Prices / pay set by the phone | **Safe.** Pay, commission and package prices are worked out on the server from saved settings. |
| – | Secrets in code or git history | **Safe.** Scanned all commits: no keys. `.env` and the database are git-ignored. |
| – | XSS (script injection) | **Safe.** No `innerHTML`; strict Content-Security-Policy. |
| – | CSRF | **Safe.** JSON-only requests + `SameSite=Strict` cookie. |
| – | SQL injection | **Safe.** All queries use placeholders. |
| – | Real messages sent without approval | **Safe.** Only the owner can approve the outbox. |

## Fixed in this audit

1. **Logins could not be cancelled.** A stolen phone stayed logged in for weeks, even after a PIN reset. Now a new PIN, or switching an account off, logs that person out of every phone.
2. **Rate limits behind a host's proxy.** On Railway/Render every visitor looks like the proxy, so the join-form limit would have been shared by everyone. Set `TRUST_PROXY=1` when hosted.
3. **PIN guessing across many numbers.** Added a per-network limit (30 wrong PINs an hour) on top of the per-number lock.
4. **Easy PINs.** 1111, 1234, 9876 and similar are refused when a PIN is set.
5. **HSTS header** sent on HTTPS so phones always use the secure address.

## Still worth knowing

- **Fake GPS.** An agent with a GPS-spoofing app could fake a visit. Limits: pay only within 300 m of the shop, at most 15 km and 60 min per visit, jumps over 120 km/h ignored, and the owner reviews payouts. Check the Payouts page before paying.
- **Lock-out nuisance.** Someone who knows a phone number can lock that account for 10 minutes by typing wrong PINs. Annoying, not a break-in.
- **Google Maps key** is sent to logged-in users (Google requires it). In Google Cloud, restrict it to your website's address.
- This was an AI-assisted review, not a guarantee. Before handling many customers' data, get a human security review.
