// The numbered-section summary with markdown tables (QA 2026-12-30, the owner's "after I paste I can't add the task into
// Planner"). The three pastes are QA's made-up ones (qa/paste-bug-20261230/pastes): v1 "Daily Mailbox Summary", v2 a title that
// starts "Meetings & …", v3 an un-numbered "📅 Meetings" heading. Every figure below is read off the paste by hand.
import { describe, expect, it } from "vitest";
import { parseBrief } from "./index";
import v1 from "./fixtures/sections-v1.md?raw";
import v2 from "./fixtures/sections-v2.md?raw";
import v3 from "./fixtures/sections-v3.md?raw";
import daily from "./fixtures/daily.txt?raw";

const by = (b: ReturnType<typeof parseBrief>, owner: string) => b.items.filter((i) => i.owner === owner);
const titles = (b: ReturnType<typeof parseBrief>, owner: string) => by(b, owner).map((i) => i.title);

describe.each([
  ["v1 (Daily Mailbox Summary)", v1, "Daily Mailbox Summary — 29 Dec 2026"],
  ["v2 (a title starting 'Meetings & …')", v2, "Meetings & Email Summary — 29 Dec 2026"],
  ["v3 (an un-numbered '📅 Meetings' heading)", v3, "Daily Mailbox Summary — 29 Dec 2026"],
])("numbered sections with tables: %s", (_name, text, title) => {
  const b = parseBrief(text);
  it("is read as sections, with its title and date", () => {
    expect(b.format).toBe("sections");
    expect(b.title).toBe(title);
    expect(b.date?.getFullYear()).toBe(2026);
    expect(b.date?.getMonth()).toBe(11);
    expect(b.date?.getDate()).toBe(29);
  });
  it("puts the three Action Required rows in Pending you, by priority, with sender and summary from their columns", () => {
    expect(titles(b, "me")).toEqual([
      "Re: [T-900111] Portal - Issue Encountered After Deployment",
      "RE: System error encountered after approver approved recurring request",
      "UAT sign-off for release 7.3",
    ]);
    const [crit, high, med] = by(b, "me");
    expect([crit.priority, crit.from, crit.refs, crit.due, crit.quadrant]).toEqual(["critical", "Alex Tan, Decisions Support", ["T-900111"], "Today", "do"]);
    expect(crit.summary).toBe("Users cannot submit forms since the 28 Dec release; confirm the rollback plan today");
    expect([high.priority, high.from, high.quadrant]).toEqual(["high", "Workflow Support", "schedule"]);
    expect([med.priority, med.from, med.due]).toEqual(["medium", "Priya Raman", "This week"]);
  });
  it("puts Waiting on Others in Waiting, FYI and Low priority in FYI", () => {
    expect(titles(b, "others")).toEqual(["[INC9000123] Report export timeout"]);
    expect(by(b, "others")[0].from).toBe("Ben Lim");
    expect(titles(b, "fyi").sort()).toEqual(["Automated reminders, weekly digest, out-of-office reply", "Planned maintenance on 2 Jan"]);
    expect(b.items).toHaveLength(6);
  });
  it("finds exactly the one real meeting: a time and a title, never a table header, '|---|' or an action row", () => {
    expect(b.meetings.map((m) => [m.when, m.title])).toEqual([["10:00", "Release 7.3 go/no-go · Sara Koh — Bring the defect list"]]);
  });
  it("keeps the intro as the note from the summary, never an item, and leaves nothing unrecognised", () => {
    expect(b.note).toMatch(/^The mailbox search indicates more messages than could be individually verified/);
    expect(b.items.some((i) => /mailbox search/.test(i.title))).toBe(false);
    expect(b.unrecognised).toEqual([]);
  });
  it("gives each item a stable id (the Take / dismiss key)", () => {
    expect(new Set(b.items.map((i) => i.id)).size).toBe(6);
    expect(parseBrief(text).items.map((i) => i.id)).toEqual(b.items.map((i) => i.id));
  });
});

