// Small building blocks shared by the views: label and project chips, avatars, due-date
// chips, provenance badges, times and a two-step confirm button.

import { useState, type CSSProperties, type ReactNode } from "react";
import { actorLabel } from "../../shared/actors";
import { textColourFor } from "../../shared/colour";
import { dueState } from "../../shared/dates";
import { formatDateTime, formatDue, relativeTime } from "../../shared/format";
import type { ActorRef, FromOutside, Id, Label, Project, Provenance, User } from "../../shared/types";
import { useNow } from "../hooks";
import { personColour } from "../lib/members";
import { usePlanner } from "../store";
import { AlertIcon, CalendarIcon, ClaudeIcon, SettingsIcon, WaitIcon } from "./icons";

export function LabelChip({ label, small = false }: { label: Pick<Label, "name" | "colour_hex" | "archived_at">; small?: boolean }) {
  return (
    <span className={`label-chip label-fill${small ? " label-chip--small" : ""}`} style={labelFillStyle(label.colour_hex)}>
      {label.name || "Untitled label"}
      {label.archived_at !== null && <span className="visually-hidden"> (archived)</span>}
    </span>
  );
}

/** The style that fills a sticky or a panel header with a label's colour (see .label-fill in styles.css). */
export function labelFillStyle(hex: string): CSSProperties & { "--fill": string; "--fill-ink": string } {
  return { "--fill": hex, "--fill-ink": textColourFor(hex) };
}

/** The label of an item, by id (archived labels included). */
export function ItemLabel({ labelId, small = false }: { labelId: Id | null; small?: boolean }) {
  const label = usePlanner((s) => (labelId === null ? undefined : s.labels.get(labelId)));
  return label ? <LabelChip label={label} small={small} /> : null;
}

/** A small chip with a project's colour and name. */
export function ProjectChip({ project }: { project: Pick<Project, "name" | "colour_hex" | "archived_at"> }) {
  return (
    <span
      className="project-chip"
      title={project.archived_at === null ? `Project: ${project.name}` : `Project: ${project.name} (archived)`}
    >
      <span className="project-dot" style={{ background: project.colour_hex }} aria-hidden="true" />
      <span className="project-chip-name">{project.name}</span>
      <span className="visually-hidden">{project.archived_at === null ? " (project)" : " (archived project)"}</span>
    </span>
  );
}

/** The project of a task, by id (archived projects included). */
export function TaskProject({ projectId }: { projectId: Id | null }) {
  const project = usePlanner((s) => (projectId === null ? undefined : s.projects.get(projectId)));
  return project ? <ProjectChip project={project} /> : null;
}

type AvatarSize = "md" | "lg";

/**
 * A person's avatar: a circle with their initials in their colour (22 px; "md" is 28, "lg" 36).
 * With a title it is announced as an image with that name; "decorative" hides it when a name
 * beside it already says who.
 */
export function Avatar({
  user,
  size,
  title,
  decorative = false,
  className,
}: {
  user: Pick<User, "id" | "initials" | "display_name">;
  size?: AvatarSize;
  title?: string;
  decorative?: boolean;
  className?: string;
}) {
  const colour = usePlanner((s) => personColour(user.id, [...s.users.keys()]));
  const name = title ?? user.display_name;
  const classes = ["avatar", `avatar--person-${colour}`, size ? `avatar--${size}` : "", className ?? ""].filter(Boolean).join(" ");
  return decorative ? (
    <span className={classes} aria-hidden="true">
      {user.initials}
    </span>
  ) : (
    <span className={classes} role="img" title={name} aria-label={name}>
      {user.initials}
    </span>
  );
}

/** Who made or changed something: a person's avatar, and Claude always as the purple star, never a letter. */
export function ActorAvatar({ actor, prefix = "", size }: { actor: ActorRef; prefix?: string; size?: AvatarSize }) {
  const users = usePlanner((s) => s.users);
  const name = prefix + actorLabel(actor, users);
  const user = actor.kind === "human" && actor.user_id !== null ? users.get(actor.user_id) : undefined;
  if (user) return <Avatar user={user} size={size} title={name} />;
  const classes = `avatar avatar--${actor.kind}${size ? ` avatar--${size}` : ""}`;
  return (
    <span className={classes} role="img" title={name} aria-label={name}>
      {actor.kind === "claude" ? <ClaudeIcon size={size === "lg" ? 18 : 14} /> : actor.kind === "system" ? <SettingsIcon size={14} /> : null}
    </span>
  );
}

