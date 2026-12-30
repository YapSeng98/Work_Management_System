import { useState } from "react";
import type { BriefItem, ParsedBrief } from "../lib/brief";
import type { TakeEdit } from "../lib/planner";
import type { CarriedItem } from "../lib/carryOver";
import { agoLabel, clockTime, dayLabel, fromIsoDate } from "../lib/format";
import { BriefItemRow, type ItemActions, type ItemContext, type ItemStatus } from "./BriefItemRow";
import { ItemSheet } from "./ItemSheet";

const FORMAT_LABEL = { json: "structured data", ownership: "ownership report", priority: "priority report", executive: "executive report", sections: "section tables", daily: "daily brief" };

/** Seg ring for a few parts, a tick ring for many, a plain ring for none (the shared .ring parts). */
function TakenRing({ done, of }: { done: number; of: number }) {
  const p = of ? (done / of) * 100 : 0;
  const cls = of === 0 ? "ring ring--solid ring--glow fill" : of <= 12 ? "ring ring--seg ring--glow fill" : "ring ring--glow fill";
  const style = { "--p": p, "--size": "54px", ...(of > 0 && of <= 12 ? { "--n": of } : {}) } as React.CSSProperties;
  return (
    <div className={cls} style={style} role="img" aria-label={`${done} of ${of} taken`}>
      <div>
        <b>
          {done}/{of}
        </b>
      </div>
    </div>
  );
}

interface Open {
  item: BriefItem;
  group: string;
  actions: ItemActions;
  carriedFrom?: string;
}

