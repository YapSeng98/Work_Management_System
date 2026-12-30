import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Shell } from "./components/Shell";
import { HistoryView, type BriefSummary } from "./components/HistoryView";
import { BriefImportCard } from "./components/BriefImportCard";
import { BriefView } from "./components/BriefView";
import { MyTasksView } from "./components/MyTasksView";
import { PromptPanel } from "./components/PromptPanel";
import type { ItemStatus } from "./components/BriefItemRow";
import { XIcon } from "./components/icons";
import { useNow } from "./lib/hooks";
import { clockTime, dayLabel, fromIsoDate, longDayLabel, zoneLabel } from "./lib/format";

import { normTitle, parseBrief, type BriefItem, type ParsedBrief } from "./lib/brief";
import { headingOf } from "./lib/brief/sectionFormat";
import * as db from "./lib/db";
import { taskIdFor, type TakeEdit } from "./lib/planner";
import { archivedItems, carriedOver } from "./lib/carryOver";
import type { HistoryAction, HistoryEntry, MyTask, Quadrant, Tab, TaskEdit } from "./types";

/** Parse pasted brief text; null if it contains nothing recognisable. */
function analyse(text: string): ParsedBrief | null {
  if (!text.trim()) return null;
  const parsed = parseBrief(text);
  return parsed.items.length || parsed.meetings.length ? parsed : null;
}

