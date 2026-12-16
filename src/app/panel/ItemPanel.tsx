// The item panel: a 384 px panel beside the page on wide screens and a bottom
// sheet on phones. Edit a note or task, see who made and changed it, manage its
// links, read its full history with field-level diffs, and revert any change.

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { HistoryResponse } from "../../shared/api";
import { actorLabel, eventActor } from "../../shared/actors";
import { formatDay } from "../../shared/format";
import { taskStage } from "../../shared/stage";
import type { Id, ItemRef, Link, NoteView, PlannerEvent, TaskView } from "../../shared/types";
import { setArchived, setTaskDone, unplaceTask, updateNote, updateTask } from "../actions";
import { api, errorMessage } from "../api";
import { EventEntry } from "../components/events";
import { CheckIcon, ClaudeIcon, CloseIcon, NoteIcon, TaskIcon, TrashIcon, UndoIcon } from "../components/icons";
import { FromOutsideNote, ProvenanceLine, TimeAgo, labelFillStyle } from "../components/ui";
import type { DescribeContext } from "../lib/events";
import { asNote, asTask, completionEvent, linksOf, liveTitle, parseItemKey, rebuildRow } from "../lib/items";
import { ProjectSelect } from "../projects/selects";
import { VIEW_PARAM, parseBoardView } from "../lib/boardView";
import { openPrerequisiteIds, waitingForText } from "../lib/dependencies";
import { closeItem, useLocation } from "../router";
import { usePlanner } from "../store";
import { AssigneePicker, DueDateField, LabelPicker, SavingContext, TextField } from "./fields";
import { LinksSection } from "./LinksSection";

interface PanelFrameContext {
  headingId: string;
  heading: RefObject<HTMLHeadingElement | null>;
}

const FrameContext = createContext<PanelFrameContext | null>(null);
/** Whether any field of the panel is saving, for the footer. */
const SavingStateContext = createContext(false);

function useFrame(): PanelFrameContext {
  const frame = useContext(FrameContext);
  if (frame === null) throw new Error("The panel header belongs inside the panel frame.");
  return frame;
}

export function ItemPanel({ itemKey: key }: { itemKey: string }) {
  const item = useMemo(() => parseItemKey(key), [key]);
  return (
    <PanelFrame itemKey={key}>
      {item ? (
        <ItemDetails item={item} />
      ) : (
        <>
          <PanelHeader type={null} />
          <div className="panel-body">
            <p>This link does not point to a note or a task.</p>
          </div>
        </>
      )}
    </PanelFrame>
  );
}

