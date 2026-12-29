import { useState } from "react";
import type { SavedPrompt } from "../lib/db";
import { PROMPT_TEMPLATE, hasDataSection, withDataSection } from "../lib/prompt";
import { BookIcon, CopyIcon } from "./icons";

/**
 * The user's own AI prompt, saved to their account so it can be copied from any
 * device each morning. Opens straight into editing (with the starter template) until
 * a prompt has been saved.
 */
export function PromptPanel({
  saved,
  onSave,
  onClose,
}: {
  saved: SavedPrompt;
  onSave: (text: string) => Promise<void>;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(!saved.text);
  const [draft, setDraft] = useState(saved.text || PROMPT_TEMPLATE);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = saved.text;
  const placeholders = (editing ? draft : text).match(/<[A-Z][A-Z /]+>/g);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy your prompt:", text);
    }
  }

  async function save() {
    setBusy(true);
    try {
      await onSave(draft.trim());
      setEditing(false);
    } catch {
      // the error banner explains; keep editing so nothing is lost
    } finally {
      setBusy(false);
    }
  }

  const when = saved.updatedAt
    ? new Date(saved.updatedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : undefined;

  return (
    <section className="panel pnl prompt-panel" aria-labelledby="h-prompt">
      <div className="pnl-h">
        <h2 className="h2" id="h-prompt">
          <BookIcon />
          My AI prompt
        </h2>
        <button className="btn" onClick={onClose}>
          Close
        </button>
      </div>
      <p className="meta">
        {editing
          ? "Paste or edit your prompt, then save. It's kept in your account so you can copy it from any device."
          : `Saved${when ? ` ${when}` : ""}${saved.where === "browser" ? " · in this browser only" : " · in your account"}`}
      </p>

      {editing ? (
        <>
          <textarea
            className="input mono"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={16}
            spellCheck={false}
            aria-label="Your AI prompt"
          />
          {placeholders && (
            <p className="warn-line">
              <span aria-hidden="true">▲ </span>Fill in the placeholders first: {[...new Set(placeholders)].join(", ")}
            </p>
          )}
          {!hasDataSection(draft) && (
            <p className="meta">
              Tip: add the app's data section so briefs are read exactly.{" "}
              <button className="btn" onClick={() => setDraft(withDataSection(draft))}>
                Add data section
              </button>
            </p>
          )}
          <div className="acts">
            {!text && (
              <button className="btn" onClick={() => setDraft(PROMPT_TEMPLATE)} title="Start again from the generic template">
                Reset to template
              </button>
            )}
            {text && (
              <button
                className="btn"
                onClick={() => {
                  setDraft(text);
                  setEditing(false);
                }}
              >
                Cancel
              </button>
            )}
            <button className="btn btn--primary" onClick={save} disabled={busy || !draft.trim()} title={!draft.trim() ? "Type or paste a prompt first" : undefined}>
              {busy ? "Saving…" : "Save prompt"}
            </button>
          </div>
        </>
      ) : (
        <>
          <pre className="prompt-text">{text}</pre>
          {!hasDataSection(text) && (
            <p className="meta">
              This prompt doesn't ask for the app's data section yet — edit it and press <strong>Add data section</strong> for the most reliable sorting.
            </p>
          )}
          <div className="acts">
            <button className="btn" onClick={() => setEditing(true)}>
              Edit
            </button>
            <button className="btn btn--primary" onClick={copy}>
              <CopyIcon />
              {copied ? "Copied ✓" : "Copy my prompt"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
