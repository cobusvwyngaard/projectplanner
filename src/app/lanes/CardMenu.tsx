// The ⋯ menu of a lane card: a real menu (arrow keys, Home and End, Escape,
// focus back to the button). It opens next to the button on a wide screen and
// as a bottom sheet on a phone, and it is drawn outside the lane so the lane's
// scrolling never clips it.

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MoreIcon } from "../components/icons";
import { useIsPhone } from "../hooks";

export interface MenuAction {
  id: string;
  label: string;
  icon: ReactNode;
  run: () => void;
}

/** Room the menu needs below the button on a wide screen: eight items and its padding. */
const MENU_ROOM = 8 * 44 + 14;
const GAP = 4;

export function CardMenu({ title, actions }: { title: string; actions: readonly MenuAction[] }) {
  const phone = useIsPhone();
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const open = place !== null;

  const close = (refocus: boolean) => {
    setPlace(null);
    if (refocus) trigger.current?.focus();
  };

  const toggle = () => {
    if (open) return close(true);
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const right = Math.max(8, window.innerWidth - rect.right);
    setPlace(
      window.innerHeight - rect.bottom >= MENU_ROOM
        ? { top: rect.bottom + GAP, right }
        : { bottom: window.innerHeight - rect.top + GAP, right },
    );
  };

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    const onPointer = (e: PointerEvent) => {
      if (!(e.target instanceof Node)) return;
      if (!menu.current?.contains(e.target) && !trigger.current?.contains(e.target)) setPlace(null);
    };
    // On a wide screen the menu is placed beside the button, so scrolling the lane that holds the button closes it.
    const onScroll = (e: Event) => {
      if (e.target instanceof Element && e.target.contains(trigger.current)) setPlace(null);
    };
    const onResize = () => setPlace(null);
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return close(true);
    }
    if (e.key === "Tab") {
      e.preventDefault();
      return close(true);
    }
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const at = items.findIndex((el) => el === document.activeElement);
    const targets: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 };
    const next = targets[e.key];
    if (next === undefined) return;
    e.preventDefault();
    items[(next + items.length) % items.length]?.focus();
  };

  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="icon-button lane-card-menu"
        aria-label={`Actions for “${title}”`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={toggle}
      >
        <MoreIcon size={20} />
      </button>
      {open &&
        createPortal(
          <>
            {phone && <div className="lane-menu-backdrop" aria-hidden="true" />}
            <div
              id={menuId}
              ref={menu}
              className="menu lane-menu"
              role="menu"
              aria-label={`Actions for “${title}”`}
              style={phone ? undefined : { ...place, position: "fixed" }}
              onKeyDown={onKeyDown}
            >
              {actions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => {
                    close(true);
                    action.run();
                  }}
                >
                  {action.icon}
                  <span>{action.label}</span>
                </button>
              ))}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
