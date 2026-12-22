/**
 * Pointer drag helper shared by window move and resize interactions.
 */

export function beginPointerDrag(
  event: PointerEvent,
  onMove: (dx: number, dy: number, moveEvent: PointerEvent) => void,
  onEnd: (endEvent: PointerEvent) => void,
): () => void {
  const startX = event.clientX;
  const startY = event.clientY;
  const target = event.target;
  const doc =
    target instanceof Node && target.ownerDocument
      ? target.ownerDocument
      : document;

  let active = true;

  const move = (moveEvent: PointerEvent): void => {
    if (!active) {
      return;
    }
    onMove(
      moveEvent.clientX - startX,
      moveEvent.clientY - startY,
      moveEvent,
    );
  };

  const finish = (endEvent: PointerEvent): void => {
    if (!active) {
      return;
    }
    active = false;
    doc.removeEventListener("pointermove", move);
    doc.removeEventListener("pointerup", finish);
    doc.removeEventListener("pointercancel", finish);
    onEnd(endEvent);
  };

  doc.addEventListener("pointermove", move);
  doc.addEventListener("pointerup", finish);
  doc.addEventListener("pointercancel", finish);

  return () => {
    if (!active) {
      return;
    }
    active = false;
    doc.removeEventListener("pointermove", move);
    doc.removeEventListener("pointerup", finish);
    doc.removeEventListener("pointercancel", finish);
  };
}
