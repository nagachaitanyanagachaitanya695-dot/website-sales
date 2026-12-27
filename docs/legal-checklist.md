# Legal checklist for review

This app is built to support privacy and consent. It is not legal advice, and it is not yet
approved for real people. A lawyer or chartered accountant should review the points below
before launch.

## What is built

| Area | What the app does | Where it is recorded |
|---|---|---|
| Privacy notice | Plain-English notice at `#/privacy`, shown to everyone (signed in or not). Marked as a draft until `LEGAL.draft` is set to `false` in `public/legal.js`. | Version string in `public/legal.js` and `src/legal.js` |
| Field partner agreement | Agents must agree to location tracking before using the app. Withdrawing from the Me tab stops duty and asks again next time. | `users.tracking_consent_at`, `users.tracking_consent_version` |
| Applicants | The apply form needs a tick for the privacy notice. | `applications.consent_at`, `applications.consent_version` |
| Shop owners | Follow-up messages are queued only if the owner agreed at the shop (tick box on the visit form). | `bookings.owner_agreed_contact` |
| Do not contact | Any "do not contact" number gets no queued message, and pending messages to it are cancelled. Approval re-checks this. | `contact_optouts` |
| Erase shop owner | Owner tools erase the name, number and notes from every visit and shop, and replace the text of messages. Sent messages stay in the log, anonymised. Adds the number to "do not contact". | `bookings`, `businesses`, `outbox`, `audit_log` |
| Erase location history | Owner tool deletes an agent's location points and start points. Pay and visit records are kept. | `locations`, `duty_sessions`, `bookings` (location columns cleared) |
| Copy of data | A field partner can see what the app holds about them (Me → Privacy). The owner can look up a shop owner's number and see its data. Contact details of shop owners are not shown to field partners. | `audit_log` (`data_copy_self`, `data_copy_contact`) |
| Audit log | Records consent, withdrawal, opt-outs and erasures, without the personal data itself. | `audit_log` |
| Retention | Location points older than 30 days are deleted every 6 hours. | `src/tracking.js` (`RETENTION_DAYS`) |

Every message still needs a person to approve it before it is sent (existing rule).

## Fill in before launch

- `public/legal.js`: company name, privacy email, grievance officer, retention for visits, leads and pay (`[period to be set after legal review]`), and `draft: false`.
- Bump `LEGAL_VERSION` in `src/legal.js` and `LEGAL.version` in `public/legal.js` whenever the notice text changes. Field partners will be asked to agree again.
- Set up the hosting provider's secrets and backups (see the security notes in the README).

## Questions for the lawyer or CA

1. Is the field partner's agreement enough for location tracking, or does the freelancer contract also need a tracking clause? Are they employees or contractors?
2. How long should visit, lead and pay records be kept (income tax, GST and TDS rules)? The notice currently has a blank.
3. Do follow-up WhatsApp messages to shop owners who agreed in person meet the WhatsApp Business policy and TRAI's DND rules? Do phone calls need separate consent?
4. What must the DPDP Act notice say, and does the business need a named grievance officer or data protection contact?
5. What is the breach procedure, and who reports to the Data Protection Board and to affected people, and within what time?
6. Google Maps and OpenStreetMap: what attribution and storage limits apply to the data the app keeps?
7. Google Play: background location needs a justification, a privacy policy URL and a declaration in the Play Console. Are the wording and the screens enough?
8. Does the owner have to keep a record of processing?

## Drafts for review

- `docs/breach-response.md`: what to do if data leaks. Deadlines still to be filled in.
- `docs/field-partner-terms-draft.md`: clauses for field partners. Employee or contractor is still to be decided.

## Known gaps (not built yet)

- No public unsubscribe link, and the app does not read incoming WhatsApp replies. A "STOP" must be recorded by a person with the owner tools.
- The notice and screens are in English only (Hindi later).
- Copies of data are shown on the screen as text. There is no file download yet.
