/** Display words for times and dates (the device's language; times on a 24-hour clock, like the Lumen apps). */

export function clockTime(d: Date): string {
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/** "Wed 23 Dec" (order and punctuation follow the device's language). */
export function dayLabel(d: Date): string {
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

/** A time as the brief gives it ("2026-10-30 07:40" or "…T07:40…") in the app's style: "Fri 30 Oct 07:40". The
    wall time is kept as written (no time-zone change); anything else is shown as it came. */
export function mailTime(s: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/.exec(s.trim());
  if (!m) return s.trim();
  const day = fromIsoDate(m[1]);
  return Number.isNaN(day.getTime()) ? s.trim() : `${dayLabel(day)} ${m[2]}:${m[3]}`;
}

/** "Wednesday 23 December". */
export function longDayLabel(d: Date): string {
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}

/** A local ISO date ("2026-12-23") as a Date at local midnight. */
export function fromIsoDate(iso: string): Date {
  return new Date(iso + "T00:00:00");
}

/** How long ago, in plain words: "just now", "5 min ago", "2 h ago", "3 days ago". */
export function agoLabel(then: Date, now: Date): string {
  const min = Math.floor((now.getTime() - then.getTime()) / 60_000);
  if (!Number.isFinite(min) || min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return d === 1 ? "1 day ago" : `${d} days ago`;
}

/** The device's short time-zone name, e.g. "GMT+8" or "SGT", or "" if the browser gives none. */
export function zoneLabel(d: Date): string {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZoneName: "short" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? "";
  } catch {
    return "";
  }
}