/** Initials of whoever a task is assigned to. */
export function AssigneeChip({ userId }: { userId: Id | null }) {
  const user = usePlanner((s) => (userId === null ? undefined : s.users.get(userId)));
  return user ? <Avatar user={user} title={`Assigned to ${user.display_name}`} /> : null;
}

/** A small purple star when Claude made the item, and nothing otherwise. */
export function ClaudeMark({ prov }: { prov: Provenance | null }) {
  if (prov?.created_by.kind !== "claude") return null;
  return <ClaudeIcon size={14} className="claude-mark" role="img" aria-hidden={false} aria-label="Created by Claude" />;
}
/**
 * Due date: amber when due today or soon, red when overdue (open tasks only).
 * With `withIcon` it has the calendar (or, when overdue, the alert icon and the word "Overdue").
 */
export function DueChip({ due, done, withIcon = false }: { due: string | null; done: boolean; withIcon?: boolean }) {
  const today = usePlanner((s) => s.today);
  if (due === null) return null;
  const state = done ? "later" : dueState(due, today);
  const words = state === "overdue" ? "Overdue: " : "Due ";
  const text = formatDue(due, today);
  const overdue = withIcon && state === "overdue";
  return (
    <span className={`due-chip due-chip--${state ?? "later"}`} title={`${words}${text}`}>
      {withIcon && (overdue ? <AlertIcon size={14} /> : <CalendarIcon size={14} />)}
      {overdue ? `Overdue · ${text}` : text}
    </span>
  );
}

/** A task that waits for open tasks says so, in the words the list and the panel use. */
export function WaitingNote({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span className={`task-waiting ${className}`.trim()} title={text}>
      <WaitIcon size={14} />
      <span className="task-waiting-text">{text}</span>
    </span>
  );
}

export function TimeAgo({ ts, now }: { ts: string; now?: Date }) {
  const clock = useNow();
  return (
    <time dateTime={ts} title={formatDateTime(ts)}>
      {relativeTime(ts, now ?? clock)}
    </time>
  );
}

/** Why a task counts as coming from outside, said in red (SPEC section 5). */
export function FromOutsideNote({ kind }: { kind: FromOutside }) {
  return (
    <span className="from-outside">
      {kind === "unregistered" ? "From an unregistered email address" : "From an email whose sender is not verified"}
    </span>
  );
}

/** Who created an item and who last changed it, with when: the item panel's quiet attribution. */
export function ProvenanceLine({ prov }: { prov: Provenance | null }) {
  const users = usePlanner((s) => s.users);
  if (!prov) return null;
  const created = actorLabel(prov.created_by, users);
  const changed = actorLabel(prov.changed_by, users);
  return (
    <dl className="provenance provenance--detailed">
      <div>
        <dt>Created by</dt>
        <dd>
          <Badge kind={prov.created_by.kind}>{created}</Badge> <TimeAgo ts={prov.created_at} />
        </dd>
      </div>
      {prov.changed_at !== prov.created_at && (
        <div>
          <dt>Last changed by</dt>
          <dd>
            <Badge kind={prov.changed_by.kind}>{changed}</Badge> <TimeAgo ts={prov.changed_at} />
          </dd>
        </div>
      )}
    </dl>
  );
}
function Badge({ kind, children }: { kind: string; children: ReactNode }) {
  return <span className={`badge badge--${kind}`}>{children}</span>;
}

/** A button that asks "Are you sure?" in place before acting. */
export function ConfirmButton({
  children,
  question,
  confirmLabel,
  onConfirm,
  className = "button",
  disabled = false,
}: {
  children: ReactNode;
  question: string;
  confirmLabel: string;
  onConfirm: () => void;
  className?: string;
  disabled?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className={className} disabled={disabled} onClick={() => setAsking(true)}>
        {children}
      </button>
    );
  }
  return (
    <span className="confirm" role="group" aria-label={question}>
      <span className="confirm-question">{question}</span>
      <button
        type="button"
        className="button button--danger"
        autoFocus
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </button>
      <button type="button" className="button button--quiet" onClick={() => setAsking(false)}>
        Cancel
      </button>
    </span>
  );
}

/**
 * An empty view that says what is missing and offers the next step: an icon
 * on a soft tile, a short title, a line of help and the actions that follow.
 */
export function EmptyState({
  icon,
  tone = "accent",
  title,
  children,
  actions,
}: {
  icon: ReactNode;
  tone?: "accent" | "success";
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className={`empty-state-tile empty-state-tile--${tone}`} aria-hidden="true">
        {icon}
      </span>
      <h2>{title}</h2>
      <p>{children}</p>
      {actions !== undefined && <div className="empty-state-actions">{actions}</div>}
    </div>
  );
}
