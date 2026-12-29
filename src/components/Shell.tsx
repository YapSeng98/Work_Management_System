import { useEffect, useState, type ReactNode } from "react";
import type { Tab } from "../types";
import { PLANNER_URL } from "../lib/planner";
import { chooseTheme, currentTheme, followDevice, type Theme } from "../lib/theme";
import { clockTime } from "../lib/format";
import { BriefMark, ExternalIcon, HistoryIcon, ListChecksIcon, LogOutIcon, MoonIcon, PasteIcon, SunIcon, TodayIcon } from "./icons";

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: "today", label: "Today", icon: <TodayIcon /> },
  { id: "tasks", label: "My Tasks", icon: <ListChecksIcon /> },
  { id: "history", label: "History", icon: <HistoryIcon /> },
];

/** "Synced 10:12": when the app last read your data from the database (first load or a live update). */
export function SyncLine({ at }: { at: Date | null }) {
  return (
    <span className="sync">
      <span className={at ? "dot dot--ok" : "dot"} aria-hidden="true" />
      {at ? `Synced ${clockTime(at)}` : "Not synced yet"}
    </span>
  );
}

function ThemeButton({ theme, onChange }: { theme: Theme; onChange: (t: Theme) => void }) {
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <button className="icon-btn" onClick={() => onChange(chooseTheme(next))} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
      {theme === "dark" ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}

/**
 * The Lumen app shell: the rail and top bar on a laptop (from 1000px), the top row and the tab bar
 * (with Paste brief inside it) on a phone. The page itself comes in as children.
 */
export function Shell({
  tab,
  onTab,
  taskCount,
  onPaste,
  onSignOut,
  email,
  syncedAt,
  status,
  phoneLabel,
  children,
}: {
  tab: Tab;
  onTab: (t: Tab) => void;
  taskCount: number;
  onPaste: () => void;
  onSignOut: () => void;
  email: string;
  syncedAt: Date | null;
  status: string; // "Brief · 23 Dec" or "No brief yet"
  phoneLabel: string; // the phone's top line, e.g. "Wed 23 Dec · Brief 08:05"
  children: ReactNode;
}) {
  const signOutTitle = email ? `Sign out (${email})` : "Sign out";
  const [theme, setTheme] = useState<Theme>(currentTheme);
  useEffect(() => followDevice(setTheme), []);
  return (
    <>
      <div className="shell">
        <nav className="rail" aria-label="Main">
          <div className="brand">
            <BriefMark className="mk" />
            <span>Daily Brief</span>
          </div>
          {TABS.map((t) => (
            <button key={t.id} className="nav" aria-current={tab === t.id ? "page" : undefined} onClick={() => onTab(t.id)}>
              {t.icon}
              {t.label}
              {t.id === "tasks" && taskCount > 0 && (
                <span className="badge nav-count" aria-label={`${taskCount} open`}>
                  {taskCount}
                </span>
              )}
            </button>
          ))}
          <div className="foot">
            <div className="lbl grp">Linked app</div>
            <div className="apps">
              <a href={PLANNER_URL} target="_blank" rel="noreferrer">
                <TodayIcon />
                Planner
                <ExternalIcon className="ext" />
              </a>
            </div>
            <div className="rail-meta">
              <SyncLine at={syncedAt} />
              <button className="btn" onClick={onSignOut} title={signOutTitle}>
                <LogOutIcon />
                Sign out
              </button>
            </div>
          </div>
        </nav>

        <main className="main">
          <div className="topbar bar-blur lap">
            <span className="tb-status lbl">{status}</span>
            <div className="sp" />
            <ThemeButton theme={theme} onChange={setTheme} />
            <button className="btn btn--primary" onClick={onPaste}>
              <PasteIcon />
              Paste brief
            </button>
          </div>

          <div className="top ph">
            <div className="when">
              <span className="lbl">{phoneLabel}</span>
              <SyncLine at={syncedAt} />
            </div>
            <ThemeButton theme={theme} onChange={setTheme} />
            <button className="icon-btn" onClick={onSignOut} aria-label="Sign out" title={signOutTitle}>
              <LogOutIcon />
            </button>
          </div>

          {children}
        </main>
      </div>

      <nav className="tabbar bar-blur ph" aria-label="Main">
        {TABS.map((t) => (
          <button key={t.id} aria-current={tab === t.id ? "page" : undefined} onClick={() => onTab(t.id)}>
            {t.icon}
            {t.id === "tasks" && taskCount > 0 ? `My Tasks · ${taskCount}` : t.label}
          </button>
        ))}
        <button className="tab-add" aria-label="Paste brief" onClick={onPaste}>
          <PasteIcon />
        </button>
      </nav>
    </>
  );
}
