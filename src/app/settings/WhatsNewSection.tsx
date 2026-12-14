// Settings › What's new: opens the window on the whole history. It does not
// change what the person is remembered to have seen.

import { useState } from "react";
import { WHATS_NEW } from "../../shared/whats-new";
import { WhatsNewDialog } from "../whatsnew/WhatsNewDialog";

export function WhatsNewSection() {
  const [open, setOpen] = useState(false);
  return (
    <section className="settings-section" aria-labelledby="whats-new-heading">
      <h2 id="whats-new-heading">What's new</h2>
      <p className="muted">The changes made to the planner, newest first.</p>
      <button type="button" className="button" onClick={() => setOpen(true)}>
        See what is new
      </button>
      {open && <WhatsNewDialog entries={WHATS_NEW} onClose={() => setOpen(false)} />}
    </section>
  );
}
