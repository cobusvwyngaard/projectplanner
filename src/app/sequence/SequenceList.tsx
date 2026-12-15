// The Sequence on a phone: per project a vertical list, "Step 1", "Step 2", and
// so on, each task a card. This is the main form of the view; the diagram is
// the same data given more room.

import type { SequenceProject } from "../lib/sequence";
import { renderCard, type GroupContext } from "./parts";

export function SequenceList({ sequence, ctx }: { sequence: SequenceProject; ctx: GroupContext }) {
  return (
    <ol className="seq-steps">
      {sequence.group.steps.map((step) => (
        <li className="seq-step" key={step.number} data-step={step.number}>
          <h3 className="seq-step-heading">Step {step.number}</h3>
          <ul className="lane-list">{step.nodes.map((node) => renderCard(node, ctx))}</ul>
        </li>
      ))}
    </ol>
  );
}
