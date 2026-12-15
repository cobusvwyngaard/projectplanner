// The Board page: a view switcher (Lanes, Sequence, Map) over the chosen view.
// The Map is the free canvas and is loaded only when it is opened, because
// React Flow is the largest part of the app.

import { Suspense, lazy, type ReactNode } from "react";
import { BoardIcon } from "../components/icons";
import { EmptyState } from "../components/ui";
import { BOARD_VIEWS, VIEW_PARAM, parseBoardView, type BoardView } from "../lib/boardView";
import { LanesView } from "../lanes/LanesView";
import { followLink, setParam, useLocation } from "../router";
import "../lanes/lanes.css";

const MapView = lazy(() => import("./BoardView"));

/** Lanes, Sequence and Map as one segmented control. */
export function ViewSwitcher({ view }: { view: BoardView }) {
  return (
    <div className="segmented view-switcher" role="group" aria-label="Board view">
      {BOARD_VIEWS.map((v) => (
        <button
          key={v.id}
          type="button"
          className="segment"
          aria-pressed={view === v.id}
          onClick={() => setParam(VIEW_PARAM, v.id === "lanes" ? null : v.id)}
        >
          {v.label}
        </button>
      ))}
    </div>
  );
}

export function BoardPage() {
  const { search } = useLocation();
  const view = parseBoardView(search.get(VIEW_PARAM));
  const switcher = <ViewSwitcher view={view} />;
  if (view === "lanes") return <LanesView switcher={switcher} />;
  return (
    <div className="board-page">
      <div className="board-bar">{switcher}</div>
      <div className="board-page-body">{view === "map" ? <MapScreen /> : <SequenceSoon />}</div>
    </div>
  );
}

function MapScreen(): ReactNode {
  return (
    <Suspense
      fallback={
        <div className="skeleton-card view-skeleton" role="status" aria-label="Loading the board">
          <div className="skeleton skeleton--line" />
          <div className="skeleton skeleton--line skeleton--medium" />
          <div className="skeleton skeleton--line skeleton--short" />
        </div>
      }
    >
      <MapView />
    </Suspense>
  );
}

function SequenceSoon() {
  return (
    <div className="board-soon">
      <EmptyState
        icon={<BoardIcon size={28} />}
        title="Sequence is coming soon"
        actions={
          <a className="button" href="/board" onClick={(e) => followLink(e, () => setParam(VIEW_PARAM, null))}>
            Back to Lanes
          </a>
        }
      >
        It will show what waits for what, step by step. Until then, Lanes shows what is waiting, ready, doing and done.
      </EmptyState>
    </div>
  );
}
