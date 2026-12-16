import type { AppDefinition } from "../kernel/apps";

const EGA_COLORS = [
  "#000000",
  "#000080",
  "#008000",
  "#008080",
  "#800000",
  "#800080",
  "#808000",
  "#c0c0c0",
  "#808080",
  "#0000ff",
  "#00ff00",
  "#00ffff",
  "#ff0000",
  "#ff00ff",
  "#ffff00",
  "#ffffff",
];

const CANVAS_WIDTH = 320;
const CANVAS_HEIGHT = 200;

/** Paint: 320×200 canvas with the 16-color EGA palette. */
export const paintApp: AppDefinition = {
  id: "paint",
  title: "Paint",
  icon: "🎨",
  defaultSize: { w: 560, h: 400 },
  minSize: { w: 380, h: 300 },
  resizable: true,
  singleton: true,
  create() {
    const root = document.createElement("div");
    root.className = "app-root app-paint";

    const toolbar = document.createElement("div");
    toolbar.className = "paint-toolbar";

    const label = document.createElement("span");
    label.className = "paint-label";
    label.textContent = "Colors:";

    const palette = document.createElement("div");
    palette.className = "paint-palette";

    const clearButton = document.createElement("button");
    clearButton.type = "button";
    clearButton.className = "app-button paint-clear";
    clearButton.textContent = "Clear";

    toolbar.append(label, palette, clearButton);

    const canvasWrap = document.createElement("div");
    canvasWrap.className = "paint-canvas-wrap";

    const canvas = document.createElement("canvas");
    canvas.className = "paint-canvas";
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "Paint canvas");
    canvasWrap.append(canvas);

    root.append(toolbar, canvasWrap);

    let currentColor = "#000000";
    let drawing = false;
    let lastX = 0;
    let lastY = 0;
    let cachedContext: CanvasRenderingContext2D | null | undefined;

    const getContext = (): CanvasRenderingContext2D | null => {
      if (cachedContext !== undefined) {
        return cachedContext;
      }
      try {
        cachedContext = canvas.getContext("2d");
      } catch {
        cachedContext = null;
      }
      if (cachedContext) {
        cachedContext.imageSmoothingEnabled = false;
      }
      return cachedContext;
    };

    const plot = (
      context: CanvasRenderingContext2D,
      x: number,
      y: number,
    ): void => {
      if (x < 0 || y < 0 || x >= CANVAS_WIDTH || y >= CANVAS_HEIGHT) {
        return;
      }
      context.fillStyle = currentColor;
      context.fillRect(x, y, 1, 1);
    };

    const drawLine = (
      context: CanvasRenderingContext2D,
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
    ): void => {
      let x = Math.floor(fromX);
      let y = Math.floor(fromY);
      const endX = Math.floor(toX);
      const endY = Math.floor(toY);
      const dx = Math.abs(endX - x);
      const dy = Math.abs(endY - y);
      const stepX = x < endX ? 1 : -1;
      const stepY = y < endY ? 1 : -1;
      let error = dx - dy;

      while (true) {
        plot(context, x, y);
        if (x === endX && y === endY) {
          break;
        }
        const twiceError = 2 * error;
        if (twiceError > -dy) {
          error -= dy;
          x += stepX;
        }
        if (twiceError < dx) {
          error += dx;
          y += stepY;
        }
      }
    };

    const pointerPoint = (
      event: PointerEvent,
    ): { x: number; y: number } => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? CANVAS_WIDTH / rect.width : 1;
      const scaleY = rect.height > 0 ? CANVAS_HEIGHT / rect.height : 1;
      return {
        x: (event.clientX - rect.left) * scaleX,
        y: (event.clientY - rect.top) * scaleY,
      };
    };

    canvas.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) {
        return;
      }
      const context = getContext();
      if (!context) {
        return;
      }
      event.preventDefault();
      const point = pointerPoint(event);
      drawing = true;
      lastX = point.x;
      lastY = point.y;
      plot(context, Math.floor(point.x), Math.floor(point.y));
      if (typeof canvas.setPointerCapture === "function") {
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          // Pointer capture is an optional browser optimisation.
        }
      }
    });

    canvas.addEventListener("pointermove", (event) => {
      if (!drawing) {
        return;
      }
      const context = getContext();
      if (!context) {
        return;
      }
      const point = pointerPoint(event);
      drawLine(context, lastX, lastY, point.x, point.y);
      lastX = point.x;
      lastY = point.y;
    });

    const stopDrawing = (): void => {
      drawing = false;
    };
    canvas.addEventListener("pointerup", stopDrawing);
    canvas.addEventListener("pointercancel", stopDrawing);
    canvas.addEventListener("pointerleave", stopDrawing);

    for (const color of EGA_COLORS) {
      const swatch = document.createElement("button");
      swatch.type = "button";
      swatch.className = "paint-swatch";
      swatch.dataset["color"] = color;
      swatch.style.backgroundColor = color;
      swatch.title = color;
      swatch.setAttribute("aria-label", `Color ${color}`);
      swatch.classList.toggle("paint-swatch-active", color === currentColor);
      swatch.addEventListener("click", () => {
        currentColor = color;
        for (const button of palette.querySelectorAll<HTMLButtonElement>(
          ".paint-swatch",
        )) {
          button.classList.toggle(
            "paint-swatch-active",
            button.dataset["color"] === currentColor,
          );
        }
      });
      palette.append(swatch);
    }

    clearButton.addEventListener("click", () => {
      const context = getContext();
      if (!context) {
        return;
      }
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    });

    return { root };
  },
};
