# Daily Brief

Paste your daily AI mailbox summary ("Daily Work Brief") and the app sorts it into
what's pending you, what you're waiting on others for, meetings and FYI — then
take the items you'll handle into **My Tasks**. Everything is stored in Supabase
behind a login.

## Setup

Daily Brief shares the **Planner app's Supabase project** (`rleqtargnhpsojfpegtf`):
you sign in with your Planner username and password, and **Take** creates a real
task in the Planner.

1. Run [`supabase/schema.sql`](supabase/schema.sql) once in that project's SQL Editor.
   It only adds `brief_*` tables (with Row Level Security); Planner tables are untouched.
   Planner sync works without it — until it's run, pasted briefs and history are kept
   in the browser instead.
2. `.env` holds the project URL and publishable key (public by design — the same key
   ships in the Planner's own bundle).

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check + production build
npm run lint
npm test         # regression tests (made-up sample briefs in src/lib/brief/fixtures) + the Lumen kit check
```

### The look (Lumen)

The app uses the **Lumen** design shared with the Planner and the Knowledge app (approved 24 Dec 2026):
`src/styles/lumen/` holds byte copies of the shared tokens, components, shell and local fonts (no font
host; `tests/lumen-kit.test.mjs` pins their sha1), loaded in a low cascade layer by `lumen-layer.css`.
`src/styles/brief.css` is the Daily Brief's own part; resets of Lumen's own rules go in its
`@layer lumen-guard`, never unlayered. Dark or light: the saved choice (sun / moon button), else the
device's; `index.html` sets it before any script loads, so there's no flash. No starfield, and reduced
motion stops every animation.

**End-to-end check** (laptop 1366, phones 390 and 360, dark and light; signed in, with a fake
Supabase answered inside the page; Playwright is not a dependency, so point `PW_DIR` at a local copy):

```sh
VITE_SUPABASE_URL=https://stub.supabase.test VITE_SUPABASE_ANON_KEY=stub vite build --outDir /tmp/brief-build
PW_DIR=<folder with node_modules/playwright> node e2e/lumen.e2e.mjs --build /tmp/brief-build --out /tmp/brief-e2e --shots
```

Pushing to `main` deploys to GitHub Pages via `.github/workflows/deploy.yml`.

### Your AI prompt

**Copy my prompt** / **My prompt** on the Today paste card keep your own AI prompt in
`brief_settings` (your account; the browser until that table exists), so you can copy it
from any device. Until one is saved, the editor starts from a generic template with
`<YOUR NAME>`-style placeholders — personal details never live in this public repo.
**Add data section** appends the JSON section the app reads best (`AI_INSTRUCTIONS`).

### Data kept

Whenever a new brief is saved (and whenever the app opens), briefs older than 30 days,
dismissed items older than 90 days and history older than 180 days are deleted, and pasting the same brief twice
keeps one copy. **History → Clear all data** wipes briefs, dismissed items and history
(and, if you confirm, the tasks Daily Brief created in the Planner).

### How it talks to the Planner

- Tasks are written **only through the Planner's `sync_push()` RPC** — the path its own
  devices use — so field edit times and revisions stay consistent. New tasks send only
  the fields they fill (title, notes, state, priority, due); ticking done sends `state`;
  delete is the Planner's soft delete (`deleted`). See `src/lib/planner.ts`.
- No link table: a task's id is derived from the account + brief item (the Planner's own
  `uuidFrom` pattern), so taking an item again targets the same task, and its notes end
  with a `— Daily Brief · <Quadrant> · <brief>` line. **Keep that line's start stable** —
  the Planner uses it to badge these tasks. My Tasks lists Planner tasks carrying it, so
  titles, due dates and done state edited in the Planner show up here, and tasks ticked
  done anywhere close automatically ("Closed today").
- **Edit in My Tasks** (✏️): title, due date, priority, group and notes. Only the fields
  that changed are pushed (`sync_push` with `base_rev`), and the "— Daily Brief" footer is
  always kept exactly once (a footer typed into the notes is dropped). Deleting a task
  soft-deletes it in the Planner and its item becomes takeable again on Today / History.
- Live updates: Realtime on the `brief_*` tables plus the Planner's `sync_signals`
  (bumped on every task change from any device).

## How it's put together

| Path | What it does |
| --- | --- |
| `src/App.tsx` | Auth gate: setup notice → sign-in → workspace |
| `src/Workspace.tsx` | Today / My Tasks / History and all handlers |
| `src/components/Shell.tsx` | Lumen shell: rail + top bar (laptop), top row + tab bar with Paste brief (phone), theme, sign out |
| `src/lib/brief/` | Analyses a pasted brief: `jsonFormat` (structured block), `ownershipFormat` (Section A/B/C report), `priorityFormat` (Critical/High/Medium report), `execFormat` (Executive Work Brief), `dailyFormat` (older Daily Work Brief) |
| `src/lib/prompt.ts` | Generic prompt template and the "add data section" helper |
| `src/lib/db.ts` | All Supabase reads/writes (brief_* tables, Planner tasks via sync_push) |
| `src/lib/planner.ts` | Planner bridge: username login, priority / due / notes mapping, push items |
| `src/lib/supabase.ts` | Supabase client from `VITE_SUPABASE_*` env vars |
| `supabase/schema.sql` | `brief_*` tables + RLS, for the Planner's Supabase project |
| `src/components/` | Paste box, brief view (HUD, Pending you, side panels), item row and detail sheet, My Tasks, History, login |
| `src/lib/theme.ts` | Dark / light: saved choice, else the device's (same rule as the head script in `index.html`) |
| `e2e/` | End-to-end check of the Lumen look and every function, on a fake Supabase (see above) |

### How a brief is analysed

Press **Paste brief** (top bar on a laptop, the button in the tab bar on a phone; with no brief
yet the box is already open on Today) and paste — it's analysed as soon as it's pasted and saved
to the `briefs` table. **Copy my prompt** and **My prompt** sit under the box. These layouts are understood, tried in order:

1. **Structured JSON block** — most reliable. Either this app's schema (`items`, with
   owner, urgency, waiting_on, category, why, risk, due date, Top rank, suggested reply)
   or the simpler `work_items` one (priority P1–P4, category, subject, required_action,
   status, due_date, source). The date and a "Top 5 Recommended Actions" list are taken
   from the report text around the JSON when the JSON leaves them out.
2. **Ownership report** — My actions (Section A), Team actions (B), Waiting on customer (C),
   Escalations, Aging items, Top 10 / Today priorities, Executive summary — with or without
   the "SECTION A/B/C" prefixes, in any letter case, with or without markdown. The brief's
   own split decides ownership: A → *Pending you*, B → *Owned by your team* (not your task),
   C → *Waiting on others* (or an "awaiting customer" badge when A/B also own it). Also read:
   *What changed today* (listed in the AI summary; named items get a "Changed today" badge),
   *Important new emails to note* (→ FYI), *Decision support / … engagements* ("Engagement"
   badge, owner from its Owner field) and *Completed / no longer my action* (→ Completed;
   offers "Mark done in Planner" when a Planner task is still open). Your name is read from
   the brief ("Required Action From …") to tell your Top-10 rows from colleagues'.
3. **Priority report** — Critical / High / Medium / Other pending actions, Emails requiring
   my reply, Possible actions requiring verification, Waiting on customer, Waiting on team,
   Decisions Support summary, support-ticket summary, meetings (lines or Title/Time blocks)
   and a Top 5 list (used when the AI leaves out the JSON). Each item keeps its email trail:
   subject, last sender, last received, folder, To/CC, age, and action confidence.
4. **Executive Work Brief** — the earlier `=====`-divided report (Requires my response,
   Escalations, Open support incidents, UAT tracker, Customer follow-up, Risks, Top 10,
   Personal attention). Tables pasted as tab-separated text are reconstructed, and every
   mention of the same ticket (or the same thread, by subject keywords) is merged into one item.
5. **Daily Work Brief** — the earlier emoji-section layout.

Items are grouped as:

- **Possible — verify first** — "possible" actions (ownership unclear), kept out of
  *Pending you* until checked.
- **Pending you** — items where the next move is yours, ranked by priority tag,
  the brief's Top 5, and deadline wording ("EOD", "ASAP", "end of week"). Today opens with a
  panel of the brief's numbers (taken so far, pending you, to do today, meetings, waiting) and
  the brief's own AI summary; tap an item's title for its detail (suggested reply with Copy,
  Edit & take, and exactly what goes to the Planner).
- **Waiting on others** — items in "Waiting for Customer" or whose action is to chase / track sign-off.
- **Meetings** and **FYI** (no action; also anything listed under "Closed").

Each item gets a Do / Schedule / Delegate / Later quadrant. **Take** creates a Planner
task (priority from urgency, due date from the brief, details in its notes) and links it;
**✕** saves to `brief_dismissed`; both are logged to `brief_history`.

### Built on your stored history

- **Live** — the app subscribes to Supabase Realtime and refetches whenever any of
  the four tables changes, so other tabs and devices stay in sync without a refresh.
- **Pending since** — an item whose ticket number appeared in an earlier brief shows
  the date it was first seen.
- **Already taken** — an item counts as taken if an open task came from the same item
  *or shares a ticket number*, so a reworded follow-up in tomorrow's brief isn't taken twice.
  A completed task whose item comes back can be reopened with **Take again**.
- **Carried over** — items that were yours in an earlier brief (last 14 days), that you
  neither took nor dismissed, and that today's brief no longer mentions (by ticket, id or
  title) are listed under *Pending you* with the date they came from. Only an item's most
  recent mention counts, so anything a newer brief completed or reassigned is not carried.
- **History** — *Earlier items* (what the Archive tab used to be, folded in on 24 Dec 2026):
  every earlier item (mine, the team's or waiting on others) that today's brief no longer
  mentions, grouped by brief date with "Deletes in N days", searchable and filterable by owner;
  any of them can be taken into the Planner. Briefs — and so their earlier items — are deleted
  after 30 days. Also the last 7 days' numbers, every past brief (**View** reopens it on Today),
  the full activity log, all read from the database, and **Clear all data**.
- *Possible — verify first*, *Owned by your team*, *FYI*, *Carried over* and *Completed* sit
  under **Also in this brief** on Today: tap a count to open that list.
