import { useEffect, useState } from "react";

/** The current time, updated on each new minute (for the clock and "2 h ago"). No loop at rest: one timer a minute. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const d = new Date();
      setNow(d);
      timer = setTimeout(tick, 60_000 - (d.getSeconds() * 1000 + d.getMilliseconds()) + 50);
    };
    const d = new Date();
    timer = setTimeout(tick, 60_000 - (d.getSeconds() * 1000 + d.getMilliseconds()) + 50);
    return () => clearTimeout(timer);
  }, []);
  return now;
}

/** True while the media query matches (e.g. the laptop layout from 1000px). */
export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const handle = () => setOn(mq.matches);
    handle();
    mq.addEventListener("change", handle);
    return () => mq.removeEventListener("change", handle);
  }, [query]);
  return on;
}

export const LAPTOP = "(min-width: 1000px)"; // shell.css: rail + top bar from 1000px
