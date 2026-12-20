import type { AppDefinition } from "../kernel/apps";
import { formatVfsError } from "../shell/format";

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
const DEFAULT_PNG_PATH = "C:\\DESKWEB\\DOCS\\PAINT.PNG";
const PNG_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/=\s]+$/;
const PNG_EXTENSION = /\.png$/i;

function filePathFromArgs(args: unknown): string | null {
  if (typeof args === "string") {
    return args;
  }
  if (Array.isArray(args)) {
    const first = (args as unknown[]).find(
      (value): value is string => typeof value === "string",
    );
    return first ?? null;
  }
  if (typeof args === "object" && args !== null) {
    const path = (args as { path?: unknown }).path;
    return typeof path === "string" ? path : null;
  }
  return null;
}

function isPngDataUrl(value: string): boolean {
  return PNG_DATA_URL.test(value.trim());
}

function withPngExtension(path: string): string {
  return PNG_EXTENSION.test(path) ? path : `${path}.PNG`;
}

function fileNameFromPath(path: string): string {
  const name = path.split("\\").pop() ?? "";
  return name.length > 0 ? name : "PAINT.PNG";
}

/** Paint: 320×200 canvas with the 16-color EGA palette and PNG VFS support. */
export const paintApp: AppDefinition = {
  id: "paint",
  title: "Paint",
  icon: "🎨",
  defaultSize: { w: 560, h: 400 },
  minSize: { w: 380, h: 300 },
  resizable: true,
  singleton: true,
  create(ctx) {
    const root = document.createElement("div");
    root.className = "app-root app-paint";

    const toolbar = document.createElement("div");
    toolbar.className = "paint-toolbar";

    const actions = document.createElement("div");
    actions.className = "paint-actions";

    const pathLabel = document.createElement("span");
    pathLabel.className = "paint-label";
    pathLabel.textContent = "File:";

    const pathInput = document.createElement("input");
    pathInput.className = "paint-path";
    pathInput.type = "text";
    pathInput.value = DEFAULT_PNG_PATH;
    pathInput.spellcheck = false;
    pathInput.setAttribute("aria-label", "Image path");

    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.className = "app-button paint-save";
    saveButton.textContent = "Save";

    const openButton = document.createElement("button");
    openButton.type = "button";
    openButton.className = "app-button paint-open";
    openButton.textContent = "Open";

    const downloadButton = document.createElement("button");
    downloadButton.type = "button";
    downloadButton.className = "app-button paint-download";
    downloadButton.textContent = "Download";

    const clearButton = document.createElement("button");
    clearButton.type = "button";
    clearButton.className = "app-button paint-clear";
    clearButton.textContent = "Clear";

    actions.append(
      pathLabel,
      pathInput,
      saveButton,
      openButton,
      downloadButton,
      clearButton,
    );

    const colors = document.createElement("div");
    colors.className = "paint-colors";

    const label = document.createElement("span");
    label.className = "paint-label";
    label.textContent = "Colors:";

    const palette = document.createElement("div");
    palette.className = "paint-palette";

    colors.append(label, palette);
    toolbar.append(actions, colors);

    const canvasWrap = document.createElement("div");
    canvasWrap.className = "paint-canvas-wrap";

    const canvas = document.createElement("canvas");
    canvas.className = "paint-canvas";
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "Paint canvas");
    canvasWrap.append(canvas);

    const status = document.createElement("div");
    status.className = "paint-status";
    status.textContent = "Ready";

    root.append(toolbar, canvasWrap, status);

    let currentColor = "#000000";
    let drawing = false;
    let lastX = 0;
    let lastY = 0;
    let cachedContext: CanvasRenderingContext2D | null | undefined;

    const setStatus = (message: string): void => {
      status.textContent = message;
    };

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

    const encodePng = (): string | null => {
      try {
        const dataUrl = canvas.toDataURL("image/png");
        return isPngDataUrl(dataUrl) ? dataUrl : null;
      } catch {
        return null;
      }
    };

    const saveFile = async (): Promise<void> => {
      const pathResult = ctx.vfs.normalize(pathInput.value, "c:\\");
      if (!pathResult.ok) {
        setStatus(formatVfsError(pathResult.error));
        return;
      }
      const target = withPngExtension(pathResult.value);
      const writePath = target.toUpperCase();
      if (target !== pathResult.value) {
        pathInput.value = writePath;
      }
      const dataUrl = encodePng();
      if (!dataUrl) {
        setStatus("Could not encode the canvas as PNG");
        return;
      }
      const writeResult = await ctx.vfs.writeFile(writePath, dataUrl);
      if (!writeResult.ok) {
        setStatus(formatVfsError(writeResult.error));
        return;
      }
      setStatus(`Saved ${writePath}`);
    };

    const loadPng = (dataUrl: string): Promise<void> =>
      new Promise((resolve, reject) => {
        const context = getContext();
        if (!context) {
          reject(new Error("Canvas is not available"));
          return;
        }
        const image = new Image();
        image.onload = () => {
          try {
            context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
            context.drawImage(image, 0, 0);
            resolve();
          } catch (error) {
            reject(
              error instanceof Error
                ? error
                : new Error("Could not draw the PNG image"),
            );
          }
        };
        image.onerror = () => {
          reject(new Error("Could not decode the PNG image"));
        };
        image.src = dataUrl;
      });

    const openPath = async (rawPath?: string): Promise<void> => {
      if (typeof rawPath === "string") {
        pathInput.value = rawPath;
      }
      const pathResult = ctx.vfs.normalize(pathInput.value, "c:\\");
      if (!pathResult.ok) {
        setStatus(formatVfsError(pathResult.error));
        return;
      }
      const contentResult = await ctx.vfs.readFile(pathResult.value);
      if (!contentResult.ok) {
        setStatus(formatVfsError(contentResult.error));
        return;
      }
      if (!isPngDataUrl(contentResult.value)) {
        setStatus(
          `Invalid image: ${pathResult.value.toUpperCase()} is not a PNG data URL`,
        );
        return;
      }
      try {
        await loadPng(contentResult.value);
        setStatus(`Opened ${pathResult.value.toUpperCase()}`);
      } catch (error) {
        setStatus(
          error instanceof Error ? error.message : "Could not open the image",
        );
      }
    };

    const downloadFile = (): void => {
      const dataUrl = encodePng();
      if (!dataUrl) {
        setStatus("Could not encode the canvas as PNG");
        return;
      }
      const pathResult = ctx.vfs.normalize(pathInput.value, "c:\\");
      const fileName = fileNameFromPath(
        pathResult.ok ? pathResult.value : DEFAULT_PNG_PATH,
      );
      const anchor = document.createElement("a");
      anchor.href = dataUrl;
      anchor.download = fileName;
      anchor.style.display = "none";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setStatus(`Downloaded ${fileName}`);
    };

    clearButton.addEventListener("click", () => {
      const context = getContext();
      if (!context) {
        return;
      }
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      setStatus("Cleared");
    });
    saveButton.addEventListener("click", () => {
      void saveFile();
    });
    openButton.addEventListener("click", () => {
      void openPath();
    });
    downloadButton.addEventListener("click", downloadFile);
    pathInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void openPath();
      }
    });

    return {
      root,
      onArgs: (args) => {
        const path = filePathFromArgs(args);
        if (path) {
          void openPath(path);
        }
      },
    };
  },
};
