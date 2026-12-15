// How each stage is named and drawn, and what an empty lane says.

import type { JSX } from "react";
import type { TaskStage } from "../../shared/stage";
import { ArrowRightIcon, CheckIcon, PlayIcon, WaitIcon } from "../components/icons";

export const STAGE_INFO: Record<TaskStage, { label: string; Icon: (props: { size?: number }) => JSX.Element; empty: string }> = {
  waiting: {
    label: "Waiting",
    Icon: WaitIcon,
    empty: "Nothing is waiting. Waiting is worked out from “waits for” links.",
  },
  ready: {
    label: "Ready",
    Icon: ArrowRightIcon,
    empty: "Nothing is ready. Start something from Waiting once its prerequisites are done.",
  },
  doing: {
    label: "Doing",
    Icon: PlayIcon,
    empty: "Nothing is under way. Choose Start on a task's ⋯ menu to move it here.",
  },
  done: {
    label: "Done",
    Icon: CheckIcon,
    empty: "Nothing ticked off in the last 7 days.",
  },
};
