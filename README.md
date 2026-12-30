# CheezyWednesday Programming (werk-board)

Phone view of the class workouts from the Google Sheet "WEEKLY OVERVIEW PROGRAMMING".

The app is fully static. The workouts live in `public/data.json`, which Claude refreshes from the sheet after each programming week and pushes to this repo. Vercel redeploys on every push, so no Google keys are needed.

## Files

- `public/index.html` the board (week bar, day strip, WOD A / WOD B / Notes)
- `public/warmups.json` 10-min warm-ups per day, app only (not in the sheet): `{ "Fall 2026": { "8": [Mon..Sun] } }`
- `public/data.json` `{ "updated": "...", "tabs": { "Fall 2026": [[...rows A–H...]] } }`, the raw cell values of each cycle tab
- `public/img/days.json` `{ "pool": ["/img/days/1.jpg", ...] }` pictures shown above each day, picked at random per day (same for everyone on a date, no repeats within a week)
- `public/sw.js` keeps the last loaded copy for when the gym has no signal
- `vercel.json` serves `public/` as is, no build step

## Weekly update

After the week is written to the sheet, ask Claude to update the Werk Board. Claude reads the current cycle tab, rewrites `public/data.json` and pushes. Vercel is live about a minute later.

## On the phone

Open the Vercel URL in Safari → Share → **Add to Home Screen**.

The URL is public. To lock it, turn on Vercel → Settings → Deployment Protection.

## Scores (Pia and Henning)

Each day has a score field for Pia and one for Henning. To share them between phones, add a store once:
Vercel → Project → Storage → Create → **Upstash for Redis** (free) → connect it to this project → redeploy.
`api/scores.js` picks up the injected `KV_REST_API_URL` / `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_*`). Without a store, scores are kept on each phone only.

## 1RMs

Tap **1RM** in the header to enter Pia's and Henning's 1RMs (kg). Any line with a lift and a percentage (e.g. `3 Front Squat 74%`, `Back Squat at 82`, `80-83-90%` under a lift) shows each person's load, rounded to 2.5 kg. Tap a load chip to jump to that lift's 1RM. Stored in the same Upstash store via `api/maxes.js`.

## Feedback (every day)

Every programmed day shows a "Feedback for Claude" box under the notes: one note per day, autosaved via `api/feedback.js` (same Upstash store), key `<tab>|<week>|<Day>` (e.g. `Winter 2026|4|Monday`). `GET /api/feedback` returns all notes (older weekly notes have the key `<tab>|<week>`), `?week=<key>` one note. "Send to Coach" saves the note and queues it via `api/send.js` (Redis hash `coach_sent`, needs the publish code once). The scheduled Claude task "Coach feedback to sheet" runs every evening, reads `GET /api/send?hours=26` and works each sent note into that day's Notes in the sheet. If `COACH_FIRE_URL` and `COACH_FIRE_TOKEN` (an API trigger) are set in Vercel, the task also starts right away.

## Approve for CrossFit Werk (Sundays)

This app runs one week ahead of class (you test each week first). Every Sunday shows a CrossFit Werk card for the week you just tested. "Approve & publish" sends that week from `data.json` to the Werk app, where members see it. The first time, enter the code set as `PUBLISH_CODE` in the Werk project on Vercel; the phone remembers it. `api/publish.js` talks to `https://crossfit-werk.vercel.app`, or to `WERK_URL` if set on this Vercel project. Unpublishing is done in the Werk app.

## Video links (explosive days)

On explosive days (focus Expl / Plyo, the B-week Fridays), plyo movements in WOD A get a "▶ Video" link. By default it opens a YouTube search for "<movement> technique". To use a specific video, add it to `public/videos.json`, e.g. `{ "Depth Drop": "https://www.youtube.com/watch?v=..." }` (keys are the movement names in `EXPLOSIVE` in index.html).

## iPhone widget

`widget/werk-widget.js` (also served at `/widget.js`) is a Scriptable widget showing today's workout. It follows the app's one-week-ahead schedule; widget parameter `class` shows the class week instead.

## Week as plain text (for AI assistants)

`/week` serves the week Henning and Pia are training now as plain text, so any AI assistant can read it from the link. `/week?next=1`, `/week?week=5`, `&tab=Fall%202026` and `&format=json` are also supported. It reads `data.json` and `warmups.json`, so it changes whenever the app does.
