# SkillSwap — Peer Skill Exchange & Time Credits

A single-file web app where students teach what they know, learn what they need, and pay each
other in **time credits**. Everything (marketplace, wallet, bookings, ratings, mentor desk) runs in
the browser and survives a page refresh.

**Files**

| File | What it is |
|---|---|
| `index.html` | The whole app — HTML, CSS and JS inlined. This is the file you deploy. |
| `README.md` | This note. |

---

## 1. Roll number

**2601040010** is already baked into the app. It shows in the header badge on every screen and in the
large card on the landing page — no setup step, and it appears the same way on any device or in an
incognito window.

The value lives on line 1073 of `index.html`:

```js
var DEFAULT_ROLL = '2601040010';
```

Two things worth knowing:

- A roll number typed into the badge at runtime is stored in that browser and **overrides** this
  value. *Reset demo data* does not clear it; retype the correct number, or clear the site data, if
  you ever see a stale one.
- If you rebuild from `src/` with `build.py`, the same constant in `src/app.js` is the one that ends
  up in `index.html`.

## 2. What is built

**Demo members** — 7 in total. **Tanvi Deshmukh** is the landing-page default: a brand-new member on
exactly **10 credits** with an empty ledger, no bookings, no offers and no ratings — the persona for
demonstrating that a new member starts at 10 and for a first booking. The other six carry the demo
history (past sessions, ratings, balances between 6 and 11).

**Skill Marketplace** — 16 seeded offers, each with title, mentor, category, level
(Beginner/Intermediate/Advanced), duration (30 or 60 min), credit cost (1–5), average rating with
rating count, and open-slot count. Search matches title **or** mentor name; category and level
filters combine with search; sorting by credit cost (low/high) and rating (high/low). Offers with no
open slots show **Fully Booked** and cannot be booked. Your own offers show **Your offer** and are
blocked.

**Credit Wallet** — every member starts at 10 credits. The wallet shows the balance, a reconciliation
line (`10 starting + ledger net = balance`), totals earned/spent/refunded, and the full ledger with
date, type, details, the booking ID it belongs to, the amount and the running balance. CSV export
included.

**Session Booking** — offers carry dated slots; each slot takes exactly one learner. Booking deducts
credits immediately, writes a ledger row and returns a unique booking ID (`BK-XXXXXX`). Five blocks,
each with its own message: not enough credits, slot taken, slot in the past, 3 active bookings
already, overlapping session, plus the self-booking block.

**My Sessions** — every booking with ID, skill, mentor, time, credits and status. Status moves
Booked → Completed (by the mentor) or Booked → Cancelled (by the learner). Cancelling is allowed only
while Booked: **2+ hours before start = 100% refund, inside 2 hours = 50% rounded down**. Cancelling
frees the slot and writes a refund row. Completed sessions can be rated once (1–5 stars) and the
offer's average updates.

**Mentor Desk** — create an offer (title, category, level, duration, cost, description, one or more
future slots) with validation that rejects empty or invalid entries. The desk lists bookings on your
offers sorted by start time, and lets you mark a Booked session Completed **only after its start
time**; the credits then move to your wallet with a ledger row. Cancelled sessions can never be
completed.

**Interface** — NVIDIA-inspired: black canvas, the #76b900 green, square geometry (2 px corners), hairline
dividers, uppercase micro-labels and heavy headlines. Dark is the default; the header toggle switches to
a light variant that keeps the same green-and-square system.

**Also included** — demo member switcher (no sign-in), "Picked for you" recommendations
from the categories you have booked, a top-mentors leaderboard, ledger CSV export, and two reset
controls in the footer:

- **Start fresh (all at 10)** — blank slate: all six members at exactly 10 credits, empty ledgers,
  no bookings, no ratings. The 16 offers and their upcoming slots stay, so the marketplace is still
  full. This is the state to show if someone asks to see a fresh start.
- **Reload demo data** — restores the seeded history (past sessions, ratings, balances between 6 and
  11) used for the guided demo.

## 3. How the rules are enforced

All rules live in one file (`logic.js` inside the source zip) so the wallet and the ledger cannot
disagree:

- `balanceOf()` is **derived** as `10 + sum(ledger for that member)` — never stored — so a balance
  that does not match its ledger is impossible by construction.
- Credits leave the learner at booking time (`booking` row), reach the mentor only at completion
  (`earning` row), and come back on cancellation (`refund` row). No other code path touches credits.
