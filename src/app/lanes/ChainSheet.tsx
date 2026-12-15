// The Chain sheet (phone, docs/board-redesign.md section 2.7) and the chain bar
// (both layouts). The sheet is half the screen high at the bottom and leaves the
// lanes above it usable: the steps in order, the selected one marked, Previous and
// Next, and a tap on a step goes to it.

import { BackIcon, ChevronRightIcon, CloseIcon } from "../components/icons";
import { useModalFocus } from "../hooks";
import type { Id } from "../../shared/types";
import { taskTitle } from "../lib/items";
import type { LaneChain } from "../lib/chain";
import { STAGE_INFO } from "./stages";

export interface ChainControls {
  chain: LaneChain;
  previous: Id | null;
  next: Id | null;
  onGo: (id: Id) => void;
  /** Stop showing the chain (the selection goes) */
  onClear: () => void;
}

export function ChainSheet({ chain, previous, next, onGo, onClear, onClose }: ChainControls & { onClose: () => void }) {
  const ref = useModalFocus(onClear);
  return (
    <div className="modal-backdrop sheet-backdrop chain-backdrop">
      <div ref={ref} tabIndex={-1} className="modal lane-sheet chain-sheet" role="dialog" aria-label="Chain">
        <header className="modal-head">
          <h2>Chain</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <ol className="chain-steps">
          {chain.steps.map((step) => {
            const here = step.task.id === chain.selected;
            return (
              <li key={step.task.id}>
                <button type="button" className={`chain-step${here ? " chain-step--here" : ""}`} aria-current={here ? "step" : undefined} onClick={() => onGo(step.task.id)}>
                  <span className="chain-step-number">{step.number}</span>{" "}
                  <span className="chain-step-title">{taskTitle(step.task)}</span>{" "}
                  <span className="chain-step-stage">· {STAGE_INFO[step.stage].label}</span>
                  {here && <ChevronRightIcon size={18} className="chain-step-here" />}
                </button>
              </li>
            );
          })}
        </ol>
        <div className="button-row chain-sheet-actions">
          <button type="button" className="button button--large" disabled={previous === null} onClick={() => previous !== null && onGo(previous)}>
            <BackIcon size={18} /> Previous
          </button>
          <button type="button" className="button button--large" disabled={next === null} onClick={() => next !== null && onGo(next)}>
            Next <ChevronRightIcon size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** The strip under the header while a task is selected: what the chain is, how to move along it and clear it. */
export function ChainBar({
  chain,
  title,
  phone,
  previous,
  next,
  onGo,
  onClear,
  onSteps,
}: Omit<ChainControls, "chain"> & {
  /** Null when the selected task has no dependency */
  chain: LaneChain | null;
  title: string;
  phone: boolean;
  /** Reopen the Chain sheet (phone) */
  onSteps: () => void;
}) {
  return (
    <div className="chain-bar" role="group" aria-label="Chain">
      <span className="chain-bar-text">
        {chain ? <strong>{chain.steps.length} steps</strong> : <strong>No dependencies</strong>}
        <span className="chain-bar-title"> · {title}</span>
      </span>
      {chain && !phone && (
        <>
          <button type="button" className="button button--quiet" disabled={previous === null} onClick={() => previous !== null && onGo(previous)}>
            <BackIcon size={16} /> Previous
          </button>
          <button type="button" className="button button--quiet" disabled={next === null} onClick={() => next !== null && onGo(next)}>
            Next <ChevronRightIcon size={16} />
          </button>
        </>
      )}
      {chain && phone && (
        <button type="button" className="button button--quiet" onClick={onSteps}>
          Steps
        </button>
      )}
      <button type="button" className="button button--quiet" onClick={onClear}>
        Clear
      </button>
    </div>
  );
}
