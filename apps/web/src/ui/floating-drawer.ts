import { useRef, useSyncExternalStore, type MouseEvent, type PointerEvent } from "react";

/**
 * Phone "drawer" for the floating round buttons: both live on the right edge and, tucked, show only a sliver.
 * Drag toward the centre (or tap the sliver) to reveal them; drag back to the edge to tuck them away.
 * One shared state, so the buttons always move together. Wider screens ignore it (CSS and clicks).
 */
const storageKey = "devotio.floating-tucked";
const phoneQuery = "(max-width: 640px)";
const dragThreshold = 20;
const listeners = new Set<() => void>();
let memory: boolean | null = null;

function isTucked() {
  if (memory === null) {
    try { memory = localStorage.getItem(storageKey) !== "0"; } catch { memory = true; }
  }
  return memory;
}

export function setFloatingTucked(value: boolean) {
  memory = value;
  try { localStorage.setItem(storageKey, value ? "1" : "0"); } catch { /* private mode: keeps it for this visit */ }
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useFloatingDrawer() {
  const tucked = useSyncExternalStore(subscribe, isTucked, () => true);
  const start = useRef<number | null>(null);
  const dragged = useRef(false);
  const phone = () => window.matchMedia?.(phoneQuery).matches ?? false;

  return {
    "data-floating": tucked ? "tucked" : "open",
    onPointerDown(event: PointerEvent<HTMLElement>) {
      dragged.current = false;
      if (!phone()) return;
      start.current = event.clientX;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      if (start.current === null) return;
      const moved = event.clientX - start.current;
      start.current = null;
      if (Math.abs(moved) < dragThreshold) return;
      dragged.current = true;
      setFloatingTucked(moved > 0);
    },
    onPointerCancel() { start.current = null; },
    onClickCapture(event: MouseEvent<HTMLElement>) {
      // A drag only moves the drawer; the first tap on a sliver only reveals. Keyboard clicks (detail 0) act at once,
      // because focus already shows the whole button.
      const reveal = phone() && isTucked() && event.detail !== 0;
      if (!dragged.current && !reveal) return;
      event.preventDefault();
      event.stopPropagation();
      if (!dragged.current) setFloatingTucked(false);
      dragged.current = false;
    },
  };
}