function shortDate(iso: string) {
  return new Date(iso + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function message(err: unknown) {
  return err instanceof Error ? err.message : String(err);
}

/**
 * The signed-in app. Every change is written to Supabase before the UI updates,
 * and a live subscription refetches whenever data changes anywhere (other tab,
 * other device), so every view always reflects what's stored.
 */
export function Workspace({ userId, email, onSignOut }: { userId: string; email: string; onSignOut: () => void }) {
  const [tab, setTab] = useState<Tab>("today");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [briefs, setBriefs] = useState<db.StoredBrief[]>([]);
  const [viewingId, setViewingId] = useState<string | null>(null); // null = latest brief
  const [tasks, setTasks] = useState<MyTask[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [storeMode, setStoreMode] = useState<db.StoreMode>("supabase");
  const [prompt, setPrompt] = useState<db.SavedPrompt | null>(null);
  const [promptOpen, setPromptOpen] = useState(false);
  const [taskIds, setTaskIds] = useState<Map<string, string>>(new Map()); // brief item id → Planner task id
  const inFlight = useRef(new Set<string>()); // item keys being saved, to ignore double clicks
  const [pasteOpen, setPasteOpen] = useState(false); // the paste box, when a brief is already showing
  const [pasteFocus, setPasteFocus] = useState(0); // bumps each time Paste brief is pressed
  const [syncedAt, setSyncedAt] = useState<Date | null>(null); // the last successful read from the database
  const [loadFailed, setLoadFailed] = useState(false); // the first read failed: nothing below is known, so no "No brief yet"
  const now = useNow();

  // A new tab opens at its top, not part-way down where the last one was scrolled (phones scroll
  // the whole page). Before paint, and instant: the page's smooth scrolling is for in-page jumps.
  const shownTab = useRef(tab);
  useLayoutEffect(() => {
    if (shownTab.current === tab) return;
    shownTab.current = tab;
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [tab]);
  // Leaving Today forgets the last Paste brief press: a paste box left open would otherwise take focus again
  // when Today remounts it, and scroll the page down to it. Every other tab change goes to Today (Paste brief
  // bumps the key in the same go, so it still focuses).
  function changeTab(t: Tab) {
    setTab(t);
    if (t !== "today") setPasteFocus(0);
  }

  useEffect(() => {
    let unsubscribe = () => {};
    let cancelled = false;
    const timers = new Map<db.Table, ReturnType<typeof setTimeout>>();

    // Live updates: refetch a table shortly after it changes (batches bursts of events).
    const loaders: Record<db.Table, () => Promise<void>> = {
      briefs: () => db.fetchBriefs().then(setBriefs),
      tasks: () => db.fetchTasks().then(setTasks),
      dismissed_items: () => db.fetchDismissed().then(setDismissed),
      history: () => db.fetchHistory().then(setHistory),
    };
    const subscribe = () =>
      db.subscribeToChanges((table) => {
        clearTimeout(timers.get(table));
        timers.set(
          table,
          setTimeout(
            () =>
              loaders[table]()
                .then(() => setSyncedAt(new Date()))
                .catch((err: unknown) => setError(`Live update failed: ${message(err)}`)),
            200,
          ),
        );
      });
    (async () => {
      setStoreMode(await db.detectStore());
      void db.pruneOld().catch(() => {}); // housekeeping: the 30-day limit on earlier briefs also applies when nobody pastes
      const [b, t, d, h, p] = await Promise.all([db.fetchBriefs(), db.fetchTasks(), db.fetchDismissed(), db.fetchHistory(), db.fetchPrompt()]);
      if (cancelled) return;
      setPrompt(p);
      setBriefs(b);
      setTasks(t);
      setDismissed(d);
      setHistory(h);
      setSyncedAt(new Date());
      unsubscribe = subscribe();
    })()
      .catch((err: unknown) => {
        setLoadFailed(true);
        setError(`Couldn't load your data: ${message(err)}`);
      })
      .finally(() => setLoading(false));

    return () => {
      cancelled = true;
      unsubscribe();
      timers.forEach(clearTimeout);
    };
  }, []);

  const parsed = useMemo(() => new Map(briefs.map((b) => [b.id, analyse(b.rawText)])), [briefs]);

  // The Planner task id each brief item would get (derived, so no link table is needed).
  useEffect(() => {
    const keys = [...new Set([...parsed.values()].flatMap((p) => p?.items.map((i) => i.id) ?? []))];
    void Promise.all(keys.map(async (k) => [k, await taskIdFor(userId, k)] as const)).then((pairs) => setTaskIds(new Map(pairs)));
  }, [parsed, userId]);
  const current = briefs.find((b) => b.id === viewingId) ?? briefs[0] ?? null;
  const brief = current ? (parsed.get(current.id) ?? null) : null;

  // Earliest brief each ticket appeared in, to show how long an item has been pending.
  const firstSeen = useMemo(() => {
    const seen = new Map<string, string>();
    for (const b of briefs) {
      for (const item of parsed.get(b.id)?.items ?? []) {
        for (const ref of item.refs) {
          const prev = seen.get(ref);
          if (!prev || b.briefDate < prev) seen.set(ref, b.briefDate);
        }
      }
    }
    return seen;
  }, [briefs, parsed]);

  /** An open task covers an item if it came from the same item or shares a ticket number. */
  /**
   * The Planner task that covers an item: same derived id, a shared ticket number, or the
   * same subject. Matching on more than the id means a thread pasted in a different layout,
   * or reworded in a later brief, is still recognised — so Take never creates a duplicate.
   */
  function taskFor(item: BriefItem, done: boolean) {
    const id = taskIds.get(item.id);
    const names = [item.title, item.subject].filter(Boolean).map((n) => normTitle(n!)).filter((n) => n.length > 8);
    return tasks.find(
      (t) => t.done === done && (t.id === id || t.refs.some((r) => item.refs.includes(r)) || names.includes(normTitle(t.title))),
    );
  }

  function openTaskFor(item: BriefItem) {
    return taskFor(item, false);
  }

  function statusOf(item: BriefItem): ItemStatus {
    if (openTaskFor(item)) return "taken";
    return taskFor(item, true) ? "done" : "new";
  }

  function sinceOf(item: BriefItem) {
    if (!current) return undefined;
    const dates = item.refs.map((r) => firstSeen.get(r)).filter((d): d is string => d !== undefined);
    const earliest = dates.sort()[0];
    return earliest && earliest < current.briefDate ? shortDate(earliest) : undefined;
  }

  const snapshots = briefs.map((b) => ({ briefDate: b.briefDate, title: b.title, items: parsed.get(b.id)?.items ?? [] }));
  const archived = archivedItems(snapshots, db.KEEP_DAYS.briefs);

  // Items from earlier briefs that slipped out of today's — only on the latest brief.
  const carried =
    current && current.id === briefs[0]?.id
      ? carriedOver(snapshots).filter(
          (c) => !dismissed.has(c.item.id) && statusOf(c.item) === "new",
        )
      : [];

  const briefSummaries: BriefSummary[] = briefs.map((b) => {
    const p = parsed.get(b.id);
    return {
      id: b.id,
      title: b.title,
      briefDate: b.briefDate,
      mine: p?.items.filter((i) => i.owner === "me").length ?? 0,
      chase: p?.items.filter((i) => i.owner === "others").length ?? 0,
      meetings: p?.meetings.length ?? 0,
      isCurrent: b.id === current?.id,
    };
  });

  async function run(fn: () => Promise<void>) {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(message(err));
    }
  }

  async function log(action: HistoryAction, title: string, quadrant?: Quadrant) {
    const entry = await db.insertHistory(action, title, quadrant);
    setHistory((prev) => [entry, ...prev]);
  }

  // A paste is saved only with at least one action read from it; otherwise it says which lines it didn't recognise
  // (QA 2026-12-30: 0 actions plus junk "meetings" was saved as a good brief with no warning).
  function handleBriefText(text: string): true | string {
    if (!text.trim()) return "";
    const parsed = parseBrief(text);
    // meetings but no actions: saved, and the brief says "Found N meetings, no actions" (CR S4: the old app saved these too)
    if (!parsed.items.length && !parsed.meetings.length) {
      // the lines nothing placed; headings are recognised, so they are never listed (CR S4)
      const lines = (parsed.unrecognised?.length ? parsed.unrecognised : text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !headingOf(l))).slice(0, 3);
      const cut = (l: string) => (l.length > 60 ? l.slice(0, 57) + "…" : l);
      return `Didn't recognise these lines, so nothing was saved: ${lines.map((l) => `“${cut(l)}”`).join(", ")}. Paste the whole summary with its headings (e.g. “1. Action Required” and its table), or add the app's data section to your prompt.`;
    }
    void run(async () => {
      const saved = await db.insertBrief(text, parsed.title, parsed.date);
      setBriefs((prev) => [saved, ...prev.filter((b) => b.id !== saved.id)]);
      setViewingId(null);
    });
    return true;
  }

  function handleClearBrief() {
    if (!current || !window.confirm("Delete this brief from Supabase? Your tasks and history are kept.")) return;
    const id = current.id;
    void run(async () => {
      await db.deleteBrief(id);
      setBriefs((prev) => prev.filter((b) => b.id !== id));
      setViewingId(null);
    });
  }

  function handleTake(item: BriefItem, edit?: TakeEdit) {
    if (openTaskFor(item) || inFlight.current.has(item.id)) return;
    inFlight.current.add(item.id);
    const doneBefore = taskFor(item, true); // reopen it rather than create a second task
    void run(async () => {
      if (doneBefore) {
        // Same item came back after being completed — reopen the existing task.
        const rev = await db.setTaskDone(doneBefore, false);
        setTasks((prev) => prev.map((t) => (t.id === doneBefore.id ? { ...t, done: false, rev } : t)));
      } else {
        const task = await db.insertTask(item, userId, current?.title, edit);
        setTasks((prev) => [task, ...prev.filter((t) => t.id !== task.id)]);
      }
      await log("taken", edit?.title.trim() || item.title, item.quadrant);
    }).finally(() => inFlight.current.delete(item.id));
  }

  /** The brief lists this as completed and a Planner task still covers it: tick that task. */
  function handleCompleteFromBrief(item: BriefItem) {
    const task = openTaskFor(item);
    if (task) handleToggleDone(task);
  }

  function handleDismiss(item: BriefItem) {
    void run(async () => {
      await db.insertDismissed(item.id, item.title);
      setDismissed((prev) => new Set(prev).add(item.id));
      await log("dismissed", item.title);
    });
  }

  function handleToggleDone(task: MyTask) {
    void run(async () => {
      const rev = await db.setTaskDone(task, !task.done);
      setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, done: !t.done, rev } : t)));
      if (!task.done) await log("done", task.title, task.quadrant);
    });
  }

  async function handleSavePrompt(text: string) {
    setError(null);
    try {
      setPrompt(await db.savePrompt(text));
    } catch (err) {
      setError(`Couldn't save your prompt: ${message(err)}`);
      throw err; // keeps the editor open with the text
    }
  }

  function handleClearAll() {
    if (!window.confirm("Delete ALL pasted briefs, dismissed items and history? This can't be undone.")) return;
    const fromBrief = tasks;
    const alsoTasks =
      fromBrief.length > 0 &&
      window.confirm(
        `Also delete the ${fromBrief.length} task${fromBrief.length === 1 ? "" : "s"} Daily Brief created in your Planner?\n\nOK = delete them too · Cancel = keep them in your Planner`,
      );
    void run(async () => {
      await db.clearBriefData();
      if (alsoTasks) await db.deleteTasks(fromBrief);
      setBriefs([]);
      setDismissed(new Set());
      setHistory([]);
      setViewingId(null);
      if (alsoTasks) setTasks([]);
      setTab("today");
    });
  }

  async function handleEditTask(task: MyTask, edit: TaskEdit) {
    setError(null);
    try {
      const updated = await db.updateTask(task, edit);
      setTasks((prev) => prev.map((t) => (t.id === task.id ? updated : t)));
    } catch (err) {
      setError(`Couldn't save the task: ${message(err)}`);
      throw err; // keeps the editor open
    }
  }

  function handleRemoveTask(task: MyTask) {
    if (
      !window.confirm(
        `Delete "${task.title}" from your Planner?\n\nIt goes back to Today (or to History's earlier items, if it's from an older brief) so you can take it again later.`,
      )
    )
      return;
    void run(async () => {
      await db.deleteTask(task);
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
    });
  }

  function openPaste() {
    setTab("today");
    setPasteOpen(true);
    setPasteFocus((n) => n + 1);
  }

  const pastedAt = current ? new Date(current.createdAt) : null;
  const briefDay = brief?.date ?? (current ? fromIsoDate(current.briefDate) : null);
  const pasted = pastedAt ? ` · pasted ${clockTime(pastedAt)}` : "";
  const phoneLabel =
    tab === "today"
      ? briefDay
        ? `${dayLabel(briefDay)}${pasted}`
        : `${dayLabel(now)} · ${loadFailed ? "Couldn't load" : "No brief yet"}`
      : tab === "tasks"
        ? `${dayLabel(now)} · Your Planner`
        : `History · ${db.KEEP_DAYS.briefs} days of briefs`;
  const zone = zoneLabel(now);

  return (
    <Shell
      tab={tab}
      onTab={changeTab}
      taskCount={tasks.filter((t) => !t.done).length}
      onPaste={openPaste}
      onSignOut={onSignOut}
      email={email}
      syncedAt={syncedAt}
      phoneLabel={phoneLabel}
      status={
        brief
          ? `Brief · ${brief.date?.toLocaleDateString(undefined, { day: "numeric", month: "short" }) ?? shortDate(current!.briefDate)}`
          : loadFailed
            ? "Couldn't load"
            : "No brief yet"
      }
    >
      {error && (
        <div className="panel banner banner--bad" role="alert">
          <span className="banner-ico" aria-hidden="true">
            ▲
          </span>
          <div className="banner-text">{error}</div>
          <button className="icon-btn" onClick={() => setError(null)} title="Dismiss" aria-label="Dismiss this message">
            <XIcon />
          </button>
        </div>
      )}

      {loading ? (
        <div className="panel pnl loading" role="status">
          <span className="dot dot--ok" aria-hidden="true" />
          Loading your brief…
        </div>
      ) : tab === "history" ? (
        <HistoryView
          entries={history}
          briefs={briefSummaries}
          openTasks={tasks.filter((t) => !t.done).length}
          onViewBrief={(id) => {
            setViewingId(id);
            setTab("today");
          }}
          onClearAll={handleClearAll}
          archived={archived}
          keepDays={db.KEEP_DAYS.briefs}
          historyDays={db.KEEP_DAYS.history}
          dismissed={dismissed}
          statusOf={statusOf}
          sinceOf={sinceOf}
          onTake={handleTake}
          loadFailed={loadFailed}
        />
      ) : tab === "tasks" ? (
        <MyTasksView tasks={tasks} loadFailed={loadFailed} onToggleDone={handleToggleDone} onRemove={handleRemoveTask} onEdit={handleEditTask} />
      ) : (
        <>
          <div className="greet ph">
            <h1 className="h1">Morning brief</h1>
          </div>
          <div className="greet lap">
            <div>
              <div className="lbl page-lbl">{briefDay ? `${longDayLabel(briefDay)}${pasted}` : `${longDayLabel(now)} · ${loadFailed ? "Couldn't load" : "No brief yet"}`}</div>
              <h1 className="h1">Morning brief</h1>
            </div>
            <div className="bigclock" aria-label={`Time ${clockTime(now)}`}>
              <div className="t">
                {clockTime(now)}
                {zone && <small>{zone}</small>}
              </div>
            </div>
          </div>

          {current && current.id !== briefs[0]?.id && (
            <div className="panel banner">
              <div className="banner-text">
                Viewing a past brief from <strong>{shortDate(current.briefDate)}</strong>.
              </div>
              <button className="btn" onClick={() => setViewingId(null)}>
                Back to latest
              </button>
            </div>
          )}
          {storeMode === "local" && (
            <p className="meta local-note">
              Planner sync is on. Pasted briefs and history are kept in this browser until <code>supabase/schema.sql</code> is run in the Planner's Supabase
              project.
            </p>
          )}
          {promptOpen && prompt && <PromptPanel saved={prompt} onSave={handleSavePrompt} onClose={() => setPromptOpen(false)} />}
          {(!brief || pasteOpen) && (
            <BriefImportCard
              hasBrief={!!brief}
              prompt={prompt}
              onText={(text) => {
                const ok = handleBriefText(text);
                if (ok === true) setPasteOpen(false);
                return ok;
              }}
              onCancel={() => setPasteOpen(false)}
              onOpenPrompt={() => setPromptOpen((o) => !o)}
              focusKey={pasteFocus}
            />
          )}
          {brief && (
            <BriefView
              brief={brief}
              hidden={(id) => dismissed.has(id)}
              statusOf={statusOf}
              sinceOf={sinceOf}
              onTake={handleTake}
              onDismiss={handleDismiss}
              onComplete={handleCompleteFromBrief}
              carried={carried}
              pastedAt={pastedAt}
              now={now}
              onClear={handleClearBrief}
            />
          )}
        </>
      )}
    </Shell>
  );
}
