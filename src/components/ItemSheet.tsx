import { useEffect, useRef, useState } from "react";
import { quadrantLabel } from "../quadrant";
import type { BriefItem, Priority } from "../lib/brief";
import { notesFooter, plannerDue, plannerNotesBody, type TakeEdit } from "../lib/planner";
import { dayLabel, fromIsoDate, mailTime } from "../lib/format";
import { LAPTOP, useMedia } from "../lib/hooks";
import { ArrowRightIcon, CopyIcon, PencilIcon, XIcon } from "./icons";
import { InMyTasks, ItemButtons } from "./BriefItemRow";
import { cap, itemBadges, kindLabel, priorityBadge, type ItemActions, type ItemContext } from "./itemBadges";

/**
 * A brief item in full: a bottom sheet on a phone, an inspector on a laptop. Everything the old row
 * showed inline (status, summary, timeline, the suggested reply with Copy, Edit & take) lives here,
 * with what goes to the Planner. Esc closes (the editor first), and focus returns to the row.
 */
export function ItemSheet({
  item,
  ctx,
  actions,
  group,
  briefTitle,
  onClose,
}: {
  item: BriefItem;
  ctx: ItemContext;
  actions: ItemActions;
  group: string; // "Pending you · Top 1"
  briefTitle?: string;
  onClose: () => void;
}) {
  const lap = useMedia(LAPTOP);
  const [editing, setEditing] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const latest = useRef({ onClose, editing });
  useEffect(() => {
    latest.current = { onClose, editing }; // the key handler reads the newest values
  });

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtn.current?.focus();
    document.documentElement.classList.add("sheet-open");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (latest.current.editing) setEditing(false);
        else latest.current.onClose();
        return;
      }
      if (e.key !== "Tab" || !sheet.current) return;
      // keep Tab inside the dialog
      const f = [...sheet.current.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea")].filter((el) => !el.hasAttribute("disabled"));
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || !sheet.current.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !sheet.current.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("sheet-open");
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const done = (fn?: () => void) => fn && (() => {
    fn();
    onClose();
  });
  const wrapped: ItemActions = {
    onTake: actions.onTake && ((edit?: TakeEdit) => {
      actions.onTake!(edit);
      onClose();
    }),
    onDismiss: done(actions.onDismiss),
    onComplete: done(actions.onComplete),
  };
  const canEdit = !!actions.onTake && ctx.status === "new";
  const facts: [string, string, boolean?][] = (
    [
      ["From", item.from],
      ["Customer", item.customer],
      ["Ticket", item.refs.join(", "), true],
      ["Last mail", item.lastReceived && mailTime(item.lastReceived)],
      ["Folder", item.source],
      ["Owner", item.ownerName],
      ["Stage", item.stage && cap(item.stage)],
      ["Type", kindLabel[item.kind]],
    ] as [string, string | undefined, boolean?][]
  ).filter((f): f is [string, string, boolean?] => !!f[1]);
  const why = item.ownerName && item.ownerReason.startsWith("Owned by") ? undefined : item.ownerReason;
  const due = plannerDue(item);
  const hasFoot = !editing && !!(actions.onTake || actions.onDismiss || (actions.onComplete && ctx.status === "taken"));

  const body = (
    <>
      <div className="sheet-body">
        <div className="d-head">
          <span className="lbl lbl--accent">{group}</span>
          <button ref={closeBtn} className="icon-btn" onClick={onClose} aria-label="Close">
            <XIcon />
          </button>
        </div>
        <h2 className="d-title" id="item-sheet-title">
          {item.title}
        </h2>
        <div className="i-badges">{itemBadges(item, ctx)}</div>

        {editing ? (
          <TakeEditor
            item={item}
            briefTitle={briefTitle}
            onCancel={() => setEditing(false)}
            onSubmit={(edit) => wrapped.onTake!(edit)}
          />
        ) : (
          <>
            {facts.length > 0 && (
              <div className="field">
                <div className="kv">
                  {facts.map(([k, v, mono]) => (
                    <div key={k}>
                      <span className="lbl">{k}</span>
                      <div className={mono ? "v data" : "v"}>{v}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {item.subject && item.subject !== item.title && (
              <div className="field">
                <span className="lbl">Email subject</span>
                <div className="d-text">{item.subject}</div>
              </div>
            )}
            {item.action && (
              <div className="field">
                <span className="lbl">Next step</span>
                <div className="i-next d-next">
                  <ArrowRightIcon />
                  <span>{item.action}</span>
                </div>
              </div>
            )}
            {item.status && (
              <div className="field">
                <span className="lbl">Status</span>
                <div className="d-text">{item.status}</div>
              </div>
            )}
            {item.summary && (
              <div className="field">
                <span className="lbl">Summary</span>
                <div className="d-text">{item.summary}</div>
              </div>
            )}
            {why && (
              <div className="field">
                <span className="lbl">Why it's here</span>
                <div className="d-text">{why}</div>
              </div>
            )}
            {item.timeline && (
              <div className="field">
                <span className="lbl">Timeline</span>
                <div className="d-text">⏱ {item.timeline}</div>
              </div>
            )}
            {item.suggestedReply && (
              <div className="field">
                <SuggestedReply text={item.suggestedReply} />
              </div>
            )}
            {actions.onTake && (
              <div className="field">
                <span className="lbl">Goes to your Planner as</span>
                {ctx.status === "taken" ? (
                  <div>
                    <InMyTasks />
                  </div>
                ) : (
                  <div className="row goes">
                    {priorityBadge(item.priority)}
                    <div className="r-main">
                      <div className="r-title">
                        {due ? `Due ${dayLabel(fromIsoDate(due))}` : "No due date"} · {quadrantLabel[item.quadrant]}
                      </div>
                      <div className="r-sub">Notes end with “{notesFooter(item, briefTitle)}”</div>
                    </div>
                  </div>
                )}
              </div>
            )}
            {briefTitle && (
              <div className="field">
                <span className="src-line">From {ctx.carriedFrom ? `the ${ctx.carriedFrom} brief` : "your brief"} · {briefTitle}</span>
              </div>
            )}
          </>
        )}
      </div>
      {hasFoot && (
        <div className="sheet-foot">
          {wrapped.onDismiss && ctx.status !== "taken" && (
            <button className="btn" onClick={wrapped.onDismiss}>
              <XIcon />
              Dismiss
            </button>
          )}
          {canEdit && (
            <button className="btn" onClick={() => setEditing(true)} title="Edit, then take">
              <PencilIcon />
              Edit
            </button>
          )}
          <span className="sp" />
          <ItemButtons item={item} ctx={ctx} actions={{ onTake: wrapped.onTake, onComplete: wrapped.onComplete }} />
        </div>
      )}
    </>
  );

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div
        ref={sheet}
        className={lap ? "sheet sheet--side" : "sheet sheet--bottom"}
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-sheet-title"
      >
        {!lap && <div className="sheet-handle" aria-hidden="true" />}
        {body}
      </div>
    </>
  );
}

function SuggestedReply({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked — the text is still on screen to select.
    }
  }
  return (
    <div className="reply">
      <div className="ai-top">
        <span className="ai-mark" aria-hidden="true">
          ✦
        </span>
        <span className="lbl lbl--accent">Suggested reply · from your brief</span>
      </div>
      <p>{text}</p>
      <div className="acts">
        <button className="btn" onClick={copy}>
          <CopyIcon />
          {copied ? "Copied" : "Copy reply"}
        </button>
      </div>
    </div>
  );
}

const PRIORITIES: Priority[] = ["critical", "high", "medium", "low"];

/** "Edit & take": adjust what goes into the Planner task before it's created (unchanged fields and rules). */
function TakeEditor({
  item,
  briefTitle,
  onSubmit,
  onCancel,
}: {
  item: BriefItem;
  briefTitle?: string;
  onSubmit: (edit: TakeEdit) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(item.title);
  const [due, setDue] = useState(plannerDue(item) ?? "");
  const [priority, setPriority] = useState<Priority>(item.priority);
  const [body, setBody] = useState(plannerNotesBody(item));

  return (
    <form
      className="form editor"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ title, body, due, priority });
      }}
    >
      <div className="form-h">
        <span className="ai-mark" aria-hidden="true">
          ✦
        </span>
        Edit before adding to your Planner
      </div>
      <label className="fld">
        <span className="lbl">Title</span>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus />
      </label>
      <div className="fld-row">
        <label className="fld">
          <span className="lbl">Due date</span>
          <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
        <label className="fld">
          <span className="lbl">Priority</span>
          <select className="input" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {cap(p)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="fld">
        <span className="lbl">Notes for the Planner task — edit the AI's text freely</span>
        <textarea className="input" value={body} onChange={(e) => setBody(e.target.value)} rows={Math.min(10, Math.max(4, body.split("\n").length + 1))} />
        <span className="hint">
          Added automatically as the last line: <code>{notesFooter(item, briefTitle)}</code>
        </span>
      </label>
      <div className="form-acts">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn--primary">
          Add to Planner
          <ArrowRightIcon />
        </button>
      </div>
    </form>
  );
}
