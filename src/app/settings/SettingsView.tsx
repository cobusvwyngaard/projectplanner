// Settings (SPEC 8): labels, people, transcription, notifications, signed-in
// browsers, Claude connections and feedback.

import { ClaudeSection } from "./ClaudeSection";
import { FeedbackSection } from "./FeedbackSection";
import { LabelsSection } from "./LabelsSection";
import { NotificationsSection } from "./NotificationsSection";
import { PeopleSection } from "./PeopleSection";
import { SessionsSection } from "./SessionsSection";
import { TranscriptionSection } from "./TranscriptionSection";

export function SettingsView() {
  return (
    <div className="page settings">
      <header className="page-head">
        <h1>Settings</h1>
      </header>
      <LabelsSection />
      <PeopleSection />
      <TranscriptionSection />
      <NotificationsSection />
      <SessionsSection />
      <ClaudeSection />
      <FeedbackSection />
    </div>
  );
}
