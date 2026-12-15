// The app shell: header with the navigation (a bottom tab bar on phones), the
// current view, the item panel over it and the toasts.

import { Suspense, lazy, useEffect, useRef, useState, type JSX, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { ActivityView } from "./activity/ActivityView";
import { ActivityIcon, BoardIcon, FeedbackIcon, InboxIcon, ListIcon, LockIcon, LogoMark, MicIcon, PlusIcon, ProjectsIcon, SettingsIcon, WifiOffIcon } from "./components/icons";
import { CaptureSheet } from "./capture/CaptureSheet";
import { FeedbackSheet } from "./capture/FeedbackSheet";
import { InboxView } from "./inbox/InboxView";
import { isTypingTarget } from "./board/shortcuts";
import { NotificationPrompt } from "./components/NotificationPrompt";
import { Avatar } from "./components/ui";
import { useIsPhone } from "./hooks";
import { memberSummary } from "./lib/members";
import { ListView } from "./list/ListView";
import { useLock } from "./lock/LockGate";
import { ItemPanel } from "./panel/ItemPanel";
import { ProjectsView } from "./projects/ProjectsView";
import { ROUTES, followLink, goTo, navigate, routeOf, useLocation, type Route } from "./router";
import { SettingsView } from "./settings/SettingsView";
import { api } from "./api";
import { store, useLoadStatus, usePlanner, useSyncTrouble } from "./store";
import { Toasts } from "./toast";
import { WhatsNewHost } from "./whatsnew/WhatsNewHost";

// React Flow is the largest part of the app; phones open the list first.
const BoardView = lazy(() => import("./board/BoardView"));

const ICONS: Record<Route, (props: { size?: number }) => JSX.Element> = {
  board: BoardIcon,
  list: ListIcon,
  projects: ProjectsIcon,
  inbox: InboxIcon,
  activity: ActivityIcon,
  settings: SettingsIcon,
};

export function App() {
  const status = useLoadStatus();
  if (status.phase === "ready") return <Shell />;
  if (status.phase === "error") return <LoadError message={status.message} />;
  return <Splash text="Loading the planner…" />;
}

function Splash({ text }: { text: string }) {
  return (
    <div className="splash" role="status">
      <LogoMark size={44} />
      <p>{text}</p>
    </div>
  );
}

function LoadError({ message }: { message: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="splash" role="alert">
      <LogoMark size={44} />
      <h1>The planner could not load</h1>
      <p className="muted">{message}</p>
      <button
        type="button"
        className="button button--primary"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void store.start().finally(() => setBusy(false));
        }}
      >
        {busy ? "Trying again…" : "Try again"}
      </button>
    </div>
  );
}

