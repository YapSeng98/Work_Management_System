import { dueFromText, hashId, itemId, parseLooseDate, rankItem, refsIn, sortItems } from "./common";
import type { BriefItem, BriefMeeting, ItemKind, Owner, ParsedBrief, Priority } from "./types";

/**
 * Reader for a summary in numbered (or ##, or emoji) sections, each a markdown table:
 *
 *   Daily Mailbox Summary — 29 Dec 2026
 *   Note: …                                   → "Note from your summary"
 *   1. Action Required
 *   | Priority | Sender | Subject | One-line summary / action |
 *   |---|---|---|---|
 *   | 🔴 Critical | Alex Tan | Re: [T-900111] Portal issue | Confirm the rollback plan today |
 *   2. Waiting on Others … 3. Meetings (| Time | Meeting | …) … 4. FYI … 5. Low priority
 *
 * The Designer's sorting rules (review/mock/brief-redesign-2026-12/README.md, Logic 1–5):
 *   1. a heading decides the place for the lines under it (numbered headings count);
 *   2. a table row is one item; its columns are found by their header names, in any order; the header row and |---| are never items;
 *   3. a line goes to Meetings only with a time or a meeting word;
 *   4. everything else is "not recognised", never guessed into a place;
 *   5. text before the first heading is the note from the summary, not an item.
 */

type Place = "pending" | "todo" | "waiting" | "fyi" | "meetings";

