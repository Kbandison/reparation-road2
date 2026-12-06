'use client';

import { useRef, useState, type PointerEvent } from 'react';

export interface CornerPosition {
  /** Distance from the viewport's right and bottom edges, in px. */
  right: number;
  bottom: number;
}

/** Movement under this many px is a click, not a drag. */
const DRAG_THRESHOLD = 6;
const EDGE_MARGIN = 8;

/**
 * Lets a fixed element be dragged around the screen by mouse, touch or pen,
 * while a plain click still clicks. The position is measured from the right
 * and bottom edges so it holds its corner when the window is resized.
 *
 * @param position where it rests now
 * @param size the element's width and height, to keep it on screen
 * @param onDrop called once with the new resting place when a drag ends
 */
export function useDragPosition(position: CornerPosition, size: number, onDrop: (next: CornerPosition) => void) {
  const [live, setLive] = useState<CornerPosition | null>(null);
  const start = useRef<{ x: number; y: number; from: CornerPosition; moved: boolean } | null>(null);
  // The click that follows a drag's pointerup isn't a click on the element.
  const justDragged = useRef(false);

  const clamp = (p: CornerPosition): CornerPosition => ({
    right: Math.min(Math.max(p.right, EDGE_MARGIN), window.innerWidth - size - EDGE_MARGIN),
    bottom: Math.min(Math.max(p.bottom, EDGE_MARGIN), window.innerHeight - size - EDGE_MARGIN),
  });

  const handlers = {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (e.button !== 0) return;
      start.current = { x: e.clientX, y: e.clientY, from: position, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const s = start.current;
      if (!s) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      if (!s.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      s.moved = true;
      setLive(clamp({ right: s.from.right - dx, bottom: s.from.bottom - dy }));
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const s = start.current;
      start.current = null;
      if (!s?.moved) return;
      justDragged.current = true;
      onDrop(clamp({ right: s.from.right - (e.clientX - s.x), bottom: s.from.bottom - (e.clientY - s.y) }));
      setLive(null);
    },
    onPointerCancel() {
      start.current = null;
      setLive(null);
    },
  };

  /** True once for the click that ends a drag; the caller ignores that click. */
  const consumeDragClick = () => {
    const was = justDragged.current;
    justDragged.current = false;
    return was;
  };

  return { position: live ?? position, dragging: live !== null, handlers, consumeDragClick };
}
