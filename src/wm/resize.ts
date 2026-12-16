import { beginPointerDrag } from "./drag";

/** Pointer resize helper; the caller enforces min/max dimensions. */
export function beginResize(
  event: PointerEvent,
  onMove: (dx: number, dy: number) => void,
  onEnd: () => void,
): () => void {
  return beginPointerDrag(event, onMove, onEnd);
}
