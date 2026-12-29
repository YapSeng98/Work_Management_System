import type { BriefItem } from "../lib/brief";
import { ArrowRightIcon, CheckIcon, XIcon } from "./icons";
import { itemBadges, kindLabel, type ItemActions, type ItemContext } from "./itemBadges";

export type { ItemActions, ItemContext, ItemStatus } from "./itemBadges";

/** "✓ In My Tasks": a status, not a control (nothing to press, so nothing disabled to explain). */
export function InMyTasks() {
  return (
    <span className="badge badge--ok in-tasks" title="Already a task in your Planner">
      <i aria-hidden="true">✓</i>In My Tasks
    </span>
  );
}

/** The action buttons for an item, the same choices as before: Take / Take again, Dismiss, Mark done in Planner. */
export function ItemButtons({ item, ctx, actions, note }: { item: BriefItem; ctx: ItemContext; actions: ItemActions; note?: boolean }) {
  const taken = ctx.status === "taken";
  const { onTake, onDismiss, onComplete } = actions;
  return (
    <>
      {onComplete && taken && (
        <button className="btn btn--primary" onClick={onComplete} title="The brief says this is done — tick the Planner task">
          <CheckIcon />
          Mark done in Planner
        </button>
      )}
      {onTake && taken && !onComplete && <InMyTasks />}
      {onTake && !taken && (
        <>
          {note && ctx.status === "new" && <span className="note">→ a task in your Planner</span>}
          {onDismiss && (
            <button className="icon-btn" onClick={onDismiss} aria-label={`Dismiss: ${item.title}`} title="Dismiss">
              <XIcon />
            </button>
          )}
          <button
            className={ctx.status === "done" ? "btn" : "btn btn--primary"}
            onClick={() => onTake()}
            aria-label={`${ctx.status === "done" ? "Take again" : "Take"} to Planner: ${item.title}`}
            title="Create this as a task in your Planner"
          >
            {ctx.status === "done" ? "Take again" : "Take"}
            <ArrowRightIcon />
          </button>
        </>
      )}
    </>
  );
}

/**
 * One brief item: rank, title (opens the detail), who and which ticket, the next step, its badges,
 * then Dismiss and Take. The detail (suggested reply, Edit & take, what goes to the Planner) is
 * one tap away on the title.
 */
export function BriefItemRow({
  item,
  ctx,
  actions,
  rank,
  selected,
  onOpen,
}: {
  item: BriefItem;
  ctx: ItemContext;
  actions: ItemActions;
  rank?: number;
  selected?: boolean;
  onOpen: () => void;
}) {
  const sub = [item.customer, item.from && `Last from ${item.from}`, item.refs.length ? item.refs.join(", ") : undefined, kindLabel[item.kind]]
    .filter(Boolean)
    .join(" · ");
  const hasActs = !!(actions.onTake || (actions.onComplete && ctx.status === "taken"));
  return (
    <div className={`item${rank === undefined ? " no-rk" : ""}${selected ? " sel" : ""}${ctx.status === "taken" ? " is-taken" : ""}`}>
      {rank !== undefined && (
        <span className={`rk${rank === 1 ? " top" : ""}`} aria-hidden="true">
          {rank}
        </span>
      )}
      <div className="i-main">
        <button className="i-open" onClick={onOpen} aria-haspopup="dialog">
          <span className="i-title">{item.title}</span>
        </button>
        {sub && <div className="i-sub">{sub}</div>}
        {item.action && (
          <div className="i-next">
            <ArrowRightIcon />
            <span>{item.action}</span>
          </div>
        )}
        <div className="i-badges">{itemBadges(item, ctx)}</div>
      </div>
      {hasActs && (
        <div className="i-acts">
          <ItemButtons item={item} ctx={ctx} actions={actions} note />
        </div>
      )}
    </div>
  );
}
