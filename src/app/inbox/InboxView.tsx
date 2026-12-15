// The Inbox: captures waiting to be processed, with editable transcripts.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Capture, EmailParticipant, Id, User } from "../../shared/types";
import type { Run } from "../../shared/types";
import type { CaptureDetailResponse, CaptureItemRef, CapturesResponse } from "../../shared/api";
import { api, captureAttachmentUrl, errorMessage } from "../api";
import { RevertButton, RevertConflicts, useRevert } from "../components/events";
import { AlertIcon, ChevronRightIcon, ClaudeIcon, InboxIcon, MailIcon, MicIcon, NoteIcon, TaskIcon, TypeIcon, UndoIcon, UploadIcon } from "../components/icons";
import {
  attachmentKind,
  collapseBody,
  emailSubject,
  formatSize,
  participantChipLabel,
  participantGroups,
  parseParticipants,
} from "../lib/email";
import { useDraft } from "../hooks";
import { navigate, openItem } from "../router";
import { store, usePlanner } from "../store";
import { reportError } from "../toast";
import { Avatar, EmptyState, TaskProject, TimeAgo } from "../components/ui";
import { CaptureAudio } from "../capture/AudioPlayer";

type StatusFilter = "new" | "claimed" | "processed" | "ignored" | "all";

const FILTERS: readonly { id: StatusFilter; label: string }[] = [
  { id: "new", label: "New" },
  { id: "claimed", label: "Claimed" },
  { id: "processed", label: "Processed" },
  { id: "ignored", label: "Ignored" },
  { id: "all", label: "All" },
];

/** The title of a capture's card: what kind of thing it is. */
function kindTitle(kind: Capture["kind"]): string {
  if (kind === "voice") return "Voice note";
  if (kind === "file") return "Audio upload";
  if (kind === "email") return "Email";
  return "Text note";
}

function KindIcon({ kind }: { kind: Capture["kind"] }) {
  if (kind === "voice") return <MicIcon size={20} />;
  if (kind === "file") return <UploadIcon size={20} />;
  if (kind === "email") return <MailIcon size={20} />;
  return <TypeIcon size={20} />;
}

/** "1 task and 2 notes": what a run made, counted from the items it created. */
function madeSummary(items: readonly CaptureItemRef[]): string {
  const created = items.filter((i) => i.actions.includes("create"));
  const count = (type: CaptureItemRef["type"]) => created.filter((i) => i.type === type).length;
  const parts = [
    { n: count("task"), one: "task", many: "tasks" },
    { n: count("note"), one: "note", many: "notes" },
  ]
    .filter((p) => p.n > 0)
    .map((p) => `${p.n} ${p.n === 1 ? p.one : p.many}`);
  if (parts.length > 0) return `Claude made ${parts.join(" and ")}`;
  const changed = items.filter((i) => i.type !== "link").length;
  if (changed > 0) return `Claude changed ${changed} ${changed === 1 ? "item" : "items"}`;
  return "Claude went through this";
}

