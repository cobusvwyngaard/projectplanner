// The phone's lane strip: one tab per lane with its icon, name and count, so
// colour is never the only signal. data-lane-tab marks each tab for a drag layer.

import type { TaskStage } from "../../shared/stage";
import { STAGES } from "../lib/lanes";
import { STAGE_INFO } from "./stages";

export function LaneTabs({
  counts,
  active,
  onSelect,
  dropOn,
}: {
  counts: Readonly<Record<TaskStage, number>>;
  active: TaskStage;
  onSelect: (stage: TaskStage) => void;
  /** The tab a lifted card is over */
  dropOn: TaskStage | null;
}) {
  return (
    <div className="lane-tabs" role="tablist" aria-label="Lanes">
      {STAGES.map((stage) => {
        const { label, Icon } = STAGE_INFO[stage];
        return (
          <button
            key={stage}
            type="button"
            role="tab"
            id={`lane-tab-${stage}`}
            aria-selected={active === stage}
            aria-controls={`lane-${stage}`}
            data-lane-tab={stage}
            className={`lane-tab lane-tab--${stage}${active === stage ? " lane-tab--active" : ""}${dropOn === stage ? " lane-tab--drop" : ""}`}
            onClick={() => onSelect(stage)}
          >
            <Icon size={18} />
            <span className="lane-tab-name">{label}</span>
            <span className="count">{counts[stage]}</span>
          </button>
        );
      })}
    </div>
  );
}
