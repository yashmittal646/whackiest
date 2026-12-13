# Weekly report on WhatsApp: design

Date: 2026-12-14. Status: proposed, awaiting the user's approval.

## Intent

Every Mirror user can get a designed PDF of their week (study, time-waste, sleep, posture, nudges) on WhatsApp:
on Sunday, prompted by Mirror, and any other time they ask. It should feel like the apps (Poster style: Anybody
and Schibsted fonts, butter/mint/pink/white pages, the eye) and read as one story on page 1.

It has to be free to run, and it must not break Mirror's promise that only your own devices can read your data.

## Goals

- A 4-page A4 PDF, Poster style, as drawn in `.superpowers/brainstorm/*/content/report-v2.html`:
  1. Your week (butter): study, time-wasters, sleep a night, each "on your usual" with a 4-week line; last
     week's challenge, checked.
  2. Day by day (mint): study/time-waste bars per day; best and hardest day; screen time and share wasted;
     phone against laptop share of wasted time; kinds of wasted time; the worst two hours.
  3. Your nights (pink): one eye per night with its length; average with usual bedtime and wake time; phone at
     night (pickups a day, first and last use); "What costs you sleep".
  4. How you held up (white): slouching %, desk breaks, blinks a minute, nudges that sent you back; the words
     that worked; next week's challenge.
- Sunday: after 18:00, the first time the phone sees a time-waster in front, a nudge card offers the report.
  If it never comes, a plain notification Sunday 20:00, and once more Monday 09:00.
- Any day: "Get my report on WhatsApp" on the phone's Report tab.
- Tapping either one builds the PDF on the phone, hands it to Mirror's server with a one-time code and opens
  WhatsApp with "My Mirror report: XXXX-XXXX" drafted to the bot. The user presses send; the bot replies with
  the PDF.

## Non-goals (for this version)

- The animated clip. A PDF can't animate in WhatsApp; a short clip may follow later.
- Building the report on Windows or in Chrome. The phone builds it (it has every device's records, exact sleep
  times and the WhatsApp app).
- Scheduled messages the bot starts itself (Meta charges for every one).
- Telling the user in WhatsApp anything beyond the PDF and two fixed replies (see Bot).

## Anti-goals (a failure even if it works)

- Mirror's server, or anyone without the user's devices, able to read their records.
- App or site names, smiling/frowning counts, or anything identifying in the PDF. (Kinds of time-waste only.)
- A cluttered report: each page keeps one headline and at most four blocks.
- Claims beyond the data: "associated with", not "caused"; nights counted; no grade or score of the person.

## Constraints

- Records are end-to-end encrypted (`shared/src/vault.ts`); network code lives only in `shared/src/cloud.ts`
  (the privacy gate in `dev/config.mjs` enforces it).
- WhatsApp: only Meta's WhatsApp Business Platform is allowed. A reply within 24 hours of the user's message is
  a free service message (about 1,000 free a month per bot number, then a small charge; check Meta's rate card).
- Supabase free plan: Edge Functions and Storage are available.
- Meta sees the finished PDF (WhatsApp business messages are not private from Meta). Say so in the app.

## Approaches considered

1. **The user's device builds it, the server only relays it (picked).** Data stays end-to-end encrypted until
   the person taps; the report can be drawn as HTML so it matches the apps. Cost: it needs the phone, and a
   report asked for from WhatsApp alone can't be made (the bot points to the app).
2. Server builds it. Instant and scheduled, but the server would have to read people's data. Rejected: breaks
   the main promise.
3. Paid scheduled WhatsApp template. Rejected: not free.
4. Phone shares the PDF straight into WhatsApp, no bot. Free and simplest, but no bot. Rejected by the user in
   favour of the drafted-message idea.

## How it works

### Numbers (shared, tested)

`shared/src/weekly.ts`, pure: `weeklyModel(rows, nights, extras, weekEnd)` returns every number the pages
show, from `dayRows` (all devices) plus the phone's exact sleep times and its nudge-line stats. Rules:
- The week is the 7 Mirror days (04:00 to 04:00) ending on the Sunday-to-Monday 04:00 boundary; asked for
  mid-week, it is the last 7 days.
- "On your usual" = against the average of up to the 4 weeks before, when 2 or more exist; otherwise against
  last week; otherwise nothing. Changes under 10 minutes a day read "about your usual".
- 4-week lines need 2 or more weeks; otherwise hidden.
- Phone against laptop: only from days with both devices; hidden under 3 such days.
- A block with no data is left out, never shown as zero.

### The challenge

`weekly.ts` picks one challenge from a fixed list, by which fits the week's data best, e.g. "Phone down by
23:00" (late phone use), "Time-wasters under N minutes a day" (over the limit), "A desk break every hour"
(few breaks), "Sit-up check" (slouching high). Stored on the phone with the week's date; next week's page 1
checks it from the records ("4 of 7 nights"). Wording lives in a JSON file like `nudge-lines.json`.

### The PDF

`shared/src/reporthtml.ts` turns the model into one HTML page (4 A4 pages, CSS page breaks), fonts embedded
as data URLs, charts as inline SVG. The phone prints it with `expo-print` (new dependency) to a PDF file.
Tests check the HTML contains no app or site names and leaves out empty blocks.

### Upload and code

`shared/src/cloud.ts` gains `uploadReport(config, account, pdf)`: a random 8-character code (base32, from the
crypto RNG), uploaded to a private Supabase Storage bucket `reports` as `<code>.pdf`. Storage policy: a
signed-in user may insert, nobody may read or list (only the server's function, with the service key).
Max 2 MB. One upload per user per 10 minutes.

### Bot (Supabase Edge Function `whatsapp`)

- `GET`: Meta's webhook verification (verify token).
- `POST`: checks Meta's `X-Hub-Signature-256` with the app secret (reject otherwise). For a text message:
  - with a code: fetch `<code>.pdf`; if missing or older than 30 minutes, reply "That code has expired. Tap
    Get my report in Mirror again."; else upload the PDF to WhatsApp media, send it as a document
    ("Mirror · week of 8–14 Dec.pdf"), and delete the file.
  - anything else: reply "Open Mirror and tap Get my report on WhatsApp."
- On every run, delete report files older than 30 minutes.
- Secrets (Supabase function secrets): `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_APP_SECRET`,
  `WHATSAPP_VERIFY_TOKEN`. The bot's number is public and goes in the app's config.

### Phone

- Kotlin `WatchService`: on Sunday after 18:00 (Report setting, default on), the first time a time-waster is
  in front and no report was made this week, a card "Your week is ready" with "Get my report" and "Later".
  "Get my report" opens Mirror with a `report` extra. Fallback notifications Sunday 20:00 and Monday 09:00.
- JS: builds the model and PDF, uploads it, opens `https://wa.me/<bot>?text=My%20Mirror%20report%3A%20<code>`
  with `Linking.openURL`. Shows a short "Making your report…" while it works, and errors in plain words.
- Report tab: the same button, any day; Settings: "Weekly report on Sunday" on/off.
- Privacy screen: one paragraph on what the report shares and with whom.

## What the user does once (Mirror can't)

Create a Meta developer app with WhatsApp, verify the business, add the bot's phone number (a SIM not already
on WhatsApp), set the webhook URL to the Edge Function, and give the four secrets to Supabase. Deploy the
function with the Supabase CLI. Mirror's code will come with written steps.

## Left to the builder

Exact challenge list and thresholds; SVG chart details; error wording; how the phone gets other devices'
packets for the week (the app already downloads them on sync).