function PanelFrame({ itemKey, children }: { itemKey: string; children: ReactNode }) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const frame = useRef<HTMLElement>(null);
  const [saving, setSaving] = useState(0);
  const report = useCallback((delta: number) => setSaving((n) => n + delta), []);
  // What had focus when the panel opened (read while rendering, before
  // anything in the panel takes focus): the list row, card or button.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));

  // When the panel closes with focus inside it, focus falls to <body>; send
  // it back to the opener, or to the item's card on the board if the opener
  // has gone, so keyboard users carry on where they were.
  useEffect(
    () => () => {
      if (document.activeElement !== null && document.activeElement !== document.body) return;
      const card = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${itemKey}"]`);
      (opener?.isConnected && opener !== document.body ? opener : card)?.focus();
    },
    [opener, itemKey],
  );

  // Focus moves into the panel when it opens, unless a field already took it.
  useEffect(() => {
    if (!frame.current?.contains(document.activeElement)) heading.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Leaving a field saves it first.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      closeItem();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const context = useMemo(() => ({ headingId, heading }), [headingId]);
  return (
    <FrameContext.Provider value={context}>
      <SavingContext.Provider value={report}>
        <SavingStateContext.Provider value={saving > 0}>
          {/* On a phone the board is dimmed behind the sheet; a tap on it closes the sheet. */}
          <div className="panel-backdrop" aria-hidden="true" onClick={closeItem} />
          <aside className="panel" role="dialog" aria-labelledby={headingId} ref={frame}>
            {children}
          </aside>
        </SavingStateContext.Provider>
      </SavingContext.Provider>
    </FrameContext.Provider>
  );
}

const EYEBROW: Record<"task" | "note", { text: string; icon: ReactNode }> = {
  task: { text: "Task", icon: <TaskIcon size={16} /> },
  note: { text: "Note", icon: <NoteIcon size={16} /> },
};

/**
 * The top of the panel: what it is, who made it, Close, and the title under
 * them. A note's header takes the note's label colour (paper when it has none),
 * so the panel reads as the sticky.
 */
function PanelHeader({
  type,
  fill,
  byClaude = false,
  children,
}: {
  type: "task" | "note" | null;
  /** A note's label colour */
  fill?: string | undefined;
  byClaude?: boolean;
  children?: ReactNode;
}) {
  const { headingId, heading } = useFrame();
  const eyebrow = type === null ? { text: "Not found", icon: null } : EYEBROW[type];
  const classes = ["panel-header", type === "note" ? (fill ? "panel-header--note label-fill" : "panel-header--note panel-header--paper") : ""];
  return (
    <header className={classes.filter(Boolean).join(" ")} style={fill ? labelFillStyle(fill) : undefined}>
      <div className="panel-bar">
        <h2 className="panel-eyebrow" id={headingId} ref={heading} tabIndex={-1}>
          {eyebrow.icon}
          {eyebrow.text}
        </h2>
        {byClaude && (
          <span className="chip chip--claude">
            <ClaudeIcon size={12} />
            Made by Claude
          </span>
        )}
        <button type="button" className="icon-button panel-close" aria-label="Close" onClick={closeItem}>
          <CloseIcon />
        </button>
      </div>
      {children}
    </header>
  );
}

function ItemDetails({ item }: { item: ItemRef }) {
  const live = usePlanner((s) => (item.type === "note" ? s.notes.get(item.id) : s.tasks.get(item.id)));
  const links = usePlanner((s) => s.links);
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [archivedRow, setArchivedRow] = useState<NoteView | TaskView | null>(null);
  const [reloads, setReloads] = useState(0);
  const linkIds = useMemo(() => linksOf(item, links.values()).map((l) => l.link.id).join(","), [links, item]);

  // Reload the history whenever the item or its links change, or after a revert.
  useEffect(() => {
    let current = true;
    api.history(item.type, item.id).then(
      (response) => {
        if (!current) return;
        setHistory(response);
        setHistoryError(null);
      },
      (err: unknown) => {
        if (current) setHistoryError(errorMessage(err));
      },
    );
    return () => {
      current = false;
    };
  }, [item.type, item.id, live?.updated_at, linkIds, reloads]);

  const rebuilt = useMemo(() => {
    if (live || !history) return null;
    const row = rebuildRow(item, history.events);
    return item.type === "note" ? asNote(row) : asTask(row);
  }, [live, history, item]);
  const row: NoteView | TaskView | null = live ?? archivedRow ?? rebuilt;
  const labelHex = usePlanner((s) => (row?.label_id ? s.labels.get(row.label_id)?.colour_hex : undefined));
  const saving = useContext(SavingStateContext);

  if (!row) {
    return (
      <>
        <PanelHeader type={item.type} />
        <div className="panel-body">{historyError ? <p role="alert">{historyError}</p> : <p className="muted">Loading…</p>}</div>
      </>
    );
  }
  const archived = row.archived_at !== null;
  const byClaude = row.prov?.created_by.kind === "claude";

  const toggleArchived = async () => {
    const result = await setArchived(item, !archived);
    if (result) setArchivedRow(result.archived_at === null ? null : result);
  };

  return (
    <>
      <PanelHeader type={item.type} fill={item.type === "note" ? labelHex : undefined} byClaude={byClaude}>
        {"from_outside" in row ? <TaskTitle task={row} disabled={archived} /> : <NoteTitle note={row} disabled={archived} />}
      </PanelHeader>
      <div className="panel-body">
        {archived && (
          <div className="banner">
            <span>This {item.type} is archived.</span>
            <button type="button" className="button" onClick={() => void toggleArchived()}>
              Unarchive
            </button>
          </div>
        )}
        {"from_outside" in row ? (
          <TaskFields task={row} events={history?.events ?? []} disabled={archived} />
        ) : (
          <NoteFields note={row} disabled={archived} />
        )}
        <ProvenanceLine prov={live?.prov ?? null} />
        <LinksSection item={item} disabled={archived} titles={history?.titles} />
        <section className="panel-section" aria-labelledby="history-heading">
          <h3 id="history-heading" className="eyebrow">
            History
          </h3>
          {history ? (
            <History item={item} history={history} onReverted={() => setReloads((n) => n + 1)} />
          ) : historyError ? (
            <p role="alert">{historyError}</p>
          ) : (
            <p className="muted">Loading the history…</p>
          )}
        </section>
      </div>
      <footer className="panel-footer">
        {!archived ? (
          <button type="button" className="button button--danger panel-archive" onClick={() => void toggleArchived()}>
            <TrashIcon size={18} />
            Archive this {item.type}
          </button>
        ) : (
          <span />
        )}
        <span className={`save-state${saving ? " save-state--saving" : ""}`} role="status">
          {saving ? (
            "Saving…"
          ) : (
            <>
              <CheckIcon size={14} />
              Saved
            </>
          )}
        </span>
      </footer>
    </>
  );
}

const required = (what: string) => (value: string) => (value.trim() === "" ? `${what} needs a title.` : null);

function TaskTitle({ task, disabled }: { task: TaskView; disabled: boolean }) {
  return (
    <TextField
      label="Title"
      large
      value={task.title}
      disabled={disabled}
      validate={required("A task")}
      onSave={async (title) => (await updateTask(task.id, { title: title.trim() })) !== undefined}
    />
  );
}

/** Where the task stands, as a plain sentence: "Ready: nothing is holding it up.", "Doing since 14 Dec 2026." */
function stageLine(task: TaskView, links: Iterable<Link>, tasks: ReadonlyMap<Id, TaskView>): string {
  const ref = { type: "task", id: task.id } as const;
  const stage = taskStage(task, openPrerequisiteIds(ref, links, tasks).length);
  if (stage === "done") return task.done_at ? `Done on ${formatDay(task.done_at)}.` : "Done.";
  if (stage === "doing") return task.doing_at ? `Doing since ${formatDay(task.doing_at)}.` : "Doing.";
  if (stage === "waiting") return `${waitingForText(ref, links, tasks) ?? "Waiting"}.`;
  return "Ready: nothing is holding it up.";
}

function TaskFields({ task, events, disabled }: { task: TaskView; events: readonly PlannerEvent[]; disabled: boolean }) {
  const users = usePlanner((s) => s.users);
  const done = task.status === "done";
  // Named from the event, so Claude's tick reads "Claude (via …)" (SPEC 5).
  const ticked = completionEvent(task, events);
  const links = usePlanner((s) => s.links);
  const tasks = usePlanner((s) => s.tasks);
  const { path, search } = useLocation();
  const onMap = path === "/board" && parseBoardView(search.get(VIEW_PARAM)) === "map";
  return (
    <>
      {task.from_outside !== null && <FromOutsideNote kind={task.from_outside} />}
      <div className="panel-actions">
        <button
          type="button"
          className={`button panel-done${done ? "" : " panel-done--open"}`}
          disabled={disabled}
          onClick={() => void setTaskDone(task.id, !done)}
        >
          {done ? <UndoIcon size={18} /> : <CheckIcon size={18} />}
          {done ? "Reopen" : "Mark done"}
        </button>
        {done && (
          <span className="panel-done-note">
            Done
            {ticked && <> · ticked off by {actorLabel(eventActor(ticked), users)}</>}
            {task.done_at && (
              <>
                {" "}
                <TimeAgo ts={task.done_at} />
              </>
            )}
          </span>
        )}
      </div>
      <div className="panel-grid">
        <AssigneePicker value={task.assignee_id} disabled={disabled} onChange={(id) => void updateTask(task.id, { assignee_id: id })} />
        <DueDateField
          value={task.due_date}
          disabled={disabled}
          onSave={async (due) => (await updateTask(task.id, { due_date: due })) !== undefined}
        />
        <ProjectSelect value={task.project_id ?? null} disabled={disabled} onChange={(id) => void updateTask(task.id, { project_id: id })} />
        <LabelPicker value={task.label_id} disabled={disabled} onChange={(id) => void updateTask(task.id, { label_id: id })} />
        <div className="field">
          <span className="field-label">{onMap ? "Board" : "Stage"}</span>
          {!onMap && <p className="small">{stageLine(task, links.values(), tasks)}</p>}
          {task.x === null ? (
            onMap && (
              <p className="muted small">
                {done
                  ? "Not on the board. The tray holds open tasks only: reopen it to place it again."
                  : "Not on the board. Drag it from the tray on the Board to place it."}
              </p>
            )
          ) : (
            <div className="inline-row">
              <span className="small">On the board</span>
              <button type="button" className="button button--small button--quiet" disabled={disabled} onClick={() => void unplaceTask(task.id)}>
                Remove from board
              </button>
            </div>
          )}
        </div>
      </div>
      <TextField
        label="Details"
        multiline
        value={task.detail}
        disabled={disabled}
        placeholder="Anything that helps get it done"
        onSave={async (detail) => (await updateTask(task.id, { detail })) !== undefined}
      />
    </>
  );
}

function NoteTitle({ note, disabled }: { note: NoteView; disabled: boolean }) {
  // A note that was just made (nothing in it yet) is ready for typing.
  const [blank] = useState(() => note.title === "" && note.body === "");
  return (
    <TextField
      label="Title"
      large
      autoFocus={blank && !disabled}
      value={note.title}
      disabled={disabled}
      placeholder="Untitled note"
      onSave={async (title) => (await updateNote(note.id, { title: title.trim() })) !== undefined}
    />
  );
}

function NoteFields({ note, disabled }: { note: NoteView; disabled: boolean }) {
  return (
    <>
      <TextField
        label="Text"
        multiline
        value={note.body}
        disabled={disabled}
        placeholder="Ideas, context, background…"
        onSave={async (body) => (await updateNote(note.id, { body })) !== undefined}
      />
      <div className="panel-grid">
        <LabelPicker value={note.label_id} disabled={disabled} onChange={(id) => void updateNote(note.id, { label_id: id })} />
      </div>
    </>
  );
}

function History({ item, history, onReverted }: { item: ItemRef; history: HistoryResponse; onReverted: () => void }) {
  const users = usePlanner((s) => s.users);
  const labels = usePlanner((s) => s.labels);
  const projects = usePlanner((s) => s.projects);
  const notes = usePlanner((s) => s.notes);
  const tasks = usePlanner((s) => s.tasks);
  const ctx: DescribeContext = useMemo(
    () => ({ users, labels, projects, titles: history.titles }),
    [users, labels, projects, history.titles],
  );
  const extras = useMemo(
    () => ({
      runs: new Map(history.runs.map((r) => [r.id, r])),
      captures: new Map(history.captures.map((c) => [c.id, c])),
    }),
    [history.runs, history.captures],
  );
  const newestFirst = useMemo(() => [...history.events].reverse(), [history.events]);
  if (newestFirst.length === 0) return <p className="muted small">No changes recorded yet.</p>;
  return (
    <ol className="timeline">
      {newestFirst.map((event) => {
        const self = event.entity_type === item.type && event.entity_id === item.id;
        const other: ItemRef | null =
          !self && (event.entity_type === "note" || event.entity_type === "task")
            ? { type: event.entity_type, id: event.entity_id }
            : null;
        const canOpen = other !== null && liveTitle(other, { notes, tasks }) !== null;
        return (
          <EventEntry
            key={event.id}
            event={event}
            ctx={ctx}
            extras={extras}
            self={self}
            open={canOpen && other ? other : undefined}
            avatar
            onReverted={onReverted}
          />
        );
      })}
    </ol>
  );
}