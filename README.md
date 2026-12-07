# Website Sales — field-sales app (India)

Admins add businesses by **city and area**, field agents see the **shops near them**, get **directions**,
ask the owner **two questions** (budget → package), and submit. Each submission becomes a **booking/lead**
with a written **summary for the owner**. **No real message is ever sent until the owner approves it.**

- Country: India · Currency: INR (₹, Indian digit grouping) · Language: English (Hindi slots ready in `public/i18n.js`)
- Zero dependencies: Node.js ≥ 22.5 built-in HTTP server + built-in SQLite. No API keys needed to run.

## Roles

| Role | Can do |
|---|---|
| **Owner** (you) | Everything below, plus: read all booking summaries, approve/reject/edit every outgoing message, add admins |
| **Admin** | Add businesses (form, Google Maps link, "use my location", or CSV paste), assign shops to agents, add field agents |
| **Field agent** (staff or freelancer) | See nearby shops sorted by distance, open directions, run the visit, see their own visits |

## The visit flow (agent)

1. **Nearby** — shops within 1–25 km of the agent's GPS, nearest first (falls back to city/area lists if GPS is off).
2. **Directions** — opens Google Maps navigation to the shop (deep link, no API key).
3. **Start visit**
   - **Question 1 — "What is your budget?"** Pick a band (Under ₹10,000 … Above ₹1,00,000, Not sure) or type an exact amount.
   - **Question 2 — "Which package?"** Website · WhatsApp Bot · Call Answering. Each card shows price and a ✓ *Fits budget* / *Above budget* tag.
   - Optional owner name, mobile, notes, follow-up date.
4. **Submit booking** (or *Call back later* / *Not interested*). The app records where the agent was (distance from shop) as a light check that the visit happened.

## What you (owner) get

- **Bookings** tab: today's visits, leads, wins, open pipeline (₹, year-1 value), and every booking's summary, e.g.

  ```
  New field visit — Interested
  Business: Glow Unisex Salon (Salon)
  Location: Indiranagar, Bengaluru
  1) Budget: ₹10,000 – ₹25,000
  2) Package: WhatsApp Bot — setup ₹4,999 + ₹999/month
  Contact: Meena, 9000000003
  Agent: Ravi (freelancer)
  Agent was 12 m from the shop when submitting
  ```
- **Approvals** tab: every real message waits here as *pending approval*:
  - the booking summary to **your** WhatsApp (only if `OWNER_WHATSAPP` is set), and
  - a thank-you/follow-up to the **shop owner** (when the agent captured their mobile).

  You can edit, **Approve & send**, or **Reject**. Only the owner account can approve; a message can't be sent twice.
  In the default *manual* mode, approving opens WhatsApp on your phone with the text ready — you press send.

## Package menu & prices

Edit `src/catalog.js`. **The prices there are examples** — replace them with your real rates.

| Package | Setup | Monthly |
|---|---|---|
| Business Website | ₹9,999 | ₹499 |
| WhatsApp Bot | ₹4,999 | ₹999 |
| Call Answering | ₹2,999 | ₹1,499 |

## Run it

```bash
cp .env.example .env        # fill OWNER_PHONE and SESSION_SECRET
npm start                   # http://localhost:3000 — first start creates your owner login
npm run seed:demo           # optional: 6 demo Bengaluru shops + demo agent 9000000002 / PIN 2222
npm test
```

## Secrets — never in code or chat

`SESSION_SECRET`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` (and `OWNER_PIN` if you use it) go in your hosting
provider's secret settings. `.env` is git-ignored; only `.env.example` (empty values) is committed.

## Turning on automatic WhatsApp sending (later)

1. Set up a WhatsApp Business number in Meta's WhatsApp Cloud API.
2. Set `MESSAGING_PROVIDER=whatsapp_cloud`, and add `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID` as **secrets**.
3. The server must be able to reach `graph.facebook.com`.
4. Note: Meta only delivers free-text messages inside a 24-hour window after the customer messages you;
   first-contact messages need an approved template. Approval in this app still applies either way.

## Hindi (later)

Add translations under `hi` in `public/i18n.js`; missing keys fall back to English. A language switch only needs `localStorage.lang = 'hi'`.
