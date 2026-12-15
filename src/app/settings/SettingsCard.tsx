// One Settings section as a card with two columns: the title and a one-line
// description on the left, the controls on the right.

import type { ReactNode } from "react";

export function SettingsCard({
  id,
  title,
  description,
  children,
}: {
  /** The prefix of the heading's id, for example "labels" for labels-heading */
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="settings-section" aria-labelledby={`${id}-heading`}>
      <div className="settings-intro">
        <h2 id={`${id}-heading`}>{title}</h2>
        <p className="muted small">{description}</p>
      </div>
      <div className="settings-body">{children}</div>
    </section>
  );
}
