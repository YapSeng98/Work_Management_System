import { useMemo, useState, type ReactNode } from "react";
import type { HistoryAction, HistoryEntry } from "../types";
import type { BriefItem, Owner } from "../lib/brief";
import type { TakeEdit } from "../lib/planner";
import { daysLeft, type CarriedItem } from "../lib/carryOver";
import { isoDate } from "../lib/dates";
import { quadrantLabel } from "../quadrant";
import { fromIsoDate } from "../lib/format";
import { CheckIcon, ClockIcon, FlagIcon, MailIcon, SearchIcon, UsersIcon, XIcon } from "./icons";
import { ItemButtons } from "./BriefItemRow";
import { cap, type ItemActions, type ItemContext, type ItemStatus } from "./itemBadges";
import { ItemSheet } from "./ItemSheet";

/** One row in "Past briefs", summarised from a stored brief. */
export interface BriefSummary {
  id: string;
  title: string;
  briefDate: string;
  mine: number;
  chase: number;
  meetings: number;
  isCurrent: boolean;
}

const FILTERS: { id: "all" | Owner; label: string; title?: string }[] = [
  { id: "all", label: "All" },
  { id: "me", label: "Pending you" },
  { id: "team", label: "Your team" },
  { id: "others", label: "Waiting", title: "Waiting on customer or third party" },
];
const OWNER_LABEL: Record<Owner, string> = { me: "Pending you", team: "Your team", others: "Waiting on others", fyi: "FYI" };
const OWNER_ICON: Record<Owner, ReactNode> = { me: <MailIcon />, team: <UsersIcon />, others: <ClockIcon />, fyi: <FlagIcon /> };

function actionLabel(action: HistoryAction) {
  if (action === "taken") return "taken to My Tasks";
  if (action === "done") return "completed";
  return "dismissed";
}

function formatDateGroup(iso: string): string {
  const date = fromIsoDate(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const label = date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  if (sameDay(date, today)) return `Today · ${label.split(", ").slice(1).join(", ") || label}`;
  if (sameDay(date, yesterday)) return `Yesterday · ${label.split(", ").slice(1).join(", ") || label}`;
  return label;
}

/** The search word, marked in the title (React escapes the text; no HTML is built). */
function Marked({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const at = text.toLowerCase().indexOf(q);
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + q.length)}</mark>
      <Marked text={text.slice(at + q.length)} q={q} />
    </>
  );
}

/**
 * History: earlier items (what the Archive tab held: every earlier item today's brief no longer
 * mentions, kept 30 days, searchable, and any of them can be taken), past briefs, the activity
 * log and the last 7 days, all read from the database.
 */
