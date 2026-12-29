import { afterEach, describe, expect, it, vi } from "vitest";
import { beginPointerDrag } from "../src/wm/drag";

function pointerEvent(
  type: string,
  clientX: number,
  clientY: number,
  pointerId: number,
): PointerEvent {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX,
    clientY,
  });
  Object.defineProperty(event, "pointerId", {
    configurable: true,
    value: pointerId,
  });
  return event as PointerEvent;
}

describe("pointer drag helper", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("captures its own pointer, ignores other pointers and releases on end", () => {
    const target = document.createElement("div");
    document.body.append(target);
    const setPointerCapture = vi.fn();
    const releasePointerCapture = vi.fn();
    const hasPointerCapture = vi.fn(() => true);
    Object.assign(target, {
      setPointerCapture,
      releasePointerCapture,
      hasPointerCapture,
    });

    const moves: Array<[number, number]> = [];
    const onEnd = vi.fn();
    let cleanup = (): void => undefined;
    const onDown = (event: Event): void => {
      cleanup = beginPointerDrag(
        event as PointerEvent,
        (dx, dy) => {
          moves.push([dx, dy]);
        },
        onEnd,
      );
    };
    target.addEventListener("pointerdown", onDown);
    target.dispatchEvent(pointerEvent("pointerdown", 10, 20, 7));
    target.removeEventListener("pointerdown", onDown);

    expect(setPointerCapture).toHaveBeenCalledWith(7);

    // A second finger/pointer must not move or end the captured drag.
    document.dispatchEvent(pointerEvent("pointermove", 50, 60, 8));
    document.dispatchEvent(pointerEvent("pointerup", 50, 60, 8));
    expect(moves).toEqual([]);
    expect(onEnd).not.toHaveBeenCalled();

    document.dispatchEvent(pointerEvent("pointermove", 25, 35, 7));
    expect(moves).toEqual([[15, 15]]);
    document.dispatchEvent(pointerEvent("pointerup", 30, 30, 7));
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(releasePointerCapture).toHaveBeenCalledWith(7);

    // The returned cleanup is idempotent after the drag finished.
    cleanup();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});