export function InboxView({ onCapture }: { onCapture: () => void }) {
  const users = usePlanner((s) => s.users);
  const capturesMap = usePlanner((s) => s.captures);
  const newCount = useMemo(() => [...capturesMap.values()].filter((c) => c.inbox_status === "new").length, [capturesMap]);

  const [status, setStatus] = useState<StatusFilter>("new");
  const [captures, setCaptures] = useState<Capture[]>([]);
  const [runs, setRuns] = useState<Map<Id, Run>>(new Map());
  const [next, setNext] = useState<string | null>(null);
  const [problem, setProblem] = useState<CapturesResponse["transcription"]["problem"]>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<Id>>(new Set());
  const [details, setDetails] = useState<Map<Id, CaptureDetailResponse>>(new Map());

  const mergeRuns = useCallback((incoming: readonly Run[]) => {
    setRuns((prev) => {
      const next = new Map(prev);
      for (const r of incoming) next.set(r.id, r);
      return next;
    });
  }, []);

  const load = useCallback(async (filter: StatusFilter) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.captures({ status: filter, limit: 30 });
      setCaptures(res.captures);
      setNext(res.next);
      setProblem(res.transcription.problem);
      mergeRuns(res.runs);
      for (const c of res.captures) store.putCapture(c);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [mergeRuns]);

  useEffect(() => {
    void load(status);
  }, [status, load]);

  // Live updates from the store's captures map.
  useEffect(() => {
    setCaptures((prev) => {
      let changed = false;
      const byId = new Map(prev.map((c) => [c.id, c]));
      const nextList = prev.map((c) => {
        const sc = capturesMap.get(c.id);
        if (sc && sc !== c) {
          changed = true;
          return sc;
        }
        return c;
      });
      for (const sc of capturesMap.values()) {
        if (!byId.has(sc.id) && (status === "all" || sc.inbox_status === status)) {
          nextList.unshift(sc);
          changed = true;
        }
      }
      return changed ? nextList : prev;
    });
  }, [capturesMap, status]);

  const loadMore = async () => {
    if (!next) return;
    setLoadingMore(true);
    try {
      const res = await api.captures({ status, before: next, limit: 30 });
      setCaptures((prev) => [...prev, ...res.captures.filter((c) => !prev.some((p) => p.id === c.id))]);
      setNext(res.next);
      setProblem(res.transcription.problem);
      mergeRuns(res.runs);
      for (const c of res.captures) store.putCapture(c);
    } catch (err) {
      reportError(err);
    } finally {
      setLoadingMore(false);
    }
  };

  const updateCapture = useCallback(async (id: Id, body: { text?: string; inbox_status?: "new" | "ignored" | "processed" }) => {
    try {
      const res = await api.updateCapture(id, body);
      setCaptures((prev) => prev.map((c) => (c.id === id ? res.row : c)));
      store.putCapture(res.row);
      return res.row;
    } catch (err) {
      reportError(err);
      return null;
    }
  }, []);

  // Details load once and stay: for the "Show details" section, and for an
  // email card's attachments, which arrive when the email has been read.
  const detailPending = useRef<Set<Id>>(new Set());
  const loadDetail = useCallback(
    async (id: Id) => {
      if (detailPending.current.has(id) || details.has(id)) return;
      detailPending.current.add(id);
      try {
        const d = await api.capture(id);
        setDetails((prev) => {
          const m = new Map(prev);
          m.set(id, d);
          return m;
        });
        mergeRuns(d.runs);
      } catch (err) {
        reportError(err);
      } finally {
        detailPending.current.delete(id);
      }
    },
    [details, mergeRuns],
  );

  const toggleExpand = useCallback(
    async (id: Id) => {
      setExpanded((prev) => {
        const nextSet = new Set(prev);
        if (nextSet.has(id)) nextSet.delete(id);
        else nextSet.add(id);
        return nextSet;
      });
      await loadDetail(id);
    },
    [loadDetail],
  );

  return (
    <div className="page inbox">
      {problem === "missing_key" && (
        <p className="banner" role="status">
          Transcription is not set up. Add the ELEVENLABS_API_KEY secret (see SETUP.md).
        </p>
      )}
      {problem === "bad_key" && (
        <p className="banner" role="status">
          ElevenLabs refused the API key. Check the ELEVENLABS_API_KEY secret (see SETUP.md).
        </p>
      )}

      <div className="inbox-tabs" role="group" aria-label="Inbox filter">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className="inbox-tab"
            aria-pressed={status === f.id}
            onClick={() => setStatus(f.id)}
          >
            {f.label}
            {f.id === "new" && newCount > 0 && <span className="count count--hot">{newCount}</span>}
          </button>
        ))}
      </div>

      {error && <p className="notice notice--error" role="alert">{error}</p>}
      {loading && (
        <div className="skeleton-card" role="status" aria-label="Loading the inbox">
          <div className="skeleton skeleton--tile" />
          <div className="skeleton skeleton--line skeleton--short" />
          <div className="skeleton skeleton--line" />
          <div className="skeleton skeleton--line skeleton--medium" />
        </div>
      )}

      {!loading && captures.length === 0 && status === "new" && (
        <EmptyState
          icon={<InboxIcon size={28} />}
          title="All caught up"
          actions={
            <button type="button" className="button button--primary button--large" onClick={onCapture}>
              <MicIcon size={18} /> Record a voice note
            </button>
          }
        >
          New voice notes, emails and uploads land here. Claude files them and checks with you when unsure.
        </EmptyState>
      )}
      {!loading && captures.length === 0 && status !== "new" && <p className="empty">Nothing in the inbox here.</p>}

      <ul className="capture-list">
        {captures.map((capture) => (
          <CaptureCard
            key={capture.id}
            capture={capture}
            users={users}
            runs={runs}
            expanded={expanded.has(capture.id)}
            detail={details.get(capture.id)}
            onToggleExpand={() => void toggleExpand(capture.id)}
            onUpdate={(body) => void updateCapture(capture.id, body)}
            onLoadDetail={(id) => void loadDetail(id)}
            onReverted={() => {
              setDetails(new Map());
              void load(status);
            }}
          />
        ))}
      </ul>

      {next && (
        <div className="load-more">
          <button type="button" className="button" disabled={loadingMore} onClick={() => void loadMore()}>
            {loadingMore ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
    </div>
  );
}

interface CardProps {
  capture: Capture;
  users: ReadonlyMap<Id, User>;
  runs: Map<Id, Run>;
  expanded: boolean;
  detail: CaptureDetailResponse | undefined;
  onToggleExpand: () => void;
  onUpdate: (body: { text?: string; inbox_status?: "new" | "ignored" | "processed" }) => void;
  /** Ask the Inbox for this capture's detail (attachments, runs, items) */
  onLoadDetail: (id: Id) => void;
  /** A run was undone from this card: the Inbox loads everything again */
  onReverted: () => void;
}

function CaptureCard({ capture, users, runs, expanded, detail, onToggleExpand, onUpdate, onLoadDetail, onReverted }: CardProps) {
  const isEmail = capture.kind === "email";
  const author = capture.author_user_id === null ? null : users.get(capture.author_user_id) ?? null;
  const runId = capture.processed_by_run_id ?? capture.claimed_by_run_id;
  const run = runId ? runs.get(runId) ?? detail?.runs.find((r) => r.id === runId) : undefined;
  const actorName = run?.user_id ? users.get(run.user_id)?.display_name : undefined;

  // An email card lists its attachments as soon as the email has been read, and a card Claude
  // worked on lists what Claude did.
  useEffect(() => {
    const wantsDetail =
      (capture.kind === "email" && capture.transcript_status === "done") || capture.processed_by_run_id !== null;
    if (wantsDetail && detail === undefined) onLoadDetail(capture.id);
  }, [capture.kind, capture.transcript_status, capture.processed_by_run_id, capture.id, detail, onLoadDetail]);

  const saveTranscript = useCallback(
    async (next: string) => {
      const updated = await api.updateCapture(capture.id, { text: next });
      store.putCapture(updated.row);
      return true;
    },
    [capture.id],
  );

  // A failed save keeps the typing and reports the reason in a toast.
  const draft = useDraft(capture.text ?? "", async (next) => {
    try {
      return await saveTranscript(next);
    } catch (err) {
      reportError(err);
      return false;
    }
  });

  // Retries a voice/file transcription, or reads an email again.
  const retryCapture = async () => {
    try {
      const res = await api.retryCapture(capture.id);
      store.putCapture(res.capture);
    } catch (err) {
      reportError(err);
    }
  };

  const showRetry =
    !isEmail &&
    (capture.transcript_status === "failed" ||
      (capture.transcript_status === "pending" &&
        Date.now() - new Date(capture.created_at).getTime() > 10 * 60 * 1000));

  return (
    <li className="capture-card" data-capture-id={capture.id}>
      <div className="capture-card-head">
        <span className="capture-tile" aria-hidden="true">
          <KindIcon kind={capture.kind} />
        </span>
        <div className="capture-heading">
          {isEmail ? (
            <h3 className="email-subject">{emailSubject(capture.email_subject)}</h3>
          ) : (
            <h3 className="capture-title">{kindTitle(capture.kind)}</h3>
          )}
          <p className="capture-by">
            {isEmail ? (
              <>
                <span className="capture-kind">{kindTitle(capture.kind)}</span>
                <span aria-hidden="true">·</span>
                <EmailSender capture={capture} />
              </>
            ) : (
              author && <Avatar user={author} decorative />
            )}
            {!isEmail && <span className="capture-author">{author?.display_name ?? "Someone"}</span>}
            <span aria-hidden="true">·</span>
            <TimeAgo ts={capture.created_at} />
            {capture.email_sender_verified === 0 && <span className="badge badge--warning">Sender not verified</span>}
          </p>
        </div>
        {capture.processed_by_run_id !== null && (
          <span className="chip chip--claude">
            <ClaudeIcon size={12} />
            Claude filed this
          </span>
        )}
      </div>

      {isEmail && <ParticipantChips participants={parseParticipants(capture.email_participants_json)} users={users} />}

      {(capture.kind === "voice" || capture.kind === "file") && capture.r2_key && (
        <CaptureAudio captureId={capture.id} durationS={capture.duration_s} />
      )}

      {isEmail && (
        <div className="capture-transcript">
          {capture.transcript_status === "pending" && <p className="muted">Reading the email…</p>}
          {capture.transcript_status === "failed" && capture.transcript_error && (
            <p className="capture-failed" role="alert">
              <AlertIcon size={16} />
              <span>{capture.transcript_error}</span>
            </p>
          )}
          {capture.transcript_status === "done" && <EmailBody text={capture.text ?? ""} />}
        </div>
      )}

      {!isEmail && (
        <div className="capture-transcript">
          {capture.transcript_status === "pending" && <p className="muted">Transcribing…</p>}
          {capture.transcript_status === "failed" && capture.transcript_error && (
            <p className="capture-failed" role="alert">
              <AlertIcon size={16} />
              <span>{capture.transcript_error}</span>
            </p>
          )}
          <textarea
            className="input textarea"
            value={draft.draft}
            onChange={(e) => draft.change(e.target.value)}
            onBlur={() => void draft.commit()}
            rows={4}
          />
          {draft.error && <p className="field-error" role="alert">{draft.error}</p>}
          <div className="button-row">
            <button type="button" className="button button--small" disabled={draft.saving} onClick={() => void draft.commit()}>
              {draft.saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      )}

      {isEmail && capture.transcript_status === "failed" && (
        <button type="button" className="button button--small" onClick={() => void retryCapture()}>
          Retry
        </button>
      )}

      {showRetry && (
        <button type="button" className="button button--small" onClick={() => void retryCapture()}>
          Retry transcription
        </button>
      )}

      {isEmail && detail !== undefined && detail.attachments.length > 0 && (
        <ul className="email-attachments">
          {detail.attachments.map((attachment) => (
            <li key={attachment.id}>
              {attachment.too_large === 1 ? (
                <span className="muted">
                  {attachment.filename} · {attachmentKind(attachment.filename, attachment.mime)} · Too large to keep
                </span>
              ) : (
                <a href={captureAttachmentUrl(capture.id, attachment.id)} download={attachment.filename}>
                  {attachment.filename} · {attachmentKind(attachment.filename, attachment.mime)} ·{" "}
                  {formatSize(attachment.size_bytes)}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}

      {runId && (
        <ClaudeBox
          runId={runId}
          summary={run?.summary ?? null}
          actorName={actorName ?? "someone"}
          detail={detail}
          onReverted={onReverted}
        />
      )}

      <div className="button-row capture-actions">
        {capture.inbox_status === "new" && (
          <>
            <button type="button" className="button button--small" onClick={() => onUpdate({ inbox_status: "ignored" })}>
              Ignore
            </button>
            <button type="button" className="button button--small button--primary" onClick={() => onUpdate({ inbox_status: "processed" })}>
              Mark as processed
            </button>
          </>
        )}
        {(capture.inbox_status === "ignored" || capture.inbox_status === "processed") && (
          <button type="button" className="button button--small" onClick={() => onUpdate({ inbox_status: "new" })}>
            Back to inbox
          </button>
        )}
        {capture.inbox_status === "claimed" && <p className="muted small">Claude is working on this capture.</p>}
      </div>

      <button type="button" className="link-button" onClick={onToggleExpand}>
        {expanded ? "Hide details" : "Show details"}
      </button>
      {expanded && !detail && <p className="muted small">Loading…</p>}
      {expanded && detail && (
        <div className="capture-detail">
          {detail.items.length === 0 ? (
            <p className="muted small">No items changed.</p>
          ) : (
            <ul>
              {detail.items.map((item) => (
                <li key={`${item.type}:${item.id}`}>
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => {
                      if (item.type === "note" || item.type === "task") openItem({ type: item.type, id: item.id });
                    }}
                  >
                    {item.title}
                  </button>
                  <span className="muted small"> {item.actions.join(", ")}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * What Claude did with a capture, from the run that claimed or processed it: the run's summary,
 * a row for each note and task it made or changed (each opens that item), a link to the run in
 * Activity and "Undo what Claude did", which reverts the whole run.
 */
function ClaudeBox({
  runId,
  summary,
  actorName,
  detail,
  onReverted,
}: {
  runId: Id;
  summary: string | null;
  actorName: string;
  detail: CaptureDetailResponse | undefined;
  onReverted: () => void;
}) {
  const users = usePlanner((s) => s.users);
  const labels = usePlanner((s) => s.labels);
  const projects = usePlanner((s) => s.projects);
  const revert = useRevert(
    (confirm) => api.revertRun(runId, confirm),
    onReverted,
    () => api.run(runId).then((d) => d.titles),
  );
  const items = detail?.items ?? [];
  const rows = items.filter((item): item is CaptureItemRef & { type: "note" | "task" } => item.type !== "link");
  const ctx = useMemo(() => ({ users, labels, projects, titles: {} }), [users, labels, projects]);

  return (
    <section className="capture-claude" aria-label="What Claude did">
      <p className="capture-claude-title">
        <ClaudeIcon size={14} />
        {detail ? madeSummary(items) : "Claude worked on this"}
      </p>
      <p className="capture-claude-by">
        <span className="badge badge--claude">Claude (via {actorName})</span>
      </p>
      {summary && <p className="run-summary">{summary}</p>}
      {rows.length > 0 && (
        <ul className="capture-claude-items">
          {rows.map((item) => (
            <li key={`${item.type}:${item.id}`}>
              <button type="button" className="capture-claude-row" onClick={() => openItem({ type: item.type, id: item.id })}>
                {item.type === "task" ? <TaskIcon size={18} /> : <NoteIcon size={18} />}
                <span className="capture-claude-row-title">{item.title}</span>
                {item.type === "task" && <ClaudeRowProject taskId={item.id} />}
                <ChevronRightIcon size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="button-row">
        <button type="button" className="button button--small" onClick={() => navigate(`/activity?run=${runId}`)}>
          View in Activity
        </button>
        {items.length > 0 && (
          <RevertButton
            revert={revert}
            label="Undo what Claude did"
            title="Undo every change this run made"
            icon={<UndoIcon size={16} />}
          />
        )}
      </div>
      <RevertConflicts revert={revert} ctx={ctx} />
    </section>
  );
}

/** The project chip of a task Claude made, when the task is still there. */
function ClaudeRowProject({ taskId }: { taskId: Id }) {
  const projectId = usePlanner((s) => s.tasks.get(taskId)?.project_id ?? null);
  return <TaskProject projectId={projectId} />;
}

/** The sender of an email capture: the name and the address. */
function EmailSender({ capture }: { capture: Capture }) {
  const sender = parseParticipants(capture.email_participants_json).find((person) => person.role === "from");
  const senderName = sender?.name ?? "";
  const senderAddress = sender?.address ?? capture.email_from ?? "";
  return (
    <>
      {senderName !== "" && <span className="capture-author">{senderName}</span>}
      <span className="capture-address">{senderAddress}</span>
    </>
  );
}

/** The From, To and Cc people as chips: a planner person's name, or the address. */
function ParticipantChips({
  participants,
  users,
}: {
  participants: readonly EmailParticipant[];
  users: ReadonlyMap<Id, User>;
}) {
  const groups = participantGroups(participants);
  if (groups.length === 0) return null;
  return (
    <div className="email-participants">
      {groups.map((group) => (
        <p className="email-participants-row" key={group.role}>
          <span className="email-participants-label">{group.label}</span>
          {group.people.map((person) => (
            <span className="email-chip" key={`${person.role}:${person.address}`}>
              {participantChipLabel(person, users)}
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}

/** The body of a read email: plain text, collapsed after the first lines. */
function EmailBody({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const body = collapseBody(text, open);
  return (
    <div className="email-body">
      <p className="email-body-text">{body.shown}</p>
      {body.collapsible && (
        <button type="button" className="link-button" onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}