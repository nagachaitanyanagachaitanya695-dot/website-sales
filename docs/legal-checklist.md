# Legal checklist

What the app now does by itself, and what only you can do. This is careful preparation, not a lawyer's opinion.
Nobody can promise "fully legal" from code alone: it also depends on how the business is run.

## The app does this by itself

| Rule | What the app does |
|---|---|
| Say who is responsible | Nobody can agree, apply or go on duty until the owner's business name and contact are filled in. They are shown to everyone. |
| Clear notice | `#/privacy`, in English and Hindi, open without logging in. States each purpose, who receives data, how long it is kept, and rights. |
| Real agreement | Separate tick, never pre-ticked. If the notice version changes, everyone is asked again. |
| Shop owner's agreement | Without the tick "the owner said yes", the name and number are not saved at all. No call button before that. |
| Stop | At the visit, by the owner's tools, on the public page without a login, or by replying STOP on WhatsApp. Stop always wins, also over messages already waiting. |
| A person approves every message | Unchanged. The message names the business and says how to stop. |
| Keep only as long as needed | Location 30 days. Not a customer 12 months. Applications 6 months. Customers and pay 8 years. Log 3 years. Deleted by the app. |
| Limits on tracking | Only on duty, only after agreement, ends by itself after 12 hours. |
| Copy, erase, close account | Partners do it themselves. The owner has tools for shop owners. |
| Adults only | 18+ tick for applicants and partners. |

## Only you can do this

**Before anyone except you uses it**
- [ ] Open More, then Privacy and data. Check the business name, contact person, number and email. They are public.
- [ ] Each freelancer signs `docs/field-partner-terms-draft.md`. Employees need an appointment letter instead.
- [ ] Teach partners to read the question to the owner aloud and tick honestly. They earn a bonus when an owner gives a
      number, so spot-check by asking a few owners.
- [ ] Run a shared server on HTTPS, with keys saved as secrets.

**When money starts coming in**
- [ ] Register the business as your CA advises (sole proprietor is usually simplest; Udyam registration is free).
- [ ] GST: ask the CA when you must register. Then show prices with GST and give proper invoices.
- [ ] TDS on partners' commission, and yearly income tax: ask the CA.
- [ ] Written order for each shop: what they get, price, monthly fee, how to cancel, refund.

**Messages and calls**
- [ ] Do not make bulk sales calls or SMS from ordinary 10-digit numbers. TRAI's 2025 rules move promotional calls to the
      140 series and need registration. Calling back an owner who asked you to is a different thing; keep the record.
- [ ] WhatsApp through Meta's official API: use approved templates outside the 24-hour window, and set
      `WHATSAPP_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN` so STOP works. From your own phone, add each STOP by hand.

**Maps**
- [ ] The free OpenStreetMap pictures are for light use. For a growing team set `MAP_TILE_URL` to a paid provider or use
      a Google Maps key. Keep the map credit visible.
- [ ] Do not copy shop lists out of Google Maps into the app. Google's terms do not allow it.

**Dates**
- [ ] Until 13 May 2027 the older IT Act rules on privacy (SPDI Rules 2011) still apply; after that the DPDP Act duties
      apply in full. The app is built for the stricter one.
- [ ] Before that date ask a lawyer: (1) does Rule 8 make us keep some data and logs for at least one year even when
      someone asks us to erase, (2) do 30 days for location and instant erasure still fit, (3) is the Hindi notice right,
      and which other languages do we need?

## What this is based on

Law-firm and government summaries found by search in December 2026. The official Gazette text could not be opened from
the build environment, so a lawyer should check the wording against it. The retention periods (12 months, 8 years and so
on) are our own careful choices, not numbers copied from one law. The Hindi text was written by an AI and needs a native
reader. If the breach plan (`docs/breach-response.md`) is ever needed, check the current deadlines first.
