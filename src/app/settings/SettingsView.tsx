// Settings (SPEC 8): labels, people, transcription, notifications, signed-in
// browsers, Claude connections, feedback and what's new.

import { formatDate } from "../../shared/format";
import { ClaudeSection } from "./ClaudeSection";
import { FeedbackSection } from "./FeedbackSection";
import { LabelsSection } from "./LabelsSection";
import { NotificationsSection } from "./NotificationsSection";
import { PeopleSection } from "./PeopleSection";
import { SessionsSection } from "./SessionsSection";
import { TranscriptionSection } from "./TranscriptionSection";
import { WhatsNewSection } from "./WhatsNewSection";

export function SettingsView() {
  return (
    <div className="page settings">
      <LabelsSection />
      <PeopleSection />
      <TranscriptionSection />
      <NotificationsSection />
      <SessionsSection />
      <ClaudeSection />
      <FeedbackSection />
      <WhatsNewSection />
      {typeof __BUILD_DATE__ === "string" && (
        <p className="build-date" title="The day the app was last updated">
          Updated {formatDate(__BUILD_DATE__)}
        </p>
      )}
    </div>
  );
}
