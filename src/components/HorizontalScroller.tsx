import { useEffect, useRef, useState, type ReactNode } from 'react';

type HorizontalScrollerProps = {
  className?: string;
  children: ReactNode;
  role?: string;
  'aria-label'?: string;
};

/** Pointer travel (px) after which a press counts as a drag, not a click. */
const DRAG_THRESHOLD = 5;

/**
 * A single-row strip (e.g. filter chips) that scrolls sideways without a visible scrollbar:
 * grab and drag it with the mouse, swipe on touch, or use the mouse wheel. Soft edge fades show
 * that more items are hidden on that side. A drag never triggers the chip under the pointer.
 */
export function HorizontalScroller({ className, children, role, 'aria-label': ariaLabel }: HorizontalScrollerProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState({ start: false, end: false });
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const max = element.scrollWidth - element.clientWidth;
      const start = element.scrollLeft > 2;
      const end = element.scrollLeft < max - 2;
      setEdges((current) => (current.start === start && current.end === end ? current : { start, end }));
    };

    // Vertical wheel → horizontal scroll, only while the strip can still move that way
    // (so the page keeps scrolling once the strip reaches its end).
    const handleWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      const max = element.scrollWidth - element.clientWidth;
      if (max <= 0) return;
      if ((event.deltaY < 0 && element.scrollLeft <= 0) || (event.deltaY > 0 && element.scrollLeft >= max)) return;
      event.preventDefault();
      element.scrollLeft = Math.max(0, Math.min(max, element.scrollLeft + event.deltaY));
    };

    // Mouse drag-to-scroll (touch already scrolls natively).
    let pressX = 0;
    let pressScroll = 0;
    let pressed = false;
    let moved = false;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      if (element.scrollWidth <= element.clientWidth) return;
      pressed = true;
      moved = false;
      pressX = event.clientX;
      pressScroll = element.scrollLeft;
    };
    const handlePointerMove = (event: PointerEvent) => {
      if (!pressed) return;
      const delta = event.clientX - pressX;
      if (!moved && Math.abs(delta) < DRAG_THRESHOLD) return;
      if (!moved) {
        moved = true;
        setDragging(true);
        element.setPointerCapture?.(event.pointerId);
      }
      element.scrollLeft = pressScroll - delta;
    };
    const endPress = (event: PointerEvent) => {
      if (!pressed) return;
      pressed = false;
      if (moved) {
        setDragging(false);
        if (element.hasPointerCapture?.(event.pointerId)) element.releasePointerCapture(event.pointerId);
      }
    };
    // After a real drag, swallow the click that follows so the chip under the pointer is not toggled.
    const handleClickCapture = (event: MouseEvent) => {
      if (!moved) return;
      moved = false;
      event.preventDefault();
      event.stopPropagation();
    };

    update();
    element.addEventListener('scroll', update, { passive: true });
    element.addEventListener('wheel', handleWheel, { passive: false });
    element.addEventListener('pointerdown', handlePointerDown);
    element.addEventListener('pointermove', handlePointerMove);
    element.addEventListener('pointerup', endPress);
    element.addEventListener('pointercancel', endPress);
    element.addEventListener('click', handleClickCapture, true);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(element);
    return () => {
      element.removeEventListener('scroll', update);
      element.removeEventListener('wheel', handleWheel);
      element.removeEventListener('pointerdown', handlePointerDown);
      element.removeEventListener('pointermove', handlePointerMove);
      element.removeEventListener('pointerup', endPress);
      element.removeEventListener('pointercancel', endPress);
      element.removeEventListener('click', handleClickCapture, true);
      observer?.disconnect();
    };
  }, []);

  const classes = [
    'h-scroller',
    className,
    edges.start ? 'fade-start' : '',
    edges.end ? 'fade-end' : '',
    edges.start || edges.end ? 'can-drag' : '',
    dragging ? 'dragging' : '',
  ].filter(Boolean).join(' ');
  return (
    <div ref={ref} className={classes} role={role} aria-label={ariaLabel}>
      {children}
    </div>
  );
}
