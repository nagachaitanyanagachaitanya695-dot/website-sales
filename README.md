# Website Sales — field-sales app (India)

Admins add businesses by **city and area**, field agents see the **shops near them**, get **directions**,
ask the owner **two questions** (budget → package), and submit. Each submission becomes a **booking/lead**
with a written **summary for the owner**. **No real message is ever sent until the owner approves it.**

- Country: India · Currency: INR (₹, Indian digit grouping) · Language: English (Hindi slots ready in `public/i18n.js`)
- Zero npm dependencies: Node.js ≥ 22.5 built-in HTTP server + built-in SQLite; the Leaflet map library is bundled in `public/vendor`. No API keys needed to run.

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

## Live tracking (Ola / Rapido style)

- Agents tap **GO ON DUTY**. While on duty their phone sends GPS every ~15 s (points are queued if the network drops).
- The owner's **Live map** shows each agent as a moving dot with their trail, km travelled, visits and earnings today,
  plus an activity feed (went on duty, submitted a visit, new lead 🎉). Updates arrive instantly (Server-Sent Events).
- Location is recorded **only while on duty** and deleted after 30 days.
- ⚠ It's a website, not an installed app: phones pause websites in the background, so agents should keep the page
  open while riding (the app asks the phone to keep the screen on). True background tracking needs an Android app — a possible next step.

### Google Maps

Set the secret `GOOGLE_MAPS_API_KEY` and every map becomes a real Google Map:
- **Agent:** road route to the nearest shop with an Ola-style chip — "🛵 8 min · 2.1 km to Glow Salon" — and a **Navigate** button that opens Google Maps turn-by-turn (two-wheeler mode).
- **Owner:** live agents on Google Maps with a **🚦 Traffic** toggle.

Setup (≈10 minutes, needs a Google Cloud account with billing on):
1. Google Cloud Console → create a project → enable **Maps JavaScript API** and **Directions API**.
2. Credentials → create an API key → restrict it to your website address (HTTP referrers) and to those two APIs.
3. Put it in your host's **secret** settings as `GOOGLE_MAPS_API_KEY` (never in code or chat). Restart.

Cost: Google gives a monthly free allowance per API; beyond it each map load / route is charged. Routes are only
re-requested after the agent moves 300 m, to keep this low. Without a key the app uses a free OpenStreetMap map automatically.
The key is sent only to logged-in users, but it is a browser key — that's why the website restriction in step 2 matters.

## Agent pay (petrol + time + results)

Calculated automatically for every visit and frozen at that moment (settings changes only affect new visits):

| Part | Default | Who |
|---|---|---|
| Petrol & upkeep per km (from the GPS trail) | ₹103/litre ÷ 45 km/l + ₹0.50 = **₹2.79/km** | everyone |
| Time (ride + visit) | ₹120/hour, max 60 min per visit | freelancers (staff optional) |
| Visit fee | ₹20 | freelancers |
| Lead bonus (interested + mobile given) | ₹50 | freelancers |
| **Commission when you mark the booking Won** | **10% of the setup fee** (₹1,000 on a website) | freelancers |

Checks: the agent must submit **within 300 m of the shop**, otherwise the visit pays ₹0 and shows "needs review" (you can set the amount by hand).
GPS jumps faster than 120 km/h are ignored. Per-visit caps: 15 km, 60 min. Change all of this in **Settings**.
**Payouts** shows what each agent is owed; pay them by UPI/cash, then press *Mark paid* to record it.

## Only people who can close deals

- Agents can't sign up on their own. They apply at **`/#/join`** (with an earnings calculator), and only the owner can approve them.
- Pay is weighted toward results: commission on signed shops is much bigger than visit pay.
- Team shows each agent's **close rate**; agents below the minimum (default 10% after 20 visits) are flagged for review.

## Animations & 3D

Draggable 3D package cube on the login page (tilt your phone too), 3D tilt cards with light glare, staggered entrances,
count-up numbers, button ripples, gliding map markers, confetti when a shop says yes. All pure CSS/JS, light on budget phones,
and switched off automatically for people who set "reduce motion" on their phone.

## Package menu & prices

Edit `src/catalog.js`. **The prices there are examples** — replace them with your real rates.

| Package | Setup | Monthly |
|---|---|---|
| Business Website | ₹9,999 | ₹499 |
| WhatsApp Bot | ₹4,999 | ₹999 |
| Call Answering | ₹2,999 | ₹1,499 |

## Run it

```bash
cp .env.example .env        # fill OWNER_PHONE
npm start                   # http://localhost:3000 — first start creates your owner login
npm run seed:demo           # optional: 6 demo Bengaluru shops + demo agent 9000000002 / PIN 2222
npm test
```

## Put it online (Railway)

1. Railway → **New Project → Deploy from GitHub repo** → `website-sales`. `railway.json` and `Dockerfile` set up the rest.
2. **Variables**: add `OWNER_PHONE` (your 10-digit mobile) and `OWNER_PIN` (4–8 digits, not an easy one).
3. Right-click the service → **Attach volume**, mount path `/data`. Your bookings live here. The app refuses to start without it.
4. **Settings → Networking → Generate Domain**. That `https://…` address is what agents type in the Android app.

Other hosts: run the `Dockerfile` with a permanent disk, set `DATABASE_FILE` to a path on it, and set `TRUST_PROXY=1`.
If `SESSION_SECRET` is not set, the app makes one and keeps it beside the database.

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

## Android app for field agents

`android-app/` wraps this website in an Android app (Capacitor) whose GPS keeps running with the
screen off while an agent is on duty. Build it with `APP_SERVER_URL=https://your-site.in npm run build:debug`.
Full steps, phone battery settings and the Play Store checklist are in [android-app/README.md](android-app/README.md).
