import { quadrantLabel, quadrantOrder } from "../quadrant";
import { useState } from "react";
import type { MyTask, Quadrant, TaskEdit } from "../types";
import { ArrowRightIcon, CheckIcon, ExternalIcon, PencilIcon, XIcon } from "./icons";
import { PLANNER_URL, splitNotes } from "../lib/planner";
import { isoDate } from "../lib/dates";
import { normTitle } from "../lib/brief";

const quadrantHint: Record<Quadrant, string> = {
  do: "Urgent & important — do today",
  schedule: "Important — plan a time",
  delegate: "Follow up with others",
  later: "Low priority",
};

function PageHead({ count }: { count: number | null }) {
  return (
    <div className="page-h">
      <div>
        <div className="lbl lap page-lbl">Tasks taken from your briefs · {count === null ? "couldn't load" : `${count} open`}</div>
        <h1 className="h1">My Tasks</h1>
      </div>
      <a className="btn" href={PLANNER_URL} target="_blank" rel="noreferrer">
        Open Planner
        <ExternalIcon />
      </a>
    </div>
  );
}

export function MyTasksView({
  tasks,
  loadFailed = false,
  onToggleDone,
  onRemove,
  onEdit,
}: {
  tasks: MyTask[];
  loadFailed?: boolean; // the first read failed: the error banner says so, and no "No tasks yet" or "0 open" is claimed
  onToggleDone: (task: MyTask) => void;
  onRemove: (task: MyTask) => void;
  onEdit: (task: MyTask, edit: TaskEdit) => Promise<void>;
}) {
  const open = tasks.filter((t) => !t.done);
  // Open tasks that share a ticket or subject with an earlier-listed one: likely duplicates.
  const dupes = new Set<string>();
  open.forEach((t, i) => {
    const title = normTitle(t.title);
    if (open.slice(0, i).some((o) => o.refs.some((r) => t.refs.includes(r)) || (title.length > 8 && normTitle(o.title) === title))) dupes.add(t.id);
  });
  // Done tasks close automatically: they show under "Closed today" for the rest of the day.
  const done = tasks.filter((t) => t.done && t.closedOn === isoDate(new Date()));

  if (open.length === 0 && done.length === 0) {
    if (loadFailed) return <PageHead count={null} />;
    return (
      <>
        <PageHead count={0} />
        <section className="panel pnl empty-panel">
          <p>
            No tasks yet — paste your brief on <strong>Today</strong> and press <strong>Take</strong> on the items you'll handle. They're added to your Planner.
          </p>
        </section>
      </>
    );
  }

  return (
    <>
      <PageHead count={open.length} />
      <div className="cols">
        <div className="col">
          {quadrantOrder.map((q) => {
            const list = open.filter((t) => t.quadrant === q).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
            if (list.length === 0) return null;
            return (
              <section key={q} aria-labelledby={`h-q-${q}`}>
                <div className="sec">
                  <h2 className="h2" id={`h-q-${q}`}>
                    <span className={`qdot q-${q}`} aria-hidden="true" />
                    {quadrantLabel[q]} <span className="lbl">{list.length}</span>
                  </h2>
                  <span className="meta sec-hint">{quadrantHint[q]}</span>
                </div>
                <TaskList tasks={list} onToggleDone={onToggleDone} onRemove={onRemove} onEdit={onEdit} dupes={dupes} />
              </section>
            );
          })}
          {open.length === 0 && <p className="empty">All tasks done — nice work.</p>}
        </div>

        <div className="col side">
          <section className="panel pnl planner-note">
            <span className="lbl">In your Planner</span>
            <p className="meta">These are real tasks in your Planner — tick one here and it's ticked there. Changes made in the Planner show up here live.</p>
          </section>
          {done.length > 0 && (
            <section className="panel pnl" aria-labelledby="h-closed">
              <div className="pnl-h">
                <h2 className="h2" id="h-closed">
                  Closed today <span className="lbl">{done.length}</span>
                </h2>
              </div>
              <p className="meta pnl-hint">Done here or in your Planner.</p>
              <TaskList tasks={done} onToggleDone={onToggleDone} onRemove={onRemove} onEdit={onEdit} />
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function TaskList({
  tasks,
  onToggleDone,
  onRemove,
  onEdit,
  dupes,
}: {
  tasks: MyTask[];
  onToggleDone: (task: MyTask) => void;
  onRemove: (task: MyTask) => void;
  onEdit: (task: MyTask, edit: TaskEdit) => Promise<void>;
  dupes?: Set<string>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="list">
      {tasks.map((t) => {
        const hot = t.due === "Overdue" || t.due === "Today";
        return (
          <div key={t.id} className={`row trow${t.done ? " is-done" : ""}`}>
            <button
              className="tick"
              role="checkbox"
              aria-checked={t.done}
              onClick={() => onToggleDone(t)}
              title={t.done ? "Mark as not done" : "Mark as done"}
              aria-label={`Done: ${t.title}`}
            >
              {t.done && <CheckIcon />}
            </button>
            <div className="r-main">
              <div className="r-title">{t.title}</div>
              {!t.done && t.action && (
                <div className="i-next">
                  <ArrowRightIcon />
                  <span>{t.action}</span>
                </div>
              )}
              <div className="i-badges">
                {dupes?.has(t.id) && (
                  <span className="badge badge--warn" title="Same ticket or subject as another open task — delete the extra one with ✕">
                    ◐ Possible duplicate
                  </span>
                )}
                {t.due && <span className={hot ? "badge badge--warn" : "badge"}>{`${hot ? "▲ " : ""}Due ${t.due.toLowerCase()}`}</span>}
                {t.from && <span className="badge">{t.from}</span>}
                {t.refs.map((r) => (
                  <span key={r} className="badge data">
                    {r}
                  </span>
                ))}
              </div>
            </div>
            <div className="r-end">
              <button className="icon-btn" onClick={() => setEditing(editing === t.id ? null : t.id)} title="Edit" aria-label={`Edit task: ${t.title}`} aria-expanded={editing === t.id}>
                <PencilIcon />
              </button>
              <button className="icon-btn" onClick={() => onRemove(t)} title="Delete from Planner" aria-label={`Delete from Planner: ${t.title}`}>
                <XIcon />
              </button>
            </div>
            {editing === t.id && (
              <TaskEditor
                task={t}
                onCancel={() => setEditing(null)}
                onSave={async (edit) => {
                  await onEdit(t, edit);
                  setEditing(null);
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

const PLANNER_PRIORITIES = [
  { value: 1, label: "Critical" },
  { value: 2, label: "High" },
  { value: 3, label: "Medium" },
  { value: 4, label: "Low" },
  { value: 5, label: "Optional" },
];

/** Edit a Planner task in place: title, due date, priority, group and notes. */
function TaskEditor({ task, onSave, onCancel }: { task: MyTask; onSave: (edit: TaskEdit) => Promise<void>; onCancel: () => void }) {
  const [title, setTitle] = useState(task.title);
  const [dueIso, setDueIso] = useState(task.dueIso ?? "");
  const [priority, setPriority] = useState(task.priority);
  const [quadrant, setQuadrant] = useState<Quadrant>(task.quadrant);
  const [body, setBody] = useState(splitNotes(task.notes).body);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="form editor task-editor"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await onSave({ title, dueIso, priority, quadrant, body });
        } catch {
          // the error banner explains; keep the form so nothing typed is lost
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="form-h">Edit task — saved to your Planner</div>
      <label className="fld">
        <span className="lbl">Title</span>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus />
      </label>
      <div className="fld-row">
        <label className="fld">
          <span className="lbl">Due date</span>
          <input className="input" type="date" value={dueIso} onChange={(e) => setDueIso(e.target.value)} />
        </label>
        <label className="fld">
          <span className="lbl">Priority</span>
          <select className="input" value={priority} onChange={(e) => setPriority(Number(e.target.value))}>
            {PLANNER_PRIORITIES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="fld">
          <span className="lbl">Group</span>
          <select className="input" value={quadrant} onChange={(e) => setQuadrant(e.target.value as Quadrant)}>
            {quadrantOrder.map((q) => (
              <option key={q} value={q}>
                {quadrantLabel[q]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="fld">
        <span className="lbl">Notes</span>
        <textarea className="input" value={body} onChange={(e) => setBody(e.target.value)} rows={Math.min(10, Math.max(3, body.split("\n").length + 1))} />
      </label>
      <div className="form-acts">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn btn--primary" disabled={busy || !title.trim()} title={!title.trim() ? "Type a title first" : undefined}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