- The refund is computed in one place: `pct = hoursToStart >= 2 ? 100 : 50`, then
  `refund = pct === 100 ? cost : Math.floor(cost / 2)` — the floor is what makes a 5-credit session
  refund 2 and a 1-credit session refund 0.
- Slot release is tied to the booking ID, so cancelling twice cannot free a slot twice or refund
  twice.

## 4. Demo script (matches the brief's self-test table)

Start by clicking **Reload demo data** in the footer, so every scenario below has the state it needs.

1. **Landing** — roll number **2601040010** is in the header and in the card on the landing page.
2. **Marketplace** — search `python`, filter Languages + Beginner, sort by credits low→high. The
   *Physics Numericals* card shows **Fully Booked**; your own offers show **Your offer**; clicking
   either explains why it cannot be booked.
3. **Book** — as Aravind, book *French for Travel* (2 credits): balance 7 → 5, a booking row appears in
   the wallet, and the modal shows a `BK-` ID.
4. **Four blocks, one member each**
   - *Booking limit*: as **Zubeen**, book *Resume & LinkedIn Review* (1), *Chess Opening Traps* (2),
     *French for Travel* (2) → 3 active, 3 credits left. A fourth booking is refused with
     "Booking limit reached: you already have 3 active bookings."
   - *Not enough credits*: as **Farhan**, book *Data Structures* (5) → balance 1. *Calculus* (4) is then
     refused with "Not enough credits: this session costs 4 and your balance is 1."
   - *Own offer*: as **Aravind**, click a card marked **Your offer** → "You can't book your own offer."
   - *Past slot*: open *Public Speaking Drills* — yesterday's slots are greyed and labelled **PAST**;
     *Python Basics* shows a **TAKEN** slot.
5. **Cancel, both tiers** — as **Aravind**: cancel *French for Travel* (future) → **100% refund of 2**;
   cancel *Public Speaking Drills* (started 90 minutes ago, 3 credits) → **50% refund of 1**, the
   floor of 1.5. Cancelling again is refused, and the freed slot reopens in the marketplace.
6. **Complete** — as **Merin Chacko**, *Mentor Desk* shows the session Aravind booked; **Mark completed**
   credits her 3 credits. Sessions that have not started show a disabled button instead.
7. **Rate** — as **Aravind**, *My Sessions* has one completed, unrated session: rate it once; a second
   rating is refused.
8. **Refresh** — reload the page: balances, bookings, ratings and offers are unchanged.
9. **Fresh start** — the footer's *Start fresh (all at 10)* gives every member exactly 10 credits with
   an empty ledger; *Reload demo data* brings the history back.

## 5. Deploying (any static host, ~2 minutes)

The app is one static file with no build step and no backend.

**Netlify Drop** — go to `app.netlify.com/drop`, drag the folder containing `index.html` onto the
page, and you get a public URL. Open it in an incognito window to confirm it needs no sign-in.

**Vercel** — `npx vercel` in the folder, or drag the folder onto `vercel.com/new`; keep the default
static preset.

**GitHub Pages** — push `index.html` to a repository, then *Settings → Pages → Deploy from branch →
main / (root)*. The site appears at `https://<user>.github.io/<repo>/`.

Because it is a single file, `file://` also works for a local demo.

## 6. Known issues and limits

- **Data is per browser.** Storage is `localStorage`, so each browser profile has its own copy. Two
  devices do not share a marketplace; a private window starts from the seed data. This is the trade-
  off the brief allows ("browser local storage is enough"), and it keeps the app a single static
  file with no server to run.
- **Time is real time.** Slots in the seed are relative to the moment the demo data is created, so a
  seed made today shows slots for the next week. Press *Reset demo data* to regenerate them around
  the current time.
- **No offer editing/deleting.** Offers can be created but not edited or removed; only a full reset
  clears them.
- **Single currency rounding.** 50% refunds floor to whole credits, so a 1-credit session refunds 0.
  This is the brief's rule, applied consistently.
- **Passwords/accounts** do not exist by design — the brief asks for switchable demo members, so
  anyone can act as any member.

## 7. AI tools used

Built with the **Sarvam AI assistant** (code generation, plus a Node test suite and headless-browser
checks written alongside it). No other generator, template or third-party library was used: the app
is hand-written HTML/CSS/JS with no dependencies and no CDN calls.