// Meetings first, so "Today's Meetings" is never To-do (CR S1). Each pattern is the start of a heading's words.
const HEADINGS: [RegExp, Place][] = [
  [/^(today'?s )?(meetings?|calendar|schedule)\b/, "meetings"],
  [/^(action required|actions? needed|pending (you|on me)|needs? (my )?reply|reply needed|replies? needed|decisions? (required|needed)|my actions?)\b/, "pending"],
  [/^(to ?do( today)?|today'?s (actions?|tasks?|to ?dos?)|today)\b/, "todo"],
  [/^(waiting|chase|follow[- ]?ups?|pending (others|customer|on others))\b/, "waiting"],
  [/^(fyi|for (your )?information|low priority|automated|newsletters?|no action( needed)?)\b/, "fyi"],
];
// an unmarked line is a heading only as one of these whole phrases (CR S2: "Today is quiet: 2 actions." is a note, not a heading)
const WHOLE = new Set(["action required", "actions required", "action needed", "actions needed", "pending you", "needs reply", "needs your reply", "reply needed",
  "replies needed", "decision required", "decisions required", "my actions", "to do", "todo", "to do today", "today", "today's actions", "today's tasks",
  "waiting", "waiting on others", "waiting for others", "waiting on customer", "chase", "follow up", "follow-ups", "follow ups", "fyi", "for information",
  "for your information", "low priority", "automated", "no action", "no action needed", "meetings", "meeting", "meetings today", "today's meetings",
  "meeting & schedule", "meetings & schedule", "meeting and schedule", "meetings and schedule", "calendar", "today's calendar", "schedule", "today's schedule"]);
const TIME_RE = /\b\d{1,2}[:.]\d{2}\b|\b\d{1,2}\s?(am|pm)\b/i;
const MEETING_RE = /\b(meeting|call|sync|invite|teams|zoom|webex|stand-?up|go\/no-go|review session|workshop)\b/i;

/** "1. Action Required", "## 2) Waiting on others", "📅 Meetings", "FYI:" → its place; null when the line isn't a heading. */
export function headingOf(line: string): { place: Place; text: string; kind: ItemKind } | null {
  if (line.startsWith("|")) return null;
  const marked = /^(#{1,6}\s*|\d{1,2}[.)]\s+|[^\p{L}\p{N}\s"'(\[])/u.test(line) || /[:：]\s*$/.test(line);
  const text = line.replace(/^#{1,6}\s*/, "").replace(/^\d{1,2}[.)]\s*/, "").replace(/^[^\p{L}\p{N}]+/u, "").replace(/[:：]\s*$/, "").replace(/\s*\(\d+\)$/, "").trim();
  if (!text || text.length > 48) return null;
  const t = text.toLowerCase().replace(/’/g, "'");
  if (!marked && !WHOLE.has(t)) return null;
  for (const [re, place] of HEADINGS) {
    if (!re.test(t)) continue;
    // "Meetings & Email Summary — 29 Dec 2026" is a title, not the Meetings heading: a heading carries no date or dash clause
    if (place === "meetings" && (/[—–]/.test(t) || parseLooseDate(text))) return null;
    const kind: ItemKind = place === "waiting" ? "follow_up" : place === "fyi" || place === "meetings" ? "fyi" : /repl/.test(t) ? "reply" : /decision/.test(t) ? "decision" : "action";
    return { place, text, kind };
  }
  return null;
}

const cellsOf = (row: string) => row.replace(/^\|/, "").replace(/\|\s*$/, "").split("|").map((c) => c.trim());
const isRule = (row: string) => /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/.test(row);
const COLS: [keyof Cols, RegExp][] = [
  ["priority", /priority|urgency|severity|level/],
  ["time", /^(time|when|date|start)/],
  ["sender", /sender|from|who|organi[sz]er|owner|requester/],
  ["subject", /subject|title|item|topic|meeting|email|thread/],
  ["summary", /summary|action|note|detail|description|status|next/],
];
interface Cols { priority?: number; time?: number; sender?: number; subject?: number; summary?: number }
/** A table's header row: which column holds what (by name, any order). */
function columnsOf(cells: string[]): Cols | null {
  const cols: Cols = {};
  cells.forEach((c, i) => {
    const t = c.toLowerCase();
    for (const [k, re] of COLS) if (cols[k] === undefined && re.test(t)) { cols[k] = i; break; }
  });
  return Object.keys(cols).length >= 2 ? cols : null;
}
// a table with no header row: the usual order, Priority | Sender | Subject | Summary (Time | Meeting in Meetings), as many as there are
function byPosition(cells: string[], place: Place): Cols {
  if (place === "meetings") return cells.length >= 2 ? { time: 0, subject: 1, ...(cells.length >= 3 ? { sender: 2 } : {}), ...(cells.length >= 4 ? { summary: 3 } : {}) } : { subject: 0 };
  const pri = /^\W*(critical|high|medium|low|p[1-4]|urgent|normal)\b/i.test(cells[0] ?? "");
  const rest = pri ? cells.length - 1 : cells.length, o = pri ? 1 : 0;
  const cols: Cols = pri ? { priority: 0 } : {};
  if (rest >= 3) Object.assign(cols, { sender: o, subject: o + 1, summary: o + 2 });
  else if (rest === 2) Object.assign(cols, { subject: o, summary: o + 1 });
  else Object.assign(cols, { subject: o });
  return cols;
}
const FIELD_RE = /^(action|decision|next(?: step)?|timeline|deadline|due):\s*(.*)$/i;
function addDetail(item: BriefItem, line: string) {
  const f = line.match(FIELD_RE);
  if (f && /^(timeline|deadline|due)$/i.test(f[1])) item.timeline = f[2];
  else if (f) item.action = f[2];
  else item.summary = [item.summary, line].filter(Boolean).join(" ");
  if (item.owner === "me" && !item.due) item.due = dueFromText(`${item.timeline ?? ""} ${item.summary ?? ""} ${item.action ?? ""}`);
  Object.assign(item, rankItem(item));
}
function priorityOf(text: string | undefined, fallback: Priority): Priority {
  const t = (text ?? "").toLowerCase();
  if (/critical|\bp1\b|urgent/.test(t)) return "critical";
  if (/high|\bp2\b/.test(t)) return "high";
  if (/medium|\bmed\b|\bp3\b|normal/.test(t)) return "medium";
  if (/low|\bp4\b/.test(t)) return "low";
  return fallback;
}

/** Numbered / emoji section headings that we know, with at least one markdown table under them. */
export function looksLikeSectionBrief(text: string): boolean {
  const lines = text.split("\n").map((l) => l.trim());
  return lines.some((l) => headingOf(l) !== null) && lines.some((l) => l.startsWith("|") && !isRule(l) && columnsOf(cellsOf(l)) !== null);
}

export function parseSectionBrief(text: string): ParsedBrief {
  const lines = text.split("\n").map((l) => l.trim());
  let first = lines.findIndex((l) => l.length > 0);
  const title = first >= 0 && !headingOf(lines[first]) ? lines[first] : "Daily Brief";
  if (first >= 0 && headingOf(lines[first])) first -= 1;                     // no title line: the first heading is read as a heading
  const date = parseLooseDate(title);
  const items: BriefItem[] = [];
  const meetings: BriefMeeting[] = [];
  const unrecognised: string[] = [];
  const note: string[] = [];
  let section: { place: Place; text: string; kind: ItemKind } | null = null;
  let cols: Cols | null = null;
  let lastTagged: BriefItem | null = null;                                   // the "[High] …" item the next plain lines belong to

  for (let n = first + 1; n < lines.length; n++) {
    const line = lines[n];
    if (!line) continue;
    const h = headingOf(line);
    if (h) { section = h; cols = null; lastTagged = null; continue; }
    if (!section) { note.push(line.replace(/^note:\s*/i, "")); continue; }    // before the first heading: the summary's own note
    if (line.startsWith("|")) {
      lastTagged = null;
      if (isRule(line)) continue;
      const cells = cellsOf(line);
      if (!cols) {
        const next = lines.slice(n + 1).find((l) => l.length > 0) ?? "";
        const header = isRule(next) ? columnsOf(cells) : null;               // markdown: the header row is the one a |---| rule follows
        if (header) { cols = header; continue; }                             // the header row is never an item
        cols = byPosition(cells, section.place);                             // no header row (CR S3): the first row is data
      }
      if (!cols || cells.every((c) => !c)) { unrecognised.push(line); continue; }
      const at = (k: keyof Cols) => (cols![k] !== undefined ? cells[cols![k]!] || undefined : undefined);
      if (section.place === "meetings") {
        const when = at("time") ?? cells.find((c) => TIME_RE.test(c)) ?? "";
        const what = at("subject") ?? cells.find((c) => c && c !== when) ?? "";
        if (!TIME_RE.test(when) && !MEETING_RE.test(`${what} ${line}`)) { unrecognised.push(line); continue; }
        const extra = [at("sender"), at("summary")].filter(Boolean).join(" — ");
        meetings.push({ id: hashId(when + what), when, title: extra ? `${what} · ${extra}` : what });
        continue;
      }
      items.push(itemOf(section, { priority: at("priority"), sender: at("sender"), subject: at("subject"), summary: at("summary"), row: line }));
      continue;
    }
    // a line that is not a table row: a time or meeting word in Meetings is a meeting; "[High] …" is an item; the rest is not guessed
    if (section.place === "meetings" && (TIME_RE.test(line) || MEETING_RE.test(line))) {
      const m = line.match(/^(.*?\b\d{1,2}[:.]\d{2}(?:\s?(?:am|pm))?|.*?\b\d{1,2}\s?(?:am|pm))\s*[-–—:·]?\s*(.*)$/i);
      meetings.push({ id: hashId(line), when: m && m[2] ? m[1].trim() : "", title: m && m[2] ? m[2].trim() : line });
      continue;
    }
    const tagged = section.place !== "meetings" ? line.match(/^\[(critical|high|medium|low)\]\s*(.+)$/i) : null;
    if (tagged) { lastTagged = itemOf(section, { priority: tagged[1], subject: tagged[2], row: line }); items.push(lastTagged); continue; }
    if (lastTagged && section.place !== "meetings") { addDetail(lastTagged, line); continue; }   // CR S5: a tagged item's own detail lines
    unrecognised.push(line);
  }

  return {
    format: "sections",
    title,
    date,
    items: sortItems(items),
    meetings,
    counts: [],
    note: note.join(" ").trim() || undefined,
    unrecognised,
  };
}

function itemOf(
  section: { place: Place; text: string; kind: ItemKind },
  r: { priority?: string; sender?: string; subject?: string; summary?: string; row: string },
): BriefItem {
  const place = section.place;
  const priority = priorityOf(r.priority, place === "fyi" ? "low" : "medium");
  const owner: Owner = place === "waiting" ? "others" : place === "fyi" ? "fyi" : "me";
  const subject = r.subject?.trim();
  const title = subject || r.summary || r.row.replace(/\|/g, " ").replace(/\s+/g, " ").trim();
  const refs = refsIn(`${subject ?? ""} ${r.summary ?? ""}`);
  const due = place === "todo" ? "Today" : owner === "me" ? dueFromText(`${r.summary ?? ""} ${subject ?? ""}`) : "";
  const ownerReason =
    owner === "others" ? `Waiting on others (“${section.text}” in your summary)` : owner === "fyi" ? `FYI (“${section.text}” in your summary)` : `“${section.text}” in your summary`;
  return {
    id: itemId(refs, title),
    kind: section.kind,
    priority,
    title,
    subject,
    from: r.sender || undefined,
    summary: r.summary || undefined,
    refs,
    owner,
    ownerReason,
    due,
    ...rankItem({ priority, owner, kind: section.kind, due }),
  };
}