export function BriefView({
  brief,
  hidden,
  statusOf,
  sinceOf,
  onTake,
  onDismiss,
  onComplete,
  carried = [],
  pastedAt,
  now,
  onClear,
}: {
  brief: ParsedBrief;
  carried?: CarriedItem[];
  hidden: (id: string) => boolean;
  statusOf: (item: BriefItem) => ItemStatus;
  sinceOf: (item: BriefItem) => string | undefined;
  onTake: (item: BriefItem, edit?: TakeEdit) => void;
  onDismiss: (item: BriefItem) => void;
  onComplete: (item: BriefItem) => void;
  pastedAt: Date | null; // when this brief was saved (pasted)
  now: Date;
  onClear: () => void;
}) {
  const [open, setOpen] = useState<Open | null>(null);
  const [shown, setShown] = useState<Set<string>>(new Set());

  const visible = brief.items.filter((i) => !hidden(i.id));
  const mine = visible.filter((i) => i.owner === "me" && !i.possible);
  const toVerify = visible.filter((i) => i.owner === "me" && i.possible);
  const team = visible.filter((i) => i.owner === "team");
  const chase = visible.filter((i) => i.owner === "others");
  const fyi = visible.filter((i) => i.owner === "fyi" && !i.completed);
  const completed = visible.filter((i) => i.completed);
  const doToday = mine.filter((i) => i.quadrant === "do" && statusOf(i) !== "taken").length;
  const takenMine = mine.filter((i) => statusOf(i) !== "new").length;

  const takeDismiss = (item: BriefItem): ItemActions => ({ onTake: (edit) => onTake(item, edit), onDismiss: () => onDismiss(item) });
  const ctxOf = (item: BriefItem, carriedFrom?: string): ItemContext => ({ status: statusOf(item), since: sinceOf(item), carriedFrom });
  const shortDay = (iso: string) => fromIsoDate(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

  const row = (item: BriefItem, group: string, actions: ItemActions, rank?: number, carriedFrom?: string) => (
    <BriefItemRow
      key={item.id}
      item={item}
      ctx={ctxOf(item, carriedFrom)}
      actions={actions}
      rank={rank}
      selected={open?.item.id === item.id}
      onOpen={() => setOpen({ item, group: group + (item.topRank ? ` · Top ${item.topRank}` : ""), actions, carriedFrom })}
    />
  );

  // "Also in this brief": the lists that used to follow Pending you, one tap away (as approved).
  const also = [
    { key: "verify", label: "verify first", hint: "You're involved but ownership isn't explicit. Check before taking.", n: toVerify.length,
      rows: () => toVerify.map((i) => row(i, "Possible — verify first", takeDismiss(i))) },
    { key: "team", label: "your team", hint: "Not your task — monitor, or Take to follow up.", n: team.length,
      rows: () => team.map((i) => row(i, "Owned by your team", takeDismiss(i))) },
    { key: "fyi", label: "FYI", hint: "No action needed.", n: fyi.length, rows: () => fyi.map((i) => row(i, "FYI — worth noting", {})) },
    { key: "carried", label: "carried over", hint: "Yours in an earlier brief, not taken or dismissed, and not mentioned today.", n: carried.length,
      rows: () => carried.map(({ item, fromDate }) => row(item, "Carried over", takeDismiss(item), undefined, shortDay(fromDate))) },
    { key: "completed", label: "completed", hint: "No longer your action. Still open in your Planner? Mark it done here.", n: completed.length,
      rows: () => completed.map((i) => row(i, "Completed — no longer your action", { onComplete: () => onComplete(i) })) },
  ].filter((g) => g.n > 0);

  const toggle = (key: string) =>
    setShown((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const meetingsOnly = brief.items.length === 0 && brief.meetings.length > 0;
  const hasAi = meetingsOnly || !!brief.executiveSummary || !!brief.note || (brief.unrecognised?.length ?? 0) > 0 || brief.counts.length > 0 || (brief.changes?.length ?? 0) > 0;
  const pasted = pastedAt ? `pasted ${clockTime(pastedAt)}` : "";

  return (
    <>
      <div className="cols">
        <div className="col">
          <section className="panel panel--raised bhud" aria-label="This brief at a glance">
            <span className="brackets" aria-hidden="true" />
            <div className="bhud-top">
              <TakenRing done={takenMine} of={mine.length} />
              <div className="bhud-meta">
                <div className="lbl">Taken</div>
                <div className="meta">
                  {brief.items.length} item{brief.items.length === 1 ? "" : "s"}
                  {pastedAt ? ` · ${agoLabel(pastedAt, now)}` : ""}
                </div>
              </div>
            </div>
            <div className="tiles" role="group" aria-label="Jump to">
              <a href="#pending" className="hot">
                <b>{mine.length}</b>Pending you
              </a>
              <a href="#pending">
                <b>{doToday}</b>To do today
              </a>
              <a href="#meetings">
                <b>{brief.meetings.length}</b>Meetings
              </a>
              <a href="#waiting">
                <b>{chase.length}</b>Waiting
              </a>
            </div>
            {hasAi && (
              <div className="hud-ai ai scan">
                <div className="ai-top">
                  <span className="ai-mark" aria-hidden="true">
                    ✦
                  </span>
                  <span className="lbl lbl--accent">AI summary</span>
                </div>
                <div className="ai-body">
                  {meetingsOnly && (
                    <p className="note">
                      Found {brief.meetings.length} {brief.meetings.length === 1 ? "meeting" : "meetings"}, no actions.
                    </p>
                  )}
                  {brief.executiveSummary && <p>{brief.executiveSummary}</p>}
                  {brief.note && (
                    <p className="note">
                      <span className="lbl lbl--accent">Note from your summary</span> {brief.note}
                    </p>
                  )}
                  {brief.unrecognised && brief.unrecognised.length > 0 && (
                    // never guessed into a place: shown so nothing is lost (the Designer's rule 4)
                    <details className="unrec">
                      <summary>
                        <span aria-hidden="true">▲ </span>
                        {brief.unrecognised.length} {brief.unrecognised.length === 1 ? "line" : "lines"} not recognised
                      </summary>
                      <ul>
                        {brief.unrecognised.map((l, i) => (
                          <li key={i}>{l}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {brief.changes && brief.changes.length > 0 && (
                    <div className="changes">
                      <span className="lbl lbl--accent">What changed today</span>
                      <ul>
                        {brief.changes.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {brief.counts.length > 0 && (
                    <div className="counts">
                      {brief.counts.map((c) => (
                        <span key={c.label} className="badge">
                          {c.label} <b>{c.value}</b>
                        </span>
                      ))}
                    </div>
                  )}
                  <span className="src">From your brief{pasted ? `, ${pasted}` : ""}</span>
                </div>
              </div>
            )}
          </section>

          <section id="pending" aria-labelledby="h-pending">
            <div className="sec">
              <h2 className="h2" id="h-pending">
                Pending you <span className="lbl">{mine.length} · top first</span>
              </h2>
            </div>
            <div className="list">{mine.map((item, i) => row(item, "Pending you", takeDismiss(item), i + 1))}</div>
            {mine.length === 0 && <p className="empty">Nothing pending you.</p>}
          </section>
        </div>

        <div className="col side">
          <section className="panel pnl" id="meetings" aria-labelledby="h-meetings">
            <div className="pnl-h">
              <h2 className="h2" id="h-meetings">
                Meetings <span className="lbl">{brief.meetings.length} in this brief</span>
              </h2>
            </div>
            {brief.meetings.length > 0 ? (
              <div className="list">
                {brief.meetings.map((m) =>
                  // the time column holds a time; a long "when" (a sentence, a table row) is shown as plain text (QA 2026-12-30)
                  m.when && (m.when.length > 16 || !/\d/.test(m.when)) ? (
                    <div key={m.id} className="mrow mrow--text">
                      <div className="r-title">
                        {m.when} · {m.title}
                      </div>
                    </div>
                  ) : (
                    <div key={m.id} className="mrow">
                      <div className="mt">{m.when || "—"}</div>
                      <div className="r-title">{m.title}</div>
                    </div>
                  ),
                )}
              </div>
            ) : (
              <p className="empty">No meetings in this brief.</p>
            )}
          </section>

          <section className="panel pnl" id="waiting" aria-labelledby="h-waiting">
            <div className="pnl-h">
              <h2 className="h2" id="h-waiting">
                Waiting on others <span className="lbl">{chase.length}</span>
              </h2>
            </div>
            <p className="meta pnl-hint">Customer or third party has the next move — chase if needed.</p>
            {chase.length > 0 ? <div className="list">{chase.map((i) => row(i, "Waiting on others", takeDismiss(i)))}</div> : <p className="empty">Nobody to chase.</p>}
          </section>

          {also.length > 0 && (
            <section className="panel" id="also" aria-labelledby="h-also">
              <div className="pnl also-h">
                <h2 className="lbl" id="h-also">
                  Also in this brief
                </h2>
              </div>
              <div className="more" role="group" aria-label="Show a list">
                {also.map((g) => (
                  <button
                    key={g.key}
                    className={shown.has(g.key) ? "chip on" : "chip"}
                    aria-expanded={shown.has(g.key)}
                    aria-controls={`also-${g.key}`}
                    onClick={() => toggle(g.key)}
                  >
                    <b>{g.n}</b>
                    {g.label}
                  </button>
                ))}
              </div>
              {also
                .filter((g) => shown.has(g.key))
                .map((g) => (
                  <div key={g.key} id={`also-${g.key}`} className="also-list">
                    <div className="also-t">
                      <span className="lbl">
                        {g.n} {g.label}
                      </span>
                      <span className="meta">{g.hint}</span>
                    </div>
                    <div className="list">{g.rows()}</div>
                  </div>
                ))}
            </section>
          )}

          <section className="panel pnl this-brief" aria-labelledby="h-this">
            <h2 className="lbl" id="h-this">
              This brief
            </h2>
            <div className="r-title">{brief.title}</div>
            <div className="meta">
              Read from {FORMAT_LABEL[brief.format]}
              {pastedAt ? ` · ${pasted} on ${dayLabel(pastedAt)}` : ""}
            </div>
            <div className="acts">
              <button className="btn" onClick={onClear}>
                Delete this brief
              </button>
            </div>
          </section>
        </div>
      </div>

      {open && (
        <ItemSheet
          item={open.item}
          ctx={ctxOf(open.item, open.carriedFrom)}
          actions={open.actions}
          group={open.group}
          briefTitle={brief.title}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
