// How a card looks while a task is selected: in its chain (with the chain's
// order number), the selected one itself, or dimmed. The same language as the
// Lanes chain focus: an accent outline and a number, everything else dimmed.

import type { Id } from "../../shared/types";
import { chainEdgeKeys, selectionChain, type SequenceChain, type SequenceGroup, type SequenceNode } from "../lib/sequence";

export type NodeFocus = "plain" | "selected" | "chain" | "dim";

export interface GroupFocus {
  selected: Id | null;
  chain: SequenceChain | null;
  /** "from>to" node ids of the arrows in the chain */
  arrows: ReadonlySet<string>;
}

const NONE: GroupFocus = { selected: null, chain: null, arrows: new Set() };

/** The focus of one project's group for the selected task; nothing when the task is not in it. */
export function groupFocus(group: SequenceGroup, selected: Id | null): GroupFocus {
  if (selected === null || !group.tasks.has(selected)) return NONE;
  const chain = selectionChain(group, selected);
  return { selected, chain, arrows: chain ? chainEdgeKeys(group, selected, chain) : new Set() };
}

export function nodeFocus(node: SequenceNode, focus: GroupFocus): { state: NodeFocus; number: number | null } {
  const { selected, chain } = focus;
  if (selected === null) return { state: "plain", number: null };
  const holdsSelected = node.tasks.some((t) => t.id === selected);
  // A task with no dependencies has no chain: nothing else is dimmed for it.
  if (!chain) return { state: holdsSelected ? "selected" : "plain", number: null };
  const numbers = node.tasks.flatMap((t) => chain.numbers.get(t.id) ?? []);
  const number = numbers.length > 0 ? Math.min(...numbers) : null;
  if (holdsSelected) return { state: "selected", number };
  return { state: number !== null ? "chain" : "dim", number };
}