function Shell() {
  const { path, search } = useLocation();
  const phone = useIsPhone();
  const trouble = useSyncTrouble();
  const route: Route | null = path === "/" ? (phone ? "list" : "board") : routeOf(path);
  const item = search.get("item");
  const [captureOpen, setCaptureOpen] = useState(false);
  const [captureAutoStart, setCaptureAutoStart] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  // The route only, never the open item: feedback says where, not what.
  const feedbackPage = ROUTES.find((r) => r.route === route)?.path ?? "/";
  const openCapture = (autoStart: boolean) => {
    setCaptureAutoStart(autoStart);
    setCaptureOpen(true);
  };
  useEffect(() => {
    void api.captures({ status: "new", limit: 100 }).then((res) => {
      for (const c of res.captures) store.putCapture(c);
    }).catch(() => undefined);
  }, []);

  // "/" opens the board on wide screens and the list on phones.
  useEffect(() => {
    if (path === "/") navigate((phone ? "/list" : "/board") + window.location.search, { replace: true });
  }, [path, phone]);

  const routeLabel = ROUTES.find((r) => r.route === route)?.label;
  useEffect(() => {
    document.title = routeLabel ? `${routeLabel} · Planner` : "Planner";
  }, [routeLabel]);

  // C opens the capture sheet on a wide screen, unless the person is typing or a dialog is open.
  useEffect(() => {
    if (phone) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "c" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target) || document.querySelector('[role="dialog"], dialog[open]') !== null) return;
      e.preventDefault();
      setCaptureAutoStart(true);
      setCaptureOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phone]);

  return (
    <div className={`app app--${route ?? "missing"}${item !== null ? " app--panel" : ""}`}>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      {!phone && <Sidebar current={route} onCapture={() => openCapture(true)} onFeedback={() => setFeedbackOpen(true)} />}
      <div className="app-column">
        <header className="app-header">
          {routeLabel !== undefined && <h1 className="app-title">{routeLabel}</h1>}
          {phone && <AvatarMenu current={route} onFeedback={() => setFeedbackOpen(true)} />}
        </header>
        {trouble && (
          <p className="sync-banner" role="status">
            <WifiOffIcon size={18} />
            <span>
              <strong>Cannot reach the planner right now.</strong> Retrying; your changes show once it is back.
            </span>
          </p>
        )}
        <main className="app-main" id="main" tabIndex={-1}>
          <View route={route} onCapture={() => openCapture(true)} />
        </main>
        {phone && <TabBar current={route} onCapture={() => openCapture(true)} />}
      </div>
      {item !== null && <ItemPanel key={item} itemKey={item} />}
      {captureOpen && (
        <CaptureSheet
          autoStart={captureAutoStart}
          onClose={() => setCaptureOpen(false)}
          onFeedback={() => {
            setCaptureOpen(false);
            setFeedbackOpen(true);
          }}
        />
      )}
      {feedbackOpen && (
        <FeedbackSheet
          page={feedbackPage}
          onClose={() => setFeedbackOpen(false)}
          onBack={() => {
            setFeedbackOpen(false);
            openCapture(false);
          }}
        />
      )}
      {route !== null && <WhatsNewHost blocked={captureOpen || feedbackOpen || item !== null} />}
      <NotificationPrompt blocked={captureOpen || feedbackOpen || item !== null} />
      <Toasts />
    </div>
  );
}
function View({ route, onCapture }: { route: Route | null; onCapture: () => void }) {
  switch (route) {
    case "board":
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
          <BoardView />
        </Suspense>
      );
    case "list":
      return <ListView />;
    case "projects":
      return <ProjectsView />;
    case "inbox":
      return <InboxView onCapture={onCapture} />;
    case "activity":
      return <ActivityView />;
    case "settings":
      return <SettingsView />;
    case null:
      return (
        <div className="page">
          <h1>Not found</h1>
          <p className="muted">There is nothing at this address.</p>
          <button type="button" className="button" onClick={() => goTo("list")}>
            Go to the list
          </button>
        </div>
      );
  }
}

/** The pages in the order the navigation shows them. */
const NAV_ORDER: readonly Route[] = ["board", "list", "inbox", "projects", "activity", "settings"];
/** The four pages on the phone's tab bar, either side of the capture button. */
const TAB_ROUTES: readonly Route[] = ["board", "list", "inbox", "activity"];

function entryOf(route: Route): { route: Route; path: string; label: string } {
  const entry = ROUTES.find((r) => r.route === route);
  if (!entry) throw new Error(`No route called ${route}.`);
  return entry;
}

/** The number of captures still new, for the Inbox. */
function useNewCaptures(): number {
  return usePlanner((s) => [...s.captures.values()].filter((c) => c.inbox_status === "new").length);
}

function NavLink({ route, current, size, count }: { route: Route; current: Route | null; size: number; count: number }) {
  const { path, label } = entryOf(route);
  const Icon = ICONS[route];
  return (
    <a
      href={path}
      className="nav-link"
      aria-current={current === route ? "page" : undefined}
      onClick={(e) => followLink(e, () => goTo(route))}
    >
      <Icon size={size} />
      <span>{label}</span>
      {route === "inbox" && count > 0 && <span className="count count--hot">{count}</span>}
    </a>
  );
}

