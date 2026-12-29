/**
 * Pointer drag helper shared by window move and resize interactions.
 *
 * Works with mouse, touch and pen. The pointer is captured on the titlebar or
 * resize handle so a drag keeps following the finger/pointer even when it
 * leaves the element. Events from any other active pointer are ignored, which
 * keeps a second finger from hijacking an in-progress drag.
 */

type PointerCaptureTarget = Element & {
  setPointerCapture?(pointerId: number): void;
  releasePointerCapture?(pointerId: number): void;
  hasPointerCapture?(pointerId: number): boolean;
};

export function beginPointerDrag(
  event: PointerEvent,
  onMove: (dx: number, dy: number, moveEvent: PointerEvent) => void,
  onEnd: (endEvent: PointerEvent) => void,
): () => void {
  const startX = event.clientX;
  const startY = event.clientY;
  const pointerId = event.pointerId;
  const hasPointerId = typeof pointerId === "number";
  const target = event.target;
  const doc =
    target instanceof Node && target.ownerDocument
      ? target.ownerDocument
      : document;
  const captureTarget: PointerCaptureTarget | null =
    event.currentTarget instanceof Element
      ? (event.currentTarget as PointerCaptureTarget)
      : target instanceof Element
        ? (target as PointerCaptureTarget)
        : null;

  const samePointer = (pointerEvent: PointerEvent): boolean =>
    !hasPointerId ||
    typeof pointerEvent.pointerId !== "number" ||
    pointerEvent.pointerId === pointerId;

  if (
    captureTarget &&
    hasPointerId &&
    typeof captureTarget.setPointerCapture === "function"
  ) {
    try {
      captureTarget.setPointerCapture(pointerId);
    } catch {
      // Pointer capture is an enhancement; document listeners still work.
    }
  }

  let active = true;

  const releaseCapture = (): void => {
    if (!captureTarget || !hasPointerId) {
      return;
    }
    try {
      if (
        typeof captureTarget.hasPointerCapture !== "function" ||
        captureTarget.hasPointerCapture(pointerId)
      ) {
        captureTarget.releasePointerCapture?.(pointerId);
      }
    } catch {
      // The element may already be detached; nothing else to release.
    }
  };

  const removeListeners = (): void => {
    doc.removeEventListener("pointermove", move);
    doc.removeEventListener("pointerup", finish);
    doc.removeEventListener("pointercancel", finish);
    captureTarget?.removeEventListener("lostpointercapture", handleLostCapture);
  };

  const finish = (endEvent: PointerEvent): void => {
    if (!active || !samePointer(endEvent)) {
      return;
    }
    active = false;
    removeListeners();
    releaseCapture();
    onEnd(endEvent);
  };

  const move = (moveEvent: PointerEvent): void => {
    if (!active || !samePointer(moveEvent)) {
      return;
    }
    onMove(moveEvent.clientX - startX, moveEvent.clientY - startY, moveEvent);
  };

  const handleLostCapture = (lostEvent: Event): void => {
    if (!active) {
      return;
    }
    // A stolen/lost capture behaves like a cancel: never leave a stuck drag.
    finish(lostEvent as PointerEvent);
  };

  doc.addEventListener("pointermove", move);
  doc.addEventListener("pointerup", finish);
  doc.addEventListener("pointercancel", finish);
  captureTarget?.addEventListener("lostpointercapture", handleLostCapture);

  return () => {
    if (!active) {
      return;
    }
    active = false;
    removeListeners();
    releaseCapture();
  };
}