describe("section rules (the Designer's Logic 1-5)", () => {
  it("a Calendar section: lines with a time are meetings; a line with neither a time nor a meeting word is not recognised", () => {
    const b = parseBrief(
      [
        "Today — 30 Dec 2026",
        "## Action required",
        "| Subject | Priority | Action |",
        "|:---|:---:|---|",
        "| Approve the hotfix deploy | 🔴 High | Approve before 3 pm today |",
        "## Calendar",
        "- 09:30 Daily stand-up",
        "- 2 pm Vendor call",
        "- Lunch with the team at the usual place",
      ].join("\n"),
    );
    expect(b.format).toBe("sections");
    expect(b.items.map((i) => [i.title, i.priority, i.summary, i.owner, i.due])).toEqual([["Approve the hotfix deploy", "high", "Approve before 3 pm today", "me", "Today"]]);
    expect(b.meetings.map((m) => [m.when, m.title])).toEqual([["09:30", "Daily stand-up"], ["2 pm", "Vendor call"]]);
    expect(b.unrecognised).toEqual(["Lunch with the team at the usual place"]);
  });
  it("columns are matched by name in any order; a 'To do' heading is today's", () => {
    const b = parseBrief(["Summary 30 Dec 2026", "2) To do", "| One-line summary | Sender | Subject |", "|---|---|---|", "| Send the RCA draft | Me | RCA for INC1234567 |"].join("\n"));
    expect(b.items.map((i) => [i.title, i.from, i.summary, i.refs, i.due, i.quadrant])).toEqual([["RCA for INC1234567", "Me", "Send the RCA draft", ["INC1234567"], "Today", "do"]]);
  });
  it("a paste with no title still reads its first heading", () => {
    const b = parseBrief(["1. Action Required", "| Priority | Subject |", "|---|---|", "| High | Reply to the auditor |"].join("\n"));
    expect([b.title, b.items.map((i) => i.title)]).toEqual(["Daily Brief", ["Reply to the auditor"]]);
  });
  it("free text with no headings gives no items and no meetings (the app then says which lines it didn't recognise)", () => {
    const b = parseBrief("Hi, here is my day.\nSent the weekly report.\nWill look at the vendor issue tomorrow.");
    expect([b.items.length, b.meetings.length]).toEqual([0, 0]);
  });
});

describe("the old daily layout keeps working, with the meeting rules", () => {
  it("the existing daily fixture reads as before", () => {
    const b = parseBrief(daily);
    expect(b.format).toBe("daily");
    expect(b.items.length).toBeGreaterThan(0);
  });
  it("a title starting 'Meetings & …' is not the Meetings heading; '[High] …' items are still read", () => {
    const b = parseBrief(["Meetings & Email Summary — 29 Dec 2026", "🟠 Action Required", "[High] Jane Tan — Approve the cut-over plan", "Action: approve today"].join("\n"));
    expect(b.items.map((i) => i.title)).toEqual(["Approve the cut-over plan"]);
    expect(b.meetings).toEqual([]);
  });
  it("a numbered heading ends the Meetings section; lines without a time or a meeting word are never meetings", () => {
    const b = parseBrief(["Daily Work Brief — 29 Dec 2026", "🔵 Meeting & Schedule", "Today 2:00 PM", "Design review", "2. Notes", "a line that is not a meeting", "another line"].join("\n"));
    expect(b.meetings.map((m) => [m.when, m.title])).toEqual([["Today 2:00 PM", "Design review"]]);
  });
});

