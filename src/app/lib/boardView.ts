// The views of the Board page: Lanes (the default), Sequence and the Map (the
// free canvas). The view is kept in the address as ?view=.

export type BoardView = "lanes" | "sequence" | "map";

/** The name of the address parameter that keeps the board view. */
export const VIEW_PARAM = "view";

/** The name of the address parameter that asks the Map to centre on an item (kind:id). */
export const FOCUS_PARAM = "focus";

export const BOARD_VIEWS: readonly { id: BoardView; label: string }[] = [
  { id: "lanes", label: "Lanes" },
  { id: "sequence", label: "Sequence" },
  { id: "map", label: "Map" },
];

/** The view an address asks for; anything unknown is Lanes. */
export function parseBoardView(value: string | null): BoardView {
  return BOARD_VIEWS.find((v) => v.id === value)?.id ?? "lanes";
}
