# Website Sales — field-sales app (India)

For selling websites to shops that **don't have one**. The app finds shops around the field agent with no website listed,
gives **directions**, shows the shop owner a sample site with their own name on it, asks **budget → package**, and saves a
**lead** with a written **summary for the owner**. **No real message is ever sent until the owner approves it.**

- Country: India · Currency: INR (₹, Indian digit grouping) · Language: English (Hindi slots ready in `public/i18n.js`)
- Zero npm dependencies: Node.js ≥ 22.5 built-in HTTP server + built-in SQLite; the Leaflet map library is bundled in `public/vendor`. No API keys needed to run.

## Roles

| Role | Can do |
|---|---|
| **Owner** (you) | Everything below, plus: read all booking summaries, approve/reject/edit every outgoing message, add admins |
| **Admin** | Add businesses (form, Google Maps link, "use my location", or CSV paste), assign shops to agents, add field agents |
| **Field agent** (staff or freelancer) | See nearby shops without a website, add ones they spot, open directions, run the visit, see their own visits and earnings |

## Only shops without a website

- Shops come from **OpenStreetMap** (free, no key): shops, restaurants, clinics and so on within the chosen distance that list no website. Chains are left out.
  The search point is rounded to about 500 m, so the agent's exact position is not sent.
- The map can be out of date. The agent confirms at the counter: **They already have a website** removes the shop from everyone's list.
- Agents and admins can add shops. The form asks "Do they have a website?" and refuses shops that do.
  A visit to a shop the agent added is marked for the owner to check before paying.
- Small areas may have few shops on OpenStreetMap; add those by hand.

## The visit flow (agent)

1. **Shops**: map and list of shops without a website, nearest first. **Slide to start work** goes on duty.
2. **Directions** opens Google Maps navigation (deep link, no API key).
3. **I am at the shop**, then four steps: show the sample website, ask the budget, choose a package, save the contact.
   *Call back later* and *They said no* are always one tap away. The phone's back button goes one step back.
4. The app records how far the agent was from the shop, as a light check that the visit happened.

## What you (owner) get

- **Leads** tab: today's visits, leads, wins, open pipeline (₹, year-1 value), and every booking's summary, e.g.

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
- **Approve** tab: every real message waits here as *pending approval*:
  - the booking summary to **your** WhatsApp (only if `OWNER_WHATSAPP` is set), and
  - a thank-you/follow-up to the **shop owner** (when the agent captured their mobile).

  You can edit, **Approve & send**, or **Reject**. Only the owner account can approve; a message can't be sent twice.
  In the default *manual* mode, approving opens WhatsApp on your phone with the text ready — you press send.

## Live tracking (Ola / Rapido style)

- Agents **slide to start work**. While on duty their phone sends GPS every ~15 s (points are queued if the network drops).
- The owner's **Today** page shows each agent as a moving dot with their trail, km travelled, visits and earnings today,
  plus an activity feed (went on duty, submitted a visit, new lead). Updates arrive instantly (Server-Sent Events).
- Location is recorded **only while on duty** and deleted after 30 days.
- ⚠ It's a website, not an installed app: phones pause websites in the background, so agents should keep the page
  open while riding (the app asks the phone to keep the screen on). The Android app keeps tracking with the screen off.

### Google Maps

Set the secret `GOOGLE_MAPS_API_KEY` and every map becomes a real Google Map:
- **Agent:** road route to the nearest shop on the map; the arrow button opens Google Maps turn-by-turn (two-wheeler mode).
- **Owner:** live agents on Google Maps with a **Traffic** toggle.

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
GPS jumps faster than 120 km/h are ignored. Per-visit caps: 15 km, 60 min. Change all of this in **More → Pay rates**.
**Payouts** shows what each agent is owed; pay them by UPI/cash, then press *Mark paid* to record it.

## Only people who can close deals

- Agents can't sign up on their own. They apply at **`/#/join`** (with the pay rates), and only the owner can approve them.
- Pay is weighted toward results: commission on signed shops is much bigger than visit pay.
- Team shows each agent's **close rate**; agents below the minimum (default 10% after 20 visits) are flagged for review.

## Design

Hand-painted Indian shop signs: enamel blue, marigold, Baloo 2 and Mukta (both also cover Hindi). Shops are drawn as little shopfronts
whose signboard stays blank until the owner says yes, then it is painted with the shop's name. The sample website is on a 3D phone the
agent can turn with a finger. Motion is switched off for people who set "reduce motion". Fonts are under the OFL, icons are Lucide (ISC).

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
4. **Settings → Networking → Generate Domain**. Build the team version of the Android app with that `https://…` address (see below).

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

`android-app/` builds the Android app. By default it **works by itself** on one phone, with no server.
For a team, build it with `APP_SERVER_URL=https://your-site.in`, so everyone shares the same data.
Full steps, phone battery settings and the Play Store checklist are in [android-app/README.md](android-app/README.md).