// The Code Reviewer's probes (cr-2026-12-30-paste-fix): the old reader's tolerated variants and the new reader's edges
describe("CR 2026-12-30: old-reader variants and reader edges", () => {
  const meet = (b: ReturnType<typeof parseBrief>) => b.meetings.map((m) => [m.when, m.title]);
  const action = "Daily Work Brief — Tue 29 Dec 2026\n🔴 Action Required\n[High] Approve the change request CR-4410\nNeeds sign-off by EOD\n";
  it("M1: title-first meetings pair as before (the title, then its time)", () => {
    const b = parseBrief(action + "🔵 Meeting & Schedule\nVendor demo\n14:00 - 15:00\nBudget review\n16:00 - 16:30");
    expect([b.format, meet(b)]).toEqual(["daily", [["14:00 - 15:00", "Vendor demo"], ["16:00 - 16:30", "Budget review"]]]);
    expect(b.items.map((i) => [i.title, i.due])).toEqual([["Approve the change request CR-4410", "Today"]]);
  });
  it("M1: time-first meetings pair as before", () => {
    const b = parseBrief(action + "🔵 Meeting & Schedule\n14:00 - 15:00\nVendor demo\n16:00 - 16:30\nBudget review");
    expect(meet(b)).toEqual([["14:00 - 15:00", "Vendor demo"], ["16:00 - 16:30", "Budget review"]]);
  });
  it("M1: a 'Meetings today' heading is the Meetings heading, and never glues onto the action above", () => {
    const b = parseBrief("Daily Work Brief — Tue 29 Dec 2026\n🔴 Action Required\n[High] Approve the change request CR-4410\nMeetings today\n10:00\nRelease sync");
    expect(meet(b)).toEqual([["10:00", "Release sync"]]);
    expect(b.items.map((i) => [i.title, i.due, i.summary])).toEqual([["Approve the change request CR-4410", "", undefined]]);
  });
  it("S1: a 'Today's Meetings' table is Meetings, never To-do tasks", () => {
    const b = parseBrief(["Daily Mailbox Summary — 29 Dec 2026", "1. Action Required", "| Priority | Sender | Subject | One-line summary / action |", "|---|---|---|---|",
      "| High | Alex Tan | Re: [T-900111] Portal issue | Confirm the rollback plan today |", "2. Today's Meetings", "| Time | Meeting | Organiser |", "|---|---|---|",
      "| 10:00 | Release go/no-go | Sara Koh |", "| 15:00 | Vendor demo | Ben Lim |"].join("\n"));
    expect(b.items.map((i) => i.title)).toEqual(["Re: [T-900111] Portal issue"]);
    expect(meet(b)).toEqual([["10:00", "Release go/no-go · Sara Koh"], ["15:00", "Vendor demo · Ben Lim"]]);
  });
  it("S2: an unmarked line starting 'Today' is a note, not a heading", () => {
    const b = parseBrief(["Daily Mailbox Summary — 29 Dec 2026", "Today is quiet: 2 actions.", "1. Action Required", "| Priority | Sender | Subject | Summary |", "|---|---|---|---|", "| High | Alex Tan | Portal issue | Confirm today |"].join("\n"));
    expect([b.note, b.items.map((i) => i.title)]).toEqual(["Today is quiet: 2 actions.", ["Portal issue"]]);
  });
  it("S3: a table with no header row keeps its first data row (read by position)", () => {
    const b = parseBrief(["Daily Mailbox Summary — 29 Dec 2026", "1. Action Required", "| High | Alex Tan | Re: [T-900111] Email from vendor | Next step: confirm the plan |", "| Medium | Ben Lim | Budget sheet | Review the numbers |"].join("\n"));
    expect(b.items.map((i) => [i.title, i.priority, i.from, i.summary])).toEqual([
      ["Re: [T-900111] Email from vendor", "high", "Alex Tan", "Next step: confirm the plan"],
      ["Budget sheet", "medium", "Ben Lim", "Review the numbers"],
    ]);
  });
  it("S4: a meetings-only paste reads its meetings (the app saves it with 'Found 1 meeting, no actions')", () => {
    const b = parseBrief("Daily Work Brief — Thu 31 Dec 2026\n🔵 Meeting & Schedule\n10:00 - 10:30\nYear-end stand-up");
    expect([b.items.length, meet(b)]).toEqual([0, [["10:00 - 10:30", "Year-end stand-up"]]]);
  });
  it("S5: '[High]' lines with a table keep the tagged item's detail lines (and its due date)", () => {
    const b = parseBrief(action + "🔵 Meeting & Schedule\n| Time | Meeting |\n|---|---|\n| 14:00 | Vendor demo |");
    expect(b.format).toBe("sections");
    expect(b.items.map((i) => [i.title, i.summary, i.due, i.quadrant])).toEqual([["Approve the change request CR-4410", "Needs sign-off by EOD", "Today", "do"]]);
    expect([meet(b), b.unrecognised]).toEqual([[["14:00", "Vendor demo"]], []]);
  });
});