export function HistoryView({
  entries,
  briefs,
  openTasks,
  onViewBrief,
  onClearAll,
  archived,
  keepDays,
  historyDays,
  dismissed,
  statusOf,
  sinceOf,
  onTake,
  loadFailed = false,
}: {
  entries: HistoryEntry[];
  briefs: BriefSummary[];
  openTasks: number;
  onViewBrief: (id: string) => void;
  onClearAll: () => void;
  archived: CarriedItem[];
  keepDays: number;
  historyDays: number;
  dismissed: Set<string>;
  statusOf: (item: BriefItem) => ItemStatus;
  sinceOf: (item: BriefItem) => string | undefined;
  onTake: (item: BriefItem, edit?: TakeEdit) => void;
  loadFailed?: boolean; // the first read failed: no counts, empties or Clear all are shown against data that never loaded
}) {
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState<"all" | Owner>("all");
  const [open, setOpen] = useState<CarriedItem | null>(null);
  const q = query.trim().toLowerCase();

  const groups = useMemo(() => {
    const shown = archived.filter(({ item }) => {
      if (owner !== "all" && item.owner !== owner) return false;
      if (!q) return true;
      return [item.title, item.summary, item.customer, item.status, item.action, item.ownerName, ...item.refs]
        .filter(Boolean)
        .some((t) => t!.toLowerCase().includes(q));
    });
    const byDate = new Map<string, CarriedItem[]>();
    for (const c of shown) byDate.set(c.fromDate, [...(byDate.get(c.fromDate) ?? []), c]);
    return [...byDate.entries()];
  }, [archived, q, owner]);
  const shownCount = groups.reduce((n, [, list]) => n + list.length, 0);

  // Same action on the same item on the same day (e.g. taken, deleted, taken again) shows once, "×2".
  const grouped = new Map<string, (HistoryEntry & { times: number })[]>();
  for (const entry of entries) {
    const list = grouped.get(entry.date) ?? [];
    const same = list.find((e) => e.action === entry.action && e.title === entry.title);
    if (same) same.times++;
    else list.push({ ...entry, times: 1 });
    grouped.set(entry.date, list);
  }
  const dates = Array.from(grouped.keys()).sort((a, b) => (a < b ? 1 : -1));

  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 6);
  const since = isoDate(weekAgo);
  const count = (action: HistoryAction) => entries.filter((e) => e.date >= since && e.action === action).length;

  const ctxOf = (c: CarriedItem): ItemContext => ({ status: statusOf(c.item), since: sinceOf(c.item), wasDismissed: dismissed.has(c.item.id) });
  const actionsOf = (c: CarriedItem): ItemActions => ({ onTake: (edit) => onTake(c.item, edit) });
  const day = (iso: string) => fromIsoDate(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

  const head = (
    <div className="page-h">
      <div>
        <div className="lbl lap page-lbl">Earlier briefs, your activity and the last 7 days</div>
        <h1 className="h1">History</h1>
      </div>
      <span className="meta lap">
        Briefs are kept {keepDays} days, activity {historyDays} days
      </span>
    </div>
  );

  if (loadFailed)
    return (
      <>
        {head}
        <p className="empty">Couldn't load your history. Reload the page to try again.</p>
      </>
    );

  return (
    <>
      {head}

      <div className="cols">
        <div className="col">
          <section aria-labelledby="h-earlier">
            <div className="sec">
              <h2 className="h2" id="h-earlier">
                Earlier items <span className="lbl">{archived.length}</span>
              </h2>
            </div>
            <p className="meta sec-note">
              Items from earlier briefs that today's brief no longer mentions. Kept {keepDays} days, then deleted automatically. Take any of them to make it yours.
            </p>
            <label className="sfield">
              <SearchIcon />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title, customer, ticket…" aria-label="Search earlier items" />
              {query && (
                <button type="button" className="icon-btn clear" onClick={() => setQuery("")} aria-label="Clear search">
                  <XIcon />
                </button>
              )}
            </label>
            <div className="filters" role="group" aria-label="Show">
              {FILTERS.map((f) => (
                <button key={f.id} className="chip" aria-pressed={owner === f.id} title={f.title} onClick={() => setOwner(f.id)}>
                  {f.label}
                </button>
              ))}
            </div>
            {(q || owner !== "all") && archived.length > 0 && (
              <p className="meta match-count" role="status">
                {shownCount} of {archived.length} earlier item{archived.length === 1 ? "" : "s"}
              </p>
            )}

            {groups.map(([date, list]) => {
              const left = daysLeft(date, keepDays);
              return (
                <div key={date} className="hgroup">
                  <div className="grp-h">
                    <span className="lbl">{day(date)} brief</span>
                    <span className="meta">{left > 0 ? `Deletes in ${left} day${left === 1 ? "" : "s"}` : "Deletes today"}</span>
                  </div>
                  <div className="list">
                    {list.map((c) => {
                      const ctx = ctxOf(c);
                      const it = c.item;
                      const meta = [
                        it.kind !== "fyi" ? cap(it.priority) : undefined,
                        OWNER_LABEL[it.owner],
                        quadrantLabel[it.quadrant],
                        it.refs.length ? it.refs.join(", ") : undefined,
                        ctx.wasDismissed ? "Dismissed earlier" : undefined,
                        ctx.since ? `Pending since ${ctx.since}` : undefined,
                        ctx.status === "done" ? "Done before" : undefined,
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <div key={it.id} className={`hit2${open?.item.id === it.id ? " sel" : ""}`}>
                          <span className="ico" aria-hidden="true">
                            {OWNER_ICON[it.owner]}
                          </span>
                          <div className="h-main">
                            <button className="i-open" onClick={() => setOpen(c)} aria-haspopup="dialog">
                              <span className="h-title">
                                <Marked text={it.title} q={q} />
                              </span>
                            </button>
                            <div className="meta">{meta}</div>
                          </div>
                          <div className="h-acts">
                            <ItemButtons item={it} ctx={ctx} actions={actionsOf(c)} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {shownCount === 0 && (
              <p className="empty">
                {archived.length
                  ? "Nothing matches this search or filter."
                  : `Nothing here yet. When a new brief no longer mentions an item, it moves here for ${keepDays} days.`}
              </p>
            )}
          </section>

          <section aria-labelledby="h-activity">
            <div className="sec">
              <h2 className="h2" id="h-activity">
                Activity <span className="lbl">{entries.length}</span>
              </h2>
            </div>
            <p className="meta sec-note">Everything you took, finished or dismissed.</p>
            {dates.map((date) => (
              <div key={date} className="hgroup">
                <div className="grp-h">
                  <span className="lbl">{formatDateGroup(date)}</span>
                </div>
                <div className="list">
                  {(grouped.get(date) ?? []).map((entry) => (
                    <div key={entry.id} className={`hit2 act act--${entry.action}`}>
                      <span className="ico" aria-hidden="true">
                        {entry.action === "dismissed" ? <XIcon /> : <CheckIcon />}
                      </span>
                      <div className="h-main">
                        <div className="h-title">{entry.title}</div>
                        <div className="meta">
                          {cap(actionLabel(entry.action))}
                          {entry.quadrant ? ` · ${quadrantLabel[entry.quadrant]}` : ""}
                          {entry.times > 1 && (
                            <span className="badge times" title="Repeated the same day">
                              ×{entry.times}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="h-time data">{entry.time}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {dates.length === 0 && <p className="empty">Nothing logged yet — take or dismiss items on Today to start building history.</p>}
          </section>
        </div>

        <div className="col side">
          <section className="panel pnl" aria-labelledby="h-week">
            <div className="pnl-h">
              <h2 className="lbl" id="h-week">
                Last 7 days
              </h2>
            </div>
            <div className="stats4">
              <div>
                <span className="lbl">Briefs</span>
                <b>{briefs.filter((b) => b.briefDate >= since).length}</b>
              </div>
              <div>
                <span className="lbl">Taken</span>
                <b>{count("taken")}</b>
              </div>
              <div>
                <span className="lbl">Done</span>
                <b>{count("done")}</b>
              </div>
              <div>
                <span className="lbl">Still open</span>
                <b>{openTasks}</b>
              </div>
            </div>
          </section>

          <section className="panel pnl" aria-labelledby="h-past">
            <div className="pnl-h">
              <h2 className="h2" id="h-past">
                Past briefs <span className="lbl">{briefs.length}</span>
              </h2>
            </div>
            <p className="meta pnl-hint">Every brief you've pasted — reopen any of them.</p>
            <div className="list">
              {briefs.map((b) => (
                <div key={b.id} className="row brow">
                  <div className="r-main">
                    <div className="lbl data">{day(b.briefDate)}</div>
                    <div className="r-title">{b.title}</div>
                    <div className="r-sub">
                      {b.mine} pending you · {b.chase} to chase · {b.meetings} meetings
                    </div>
                  </div>
                  {b.isCurrent ? (
                    <span className="badge badge--accent">● On Today</span>
                  ) : (
                    <button className="btn" onClick={() => onViewBrief(b.id)} aria-label={`View the ${day(b.briefDate)} brief on Today`}>
                      View
                    </button>
                  )}
                </div>
              ))}
              {briefs.length === 0 && <p className="empty">No briefs yet — paste one on the Today tab.</p>}
            </div>
          </section>

          <section className="panel pnl fresh" aria-labelledby="h-fresh">
            <h2 className="h2" id="h-fresh">
              Start fresh
            </h2>
            <p className="meta">Delete all pasted briefs, dismissed items and history. You'll be asked separately about tasks in your Planner.</p>
            <div className="acts">
              <button className="btn btn--danger" onClick={onClearAll}>
                Clear all data
              </button>
            </div>
          </section>
        </div>
      </div>

      {open && (
        <ItemSheet
          item={open.item}
          ctx={ctxOf(open)}
          actions={actionsOf(open)}
          group={`${day(open.fromDate)} brief · ${OWNER_LABEL[open.item.owner]}`}
          briefTitle={open.fromTitle}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
