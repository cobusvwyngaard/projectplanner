// Settings (SPEC 8): labels, people, transcription, signed-in browsers,
// Claude connections and feedback.

import { ClaudeSection } from "./ClaudeSection";
import { FeedbackSection } from "./FeedbackSection";
import { LabelsSection } from "./LabelsSection";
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
      <SessionsSection />
      <ClaudeSection />
      <FeedbackSection />
    </div>
  );
}
