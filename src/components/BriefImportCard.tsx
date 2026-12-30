import { useEffect, useRef, useState } from "react";
import type { SavedPrompt } from "../lib/db";
import { BookIcon, CopyIcon } from "./icons";

/**
 * The paste box. Analysis happens as soon as text is pasted or typed — there's no "Analyse"
 * button. With no brief yet it's always shown; otherwise Paste brief (top bar or tab bar) opens it.
 */
export function BriefImportCard({
  hasBrief,
  prompt,
  onText,
  onCancel,
  onOpenPrompt,
  focusKey,
}: {
  hasBrief: boolean;
  prompt: SavedPrompt | null;
  onText: (text: string) => true | string; // true: read and saved; else what to tell the person
  onCancel: () => void;
  onOpenPrompt: () => void;
  focusKey: number; // changes each time Paste brief is pressed
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!focusKey || !box.current) return;
    box.current.focus({ preventScroll: true });
    box.current.closest("section")?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [focusKey]);

  async function copyPrompt() {
    if (!prompt?.text) return onOpenPrompt(); // nothing saved yet — open the editor instead
    try {
      await navigator.clipboard.writeText(prompt.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy your prompt:", prompt.text);
    }
  }

  function handleChange(text: string) {
    setDraft(text);
    if (!text.trim()) {
      setError(null);
      return;
    }
    const r = onText(text);
    if (r === true) {
      setDraft("");
      setError(null);
    } else {
      setError(r || "Couldn't find any items in this text — paste the full Daily Work Brief, including the section headings.");
    }
  }

  return (
    <section className="panel panel--raised paste" aria-labelledby="h-paste">
      <span className="brackets" aria-hidden="true" />
      <div className="paste-h">
        <span className="ai-mark" aria-hidden="true">
          ✦
        </span>
        <h2 className="h2" id="h-paste">
          Paste your brief
        </h2>
      </div>
      <p className="meta">Sorted as soon as you paste it: yours, your team's, and waiting on others. Nothing to click.</p>
      <textarea
        ref={box}
        className="input paste-box"
        value={draft}
        onChange={(e) => handleChange(e.target.value)}
        placeholder="Paste today's brief from your AI assistant here…"
        aria-label="Brief text"
        rows={6}
      />
      {error && (
        <p className="err" role="alert">
          <span aria-hidden="true">▲ </span>
          {error}
        </p>
      )}
      <div className="acts">
        <button className="btn" onClick={copyPrompt} title={prompt?.text ? "Copy your saved AI prompt" : "Save your AI prompt first"}>
          <CopyIcon />
          {copied ? "Copied ✓" : "Copy my prompt"}
        </button>
        <button className="btn" onClick={onOpenPrompt} title="View or edit your saved AI prompt">
          <BookIcon />
          My prompt
        </button>
        {hasBrief && (
          <button className="btn btn--ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </section>
  );
}
