import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

export type OverflowMenuItem = {
  label: string;
  onSelect: () => void;
  tone?: 'default' | 'danger';
  disabled?: boolean;
  /** Draws a separator above this item. */
  separated?: boolean;
};

const VIEWPORT_MARGIN = 8;
const MENU_GAP = 6;

/**
 * Places a fixed-position menu next to its trigger, kept inside the viewport: right-aligned to
 * the trigger when there is room, otherwise shifted; opens upwards when there is no room below.
 */
export const computeFloatingMenuPosition = (trigger: DOMRect, menuWidth: number, menuHeight: number): CSSProperties => {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const maxLeft = Math.max(VIEWPORT_MARGIN, viewportWidth - menuWidth - VIEWPORT_MARGIN);
  const left = Math.min(Math.max(trigger.right - menuWidth, VIEWPORT_MARGIN), maxLeft);
  const spaceBelow = viewportHeight - trigger.bottom - MENU_GAP - VIEWPORT_MARGIN;
  const spaceAbove = trigger.top - MENU_GAP - VIEWPORT_MARGIN;
  const openUp = menuHeight > spaceBelow && spaceAbove > spaceBelow;
  const top = openUp
    ? Math.max(VIEWPORT_MARGIN, trigger.top - MENU_GAP - menuHeight)
    : Math.min(trigger.bottom + MENU_GAP, Math.max(VIEWPORT_MARGIN, viewportHeight - menuHeight - VIEWPORT_MARGIN));
  return { position: 'fixed', top, left, maxHeight: viewportHeight - VIEWPORT_MARGIN * 2 };
};

/**
 * "⋯" button with a small popover menu. The menu is rendered in a portal with fixed positioning
 * so card/grid/content containers (overflow hidden, paint containment) can never clip it.
 * Escape / outside click / scroll / resize close it; arrow keys move focus.
 */
export function OverflowMenu({ items, label, className }: { items: OverflowMenuItem[]; label: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({ position: 'fixed', top: -9999, left: -9999, visibility: 'hidden' });
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();

  useLayoutEffect(() => {
    if (!open) return;
    const button = buttonRef.current;
    const menu = menuRef.current;
    if (!button || !menu) return;
    setMenuStyle(computeFloatingMenuPosition(button.getBoundingClientRect(), menu.offsetWidth, menu.offsetHeight));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const isInside = (target: EventTarget | null) =>
      Boolean(target instanceof Node && (wrapRef.current?.contains(target) || menuRef.current?.contains(target)));
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (!isInside(event.target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    // A fixed menu would drift away from its trigger on scroll; close it instead.
    const onScrollOrResize = (event: Event) => {
      if (event.type === 'scroll' && isInside(event.target)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    const first = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])');
    first?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  useEffect(() => {
    if (!open) setMenuStyle({ position: 'fixed', top: -9999, left: -9999, visibility: 'hidden' });
  }, [open]);

  const moveFocus = (direction: 1 | -1) => {
    const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') || []);
    if (!buttons.length) return;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(index + direction + buttons.length) % buttons.length]?.focus();
  };

  return (
    <div className={`sn-menu-wrap ${className || ''}`.trim()} ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className="sn-icon-btn"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((current) => !current);
        }}
      >
        <span aria-hidden="true">⋯</span>
      </button>
      {open
        ? createPortal(
          <div
            ref={menuRef}
            id={menuId}
            className="sn-menu sn-menu-floating"
            role="menu"
            style={menuStyle}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                moveFocus(1);
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                moveFocus(-1);
              } else if (event.key === 'Tab') {
                setOpen(false);
              }
            }}
          >
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={`sn-menu-item${item.tone === 'danger' ? ' danger' : ''}${item.separated ? ' separated' : ''}`}
                disabled={item.disabled}
                onClick={(event) => {
                  event.stopPropagation();
                  setOpen(false);
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>,
          document.body
        )
        : null}
    </div>
  );
}
