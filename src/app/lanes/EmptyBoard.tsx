// A board with no tasks at all: say so kindly and offer the first Task or Note.

import { useState, type FormEvent } from "react";
import { NEW_NOTE, createNote, createTask } from "../actions";
import { NoteIcon, TaskIcon } from "../components/icons";
import { EmptyState } from "../components/ui";
import { nearestFreeSpot, occupiedBoxes } from "../../shared/placement";
import { openItem } from "../router";
import { usePlanner } from "../store";

export function EmptyBoard() {
  const notes = usePlanner((s) => s.notes);
  const tasks = usePlanner((s) => s.tasks);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  const addNote = async () => {
    const spot = nearestFreeSpot({ x: 0, y: 0, ...NEW_NOTE }, occupiedBoxes(notes.values(), tasks.values()));
    const note = await createNote(spot);
    if (note) openItem({ type: "note", id: note.id });
  };

  const addTask = async (e: FormEvent) => {
    e.preventDefault();
    const text = title.trim();
    if (!text || busy) return;
    setBusy(true);
    const task = await createTask({ title: text });
    setBusy(false);
    // On failure the title stays so nothing typed is lost.
    if (task) openItem({ type: "task", id: task.id });
  };

  return (
    <div className="lanes-empty">
      <EmptyState
        icon={<TaskIcon size={28} />}
        title="A blank board"
        actions={
          adding ? (
            <form className="inline-form" onSubmit={(e) => void addTask(e)}>
              <input
                className="input"
                autoFocus
                value={title}
                placeholder="Task title"
                aria-label="New task title"
                maxLength={200}
                onChange={(e) => setTitle(e.target.value)}
              />
              <button type="submit" className="button button--primary" disabled={busy || title.trim() === ""}>
                Add
              </button>
              <button type="button" className="button button--quiet" onClick={() => setAdding(false)}>
                Cancel
              </button>
            </form>
          ) : (
            <>
              <button type="button" className="button" aria-label="Add a task" onClick={() => setAdding(true)}>
                <TaskIcon size={18} /> Task
              </button>
              <button type="button" className="button" aria-label="Add a note" onClick={() => void addNote()}>
                <NoteIcon size={18} /> Note
              </button>
            </>
          )
        }
      >
        Tasks line up here by what they are waiting for, what is ready and what is under way. Add your first task or note.
      </EmptyState>
    </div>
  );
}