/** The wide-screen navigation: logo, Capture, the pages, feedback and who is signed in. */
function Sidebar({ current, onCapture, onFeedback }: { current: Route | null; onCapture: () => void; onFeedback: () => void }) {
  const names = usePlanner((s) => memberSummary([...s.users.values()].map((u) => u.display_name)));
  const me = usePlanner((s) => s.me);
  const newCaptures = useNewCaptures();
  const lock = useLock();
  return (
    <aside className="sidebar">
      <a className="brand" href="/" onClick={(e) => followLink(e, () => goTo("board"))}>
        <LogoMark size={32} />
        <span className="brand-text">
          <span className="brand-name">Shared Planner</span>
          <span className="brand-members">{names}</span>
        </span>
      </a>
      <button type="button" className="button button--primary sidebar-capture" aria-keyshortcuts="C" onClick={onCapture}>
        <MicIcon size={18} />
        <span>Capture</span>
        <kbd className="kbd" aria-hidden="true">
          C
        </kbd>
      </button>
      <nav className="sidebar-nav" aria-label="Main">
        {NAV_ORDER.map((route) => (
          <NavLink key={route} route={route} current={current} size={20} count={newCaptures} />
        ))}
      </nav>
      <button type="button" className="button button--quiet sidebar-feedback" onClick={onFeedback}>
        <FeedbackIcon size={18} />
        <span>Send feedback</span>
      </button>
      {lock.enabled && (
        <button type="button" className="button button--quiet sidebar-lock" onClick={lock.lockNow}>
          <LockIcon size={18} />
          <span>Lock</span>
        </button>
      )}
      <div className="sidebar-me">
        <Avatar user={me} size="md" className="me" title={`Signed in as ${me.display_name}`} />
        <span className="sidebar-me-name">{me.display_name}</span>
      </div>
    </aside>
  );
}

/** The phone's bottom bar: Board and List, the capture button, Inbox and Activity. */
function TabBar({ current, onCapture }: { current: Route | null; onCapture: () => void }) {
  const newCaptures = useNewCaptures();
  const link = (route: Route) => <NavLink key={route} route={route} current={current} size={22} count={newCaptures} />;
  return (
    <nav className="tab-bar" aria-label="Main">
      {TAB_ROUTES.slice(0, 2).map(link)}
      <span className="tab-capture-slot">
        <button type="button" className="tab-capture" aria-label="Capture" onClick={onCapture}>
          <PlusIcon size={26} />
        </button>
      </span>
      {TAB_ROUTES.slice(2).map(link)}
    </nav>
  );
}

/** The signed-in person's avatar in a phone's page header; it opens Projects, Settings and Feedback. */
function AvatarMenu({ current, onFeedback }: { current: Route | null; onFeedback: () => void }) {
  const me = usePlanner((s) => s.me);
  const lock = useLock();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onPointer = (e: PointerEvent) => {
      if (e.target instanceof Node && root.current?.contains(e.target) === false) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const moveFocus = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const at = items.findIndex((el) => el === document.activeElement);
    const targets: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 };
    const next = targets[e.key];
    if (next === undefined) return;
    e.preventDefault();
    items[(next + items.length) % items.length]?.focus();
  };

  const page = (route: Route, Icon: (p: { size?: number }) => JSX.Element) => {
    const { path, label } = entryOf(route);
    return (
      <a
        role="menuitem"
        href={path}
        className="menu-item"
        aria-current={current === route ? "page" : undefined}
        onClick={(e) =>
          followLink(e, () => {
            setOpen(false);
            goTo(route);
          })
        }
      >
        <Icon size={18} />
        <span>{label}</span>
      </a>
    );
  };

  return (
    <div className="avatar-menu" ref={root}>
      <button
        type="button"
        ref={trigger}
        className="me"
        title={`Signed in as ${me.display_name}`}
        aria-label={`Signed in as ${me.display_name}. Menu`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Avatar user={me} size="md" decorative />
      </button>
      {open && (
        <div className="menu" role="menu" aria-label="Account" ref={menu} onKeyDown={moveFocus}>
          {page("projects", ProjectsIcon)}
          {page("settings", SettingsIcon)}
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              setOpen(false);
              onFeedback();
            }}
          >
            <FeedbackIcon size={18} />
            <span>Feedback</span>
          </button>
          {lock.enabled && (
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={() => {
                setOpen(false);
                lock.lockNow();
              }}
            >
              <LockIcon size={18} />
              <span>Lock</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}