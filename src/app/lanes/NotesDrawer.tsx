// Notes have no stage, so they are not on the Lanes board. This drawer lists
// them (a bottom sheet on a phone, a dialog on a wide screen); choosing one
// opens it in the item panel.

import { useMemo } from "react";
import { CloseIcon, NoteIcon } from "../components/icons";
import { EmptyState } from "../components/ui";
import { useModalFocus } from "../hooks";
import { noteTitle } from "../lib/items";
import { linkedTaskCounts } from "../lib/lanes";
import { openItem, showInMap } from "../router";
import { usePlanner } from "../store";

export function NotesButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="button button--quiet lane-tool" aria-haspopup="dialog" aria-label="Notes" onClick={onClick}>
      <NoteIcon size={18} />
      <span className="lane-tool-label" aria-hidden="true">Notes</span>
    </button>
  );
}

export function NotesDrawer({ onClose }: { onClose: () => void }) {
  const ref = useModalFocus(onClose);
  const notes = usePlanner((s) => s.notes);
  const tasks = usePlanner((s) => s.tasks);
  const links = usePlanner((s) => s.links);
  const labels = usePlanner((s) => s.labels);
  const list = useMemo(
    () => [...notes.values()].filter((n) => n.archived_at === null).sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    [notes],
  );
  const counts = useMemo(() => linkedTaskCounts(links.values(), tasks), [links, tasks]);
  return (
    <div className="modal-backdrop sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} className="modal lane-sheet" role="dialog" aria-modal="true" aria-label="Notes">
        <header className="modal-head">
          <h2>Notes</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        {list.length === 0 ? (
          <EmptyState icon={<NoteIcon size={28} />} title="No notes yet">
            Notes are for loose thinking. Add one from the Map, or link a note to a task to see it on the task's card.
          </EmptyState>
        ) : (
          <ul className="rows lane-notes">
            {list.map((note) => {
              const label = note.label_id ? labels.get(note.label_id) : undefined;
              const colour = label?.colour_hex;
              const linked = counts.get(note.id) ?? 0;
              return (
                <li className="lane-note" key={note.id}>
                  <div className="row">
                    <span className={`row-swatch${colour ? "" : " row-swatch--plain"}`} style={colour ? { background: colour } : undefined} aria-hidden="true" />
                    <button
                      type="button"
                      className="row-main"
                      onClick={() => {
                        onClose();
                        openItem({ type: "note", id: note.id });
                      }}
                    >
                      <span className="row-body">
                        <span className="row-title">{noteTitle(note)}</span>
                        <span className="row-meta">
                          {label && <span>{label.name}</span>}
                          <span>{linked === 0 ? "No linked tasks" : linked === 1 ? "1 linked task" : `${linked} linked tasks`}</span>
                        </span>
                      </span>
                    </button>
                  </div>
                  <button
                    type="button"
                    className="button button--quiet jump-map"
                    aria-label={`Show in Map: ${noteTitle(note)}`}
                    onClick={() => {
                      onClose();
                      showInMap({ type: "note", id: note.id });
                    }}
                  >
                    Show in Map
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
