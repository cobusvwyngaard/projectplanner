// Jump (docs/board-redesign.md section 2.7): search tasks and notes by title and
// go to one. Recent items come first. A bottom sheet on a phone, a dialog on a
// wide screen. Choosing a task is for the board to handle; a note opens in the
// panel, with "Show in Map" beside it.

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { ItemRef } from "../../shared/types";
import { CloseIcon, NoteIcon, SearchIcon, TaskIcon } from "../components/icons";
import { useModalFocus } from "../hooks";
import { jumpSearch, recentKeys, type JumpEntry } from "../lib/jump";
import { usePlanner } from "../store";

export function JumpButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="button button--quiet lane-tool" aria-haspopup="dialog" aria-label="Jump to a task or note" aria-keyshortcuts="/ Control+K Meta+K" onClick={onClick}>
      <SearchIcon size={18} />
      <span className="lane-tool-label" aria-hidden="true">Jump</span>
    </button>
  );
}

export function JumpDialog({ onChoose, onShowInMap, onClose }: { onChoose: (ref: ItemRef) => void; onShowInMap: (ref: ItemRef) => void; onClose: () => void }) {
  const ref = useModalFocus(onClose);
  const tasks = usePlanner((s) => s.tasks);
  const notes = usePlanner((s) => s.notes);
  const [query, setQuery] = useState("");
  // The visited items as they were when Jump opened.
  const [recent] = useState(() => recentKeys());
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(() => jumpSearch(query, { tasks, notes }, recent), [query, tasks, notes, recent]);
  const first = results.recent[0] ?? results.tasks[0] ?? results.notes[0];
  const searching = query.trim() !== "";

  const moveFocus = (e: KeyboardEvent<HTMLElement>) => {
    const buttons = [...(ref.current?.querySelectorAll<HTMLElement>(".jump-pick") ?? [])];
    const at = buttons.findIndex((b) => b === document.activeElement);
    const next = e.key === "ArrowDown" ? at + 1 : e.key === "ArrowUp" ? at - 1 : null;
    if (next === null) return;
    e.preventDefault();
    if (next < 0) input.current?.focus();
    else buttons[Math.min(next, buttons.length - 1)]?.focus();
  };

  const group = (title: string, list: readonly JumpEntry[]) =>
    list.length === 0 ? null : (
      <section className="jump-group" aria-label={title}>
        <h3>{title}</h3>
        <ul className="rows">
          {list.map((entry) => (
            <li className="row" key={`${entry.ref.type}:${entry.ref.id}`}>
              <button type="button" className="row-main jump-pick" onClick={() => onChoose(entry.ref)}>
                {entry.ref.type === "task" ? <TaskIcon size={18} /> : <NoteIcon size={18} />}
                <span className="row-body">
                  <span className="row-title">{entry.title}</span>
                  <span className="row-meta">
                    <span>{entry.ref.type === "task" ? (entry.done ? "Task · Done" : "Task") : "Note"}</span>
                  </span>
                </span>
              </button>
              {entry.ref.type === "note" && (
                <button type="button" className="button button--quiet jump-map" onClick={() => onShowInMap(entry.ref)}>
                  Show in Map<span className="visually-hidden">: {entry.title}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <div className="modal-backdrop sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} className="modal lane-sheet jump-sheet" role="dialog" aria-modal="true" aria-label="Jump" onKeyDown={moveFocus}>
        <header className="modal-head">
          <h2>Jump</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <label className="jump-search">
          <SearchIcon size={18} />
          <input
            ref={input}
            className="input"
            type="search"
            autoFocus
            autoComplete="off"
            enterKeyHint="go"
            aria-label="Find a task or note"
            placeholder="Find a task or note"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && first) {
                e.preventDefault();
                onChoose(first.ref);
              }
            }}
          />
        </label>
        <div className="jump-results">
          {group("Recent", results.recent)}
          {group("Tasks", results.tasks)}
          {group("Notes", results.notes)}
          {!first && (
            <p className="jump-empty" role="status">
              {searching ? "Nothing matches. Try fewer words." : "Type to find a task or a note. The ones you open appear here."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
