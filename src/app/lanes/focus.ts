// How a lane card looks while a task is selected: the task itself, a member of
// its chain (with its order number), or dimmed. Dimmed cards stay visible and
// usable; the chain is marked by an outline and a number, never colour alone.

import type { Id } from "../../shared/types";

export type CardFocus = "plain" | "selected" | "chain" | "dim";

export interface LaneFocus {
  selected: Id | null;
  /** The order numbers of the chain, or null when the selected task has no chain */
  numbers: ReadonlyMap<Id, number> | null;
  /** Tasks that are part of any dependency, which can show a chain */
  linked: ReadonlySet<Id>;
}

export const NO_FOCUS: LaneFocus = { selected: null, numbers: null, linked: new Set() };

export function cardFocus(focus: LaneFocus, id: Id): { state: CardFocus; number: number | null } {
  const { selected, numbers } = focus;
  if (selected === null) return { state: "plain", number: null };
  const number = numbers?.get(id) ?? null;
  if (id === selected) return { state: "selected", number };
  // A task with no dependencies has no chain: nothing else is dimmed for it.
  if (numbers === null) return { state: "plain", number: null };
  return { state: number !== null ? "chain" : "dim", number };
}
