// Settings › What's new: opens the window on the whole history. It does not
// change what the person is remembered to have seen.

import { useState } from "react";
import { WHATS_NEW } from "../../shared/whats-new";
import { WhatsNewDialog } from "../whatsnew/WhatsNewDialog";
import { SettingsCard } from "./SettingsCard";

export function WhatsNewSection() {
  const [open, setOpen] = useState(false);
  return (
    <SettingsCard id="whats-new" title="What's new" description="The changes made to the planner, newest first.">
      <div className="button-row">
        <button type="button" className="button" onClick={() => setOpen(true)}>
          See what is new
        </button>
      </div>
      {open && <WhatsNewDialog entries={WHATS_NEW} onClose={() => setOpen(false)} />}
    </SettingsCard>
  );
}
