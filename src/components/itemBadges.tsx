import type { ReactNode } from "react";
import { quadrantLabel } from "../quadrant";
import type { BriefItem } from "../lib/brief";
import type { TakeEdit } from "../lib/planner";

/** new = not taken; taken = an open task covers it; done = taken before and completed. */
export type ItemStatus = "new" | "taken" | "done";

export const kindLabel = {
  reply: "Needs reply",
  action: "Action required",
  decision: "Decision required",
  follow_up: "Follow up",
  fyi: "FYI",
};

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What the item's list allows: the same handlers each list passed before the Lumen look. */
export interface ItemActions {
  onTake?: (edit?: TakeEdit) => void;
  onDismiss?: () => void;
  onComplete?: () => void;
}

/** Where an item comes from, beyond the brief itself (shown as badges). */
export interface ItemContext {
  status: ItemStatus;
  since?: string; // "Pending since 21 Dec"
  carriedFrom?: string; // short date of the earlier brief this item came from
  wasDismissed?: boolean; // in History's earlier items: dismissed before, can still be taken
}

type Tone = "" | "accent" | "ok" | "warn" | "bad";
const badge = (tone: Tone, label: string, key = label) => (
  <span key={key} className={tone ? `badge badge--${tone}` : "badge"}>
    {label}
  </span>
);

const PRIORITY: Record<BriefItem["priority"], [Tone, string]> = { critical: ["bad", "▲ Critical"], high: ["bad", "▲ High"], medium: ["", "● Medium"], low: ["", "○ Low"] };
export const priorityBadge = (p: BriefItem["priority"]) => badge(PRIORITY[p][0], PRIORITY[p][1], "p");

/** Every badge the row showed before, now as Lumen badges: a word (and a shape for states), never colour alone. */
export function itemBadges(item: BriefItem, ctx: ItemContext): ReactNode[] {
  const out: ReactNode[] = [];
  out.push(badge(item.quadrant === "do" ? "accent" : "", quadrantLabel[item.quadrant], "q"));
  if (ctx.carriedFrom) out.push(badge("warn", `◷ From ${ctx.carriedFrom} brief`));
  if (ctx.wasDismissed) out.push(badge("", "Dismissed earlier"));
  if (item.kind !== "fyi") out.push(priorityBadge(item.priority));
  if (item.topRank) out.push(badge("accent", `Top ${item.topRank}`));
  if (item.category && !/^waiting on/i.test(item.category)) out.push(badge("", item.category, "cat"));
  if (item.escalation) out.push(badge("bad", "▲ Escalation"));
  if (item.risk === "critical" || item.risk === "high") out.push(badge("warn", `${cap(item.risk)} risk`));
  if (item.due) out.push(badge("warn", `Due ${item.due.toLowerCase()}`, "due"));
  if (item.personal) out.push(badge("", "For you"));
  if (item.waitingSince) out.push(badge("warn", `◷ Waiting since ${item.waitingSince}`, "ws"));
  if (ctx.since) out.push(badge("warn", `Pending since ${ctx.since}`, "since"));
  if (item.waitingOnCustomer) out.push(badge("", "Awaiting customer"));
  if (item.canClose) out.push(badge("ok", "✓ Can close"));
  if (item.changedToday) out.push(badge("accent", "● Changed today"));
  if (item.engagement) out.push(badge("", "Engagement"));
  if (item.completed) out.push(badge("ok", "✓ Completed"));
  if (item.possible) out.push(badge("warn", "? Verify first"));
  if (item.replyRequired) out.push(badge("", "Reply needed"));
  if (item.recipientType === "cc") out.push(badge("", "CC only"));
  if (item.ageHours !== undefined)
    out.push(badge(item.ageHours >= 72 ? "warn" : "", item.ageHours < 24 ? `${Math.round(item.ageHours)}h old` : `${Math.round(item.ageHours / 24)}d old`, "age"));
  if (ctx.status === "done") out.push(badge("", "Done before"));
  if (item.suggestedReply) out.push(badge("accent", "✦ Reply drafted", "reply"));
  return out;
}
