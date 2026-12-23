import type { AppDefinition } from "../kernel/apps";
import { formatVfsError } from "../shell/format";
import { t } from "../i18n";
import { hasFileDrag, readFileDragPath } from "../kernel/file-drag";
import {
  bytesToBlob,
  decodeDataUrl,
  encodeDataUrl,
  hasPngSignature,
} from "../vfs/binary";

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
const PNG_EXTENSION = /\.png$/i;
const HISTORY_LIMIT = 40;
const ZOOM_LEVELS = [100, 200, 400] as const;

type PaintTool =
  "pencil" | "line" | "rectangle" | "ellipse" | "fill" | "eraser";

const PAINT_TOOLS: Array<{ id: PaintTool; labelKey: string }> = [
  { id: "pencil", labelKey: "paint.tool.pencil" },
  { id: "line", labelKey: "paint.tool.line" },
  { id: "rectangle", labelKey: "paint.tool.rectangle" },
  { id: "ellipse", labelKey: "paint.tool.ellipse" },
  { id: "fill", labelKey: "paint.tool.fill" },
  { id: "eraser", labelKey: "paint.tool.eraser" },
];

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

function withPngExtension(path: string): string {
  return PNG_EXTENSION.test(path) ? path : `${path}.PNG`;
}

function fileNameFromPath(path: string): string {
  const name = path.split("\\").pop() ?? "";
  return name.length > 0 ? name : "PAINT.PNG";
}

function parseHexRgba(value: string): [number, number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(value.trim());
  if (!match) {
    return [0, 0, 0, 255];
  }
  const hex = match[1] ?? "000000";
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
    255,
  ];
}

/** Paint: 320×200 canvas with the 16-color EGA palette and PNG VFS support. */
export const paintApp: AppDefinition = {
  id: "paint",
  get title() {
    return t("app.paint.title");
  },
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
    actions.className = "paint-actions paint-row";

    const pathLabel = document.createElement("span");
    pathLabel.className = "paint-label";
    pathLabel.textContent = t("paint.fileLabel");

    const pathInput = document.createElement("input");
    pathInput.className = "paint-path";
    pathInput.type = "text";
    pathInput.value = DEFAULT_PNG_PATH;
    pathInput.spellcheck = false;
    pathInput.setAttribute("aria-label", t("paint.imagePathAria"));

    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.className = "app-button paint-save";
    saveButton.textContent = t("paint.save");

    const saveAsButton = document.createElement("button");
    saveAsButton.type = "button";
    saveAsButton.className = "app-button paint-save-as";
    saveAsButton.textContent = t("paint.saveAs");

    const openButton = document.createElement("button");
    openButton.type = "button";
    openButton.className = "app-button paint-open";
    openButton.textContent = t("paint.open");

    const downloadButton = document.createElement("button");
    downloadButton.type = "button";
    downloadButton.className = "app-button paint-download";
    downloadButton.textContent = t("paint.download");

    const clearButton = document.createElement("button");
    clearButton.type = "button";
    clearButton.className = "app-button paint-clear";
    clearButton.textContent = t("paint.clear");

    actions.append(
      pathLabel,
      pathInput,
      saveButton,
      saveAsButton,
      openButton,
      downloadButton,
      clearButton,
    );

    const historyRow = document.createElement("div");
    historyRow.className = "paint-row";

    const historyLabel = document.createElement("span");
    historyLabel.className = "paint-label";
    historyLabel.textContent = t("paint.history");

    const undoButton = document.createElement("button");
    undoButton.type = "button";
    undoButton.className = "app-button paint-undo";
    undoButton.textContent = t("paint.undo");
    undoButton.title = t("paint.undoTitle");
    undoButton.disabled = true;

    const redoButton = document.createElement("button");
    redoButton.type = "button";
    redoButton.className = "app-button paint-redo";
    redoButton.textContent = t("paint.redo");
    redoButton.title = t("paint.redoTitle");
    redoButton.disabled = true;

    historyRow.append(historyLabel, undoButton, redoButton);

    const toolsRow = document.createElement("div");
    toolsRow.className = "paint-row";

    const toolsLabel = document.createElement("span");
    toolsLabel.className = "paint-label";
    toolsLabel.textContent = t("paint.tools");
    toolsRow.append(toolsLabel);

    const toolButtons = new Map<PaintTool, HTMLButtonElement>();
    for (const tool of PAINT_TOOLS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "app-button paint-tool";
      button.dataset["tool"] = tool.id;
      const toolLabel = t(tool.labelKey);
      button.textContent = toolLabel;
      button.setAttribute(
        "aria-pressed",
        tool.id === "pencil" ? "true" : "false",
      );
      button.title = toolLabel;
      toolsRow.append(button);
      toolButtons.set(tool.id, button);
    }

    const colors = document.createElement("div");
    colors.className = "paint-colors paint-row";

    const label = document.createElement("span");
    label.className = "paint-label";
    label.textContent = t("paint.colors");

    const palette = document.createElement("div");
    palette.className = "paint-palette";

    const customLabel = document.createElement("span");
    customLabel.className = "paint-label";
    customLabel.textContent = t("paint.custom");

    const colorPicker = document.createElement("input");
    colorPicker.className = "paint-color-picker";
    colorPicker.type = "color";
    colorPicker.value = "#000000";
    colorPicker.setAttribute("aria-label", t("paint.customColorAria"));

    const currentLabel = document.createElement("span");
    currentLabel.className = "paint-label";
    currentLabel.textContent = t("paint.current");

    const currentSwatch = document.createElement("span");
    currentSwatch.className = "paint-current-color";
    currentSwatch.dataset["color"] = "#000000";
    currentSwatch.style.backgroundColor = "#000000";
    currentSwatch.title = "#000000";

    const currentHex = document.createElement("span");
    currentHex.className = "paint-current-hex";
    currentHex.textContent = "#000000";

    colors.append(
      label,
      palette,
      customLabel,
      colorPicker,
      currentLabel,
      currentSwatch,
      currentHex,
    );

    const viewRow = document.createElement("div");
    viewRow.className = "paint-view paint-row";

    const zoomLabel = document.createElement("span");
    zoomLabel.className = "paint-label";
    zoomLabel.textContent = t("paint.zoom");

    const zoomSelect = document.createElement("select");
    zoomSelect.className = "paint-zoom";
    zoomSelect.setAttribute("aria-label", t("paint.zoomAria"));
    for (const level of ZOOM_LEVELS) {
      const option = document.createElement("option");
      option.value = String(level);
      option.textContent = `${level}%`;
      zoomSelect.append(option);
    }
    zoomSelect.value = "100";

    const gridButton = document.createElement("button");
    gridButton.type = "button";
    gridButton.className = "app-button paint-grid-toggle";
    gridButton.textContent = t("paint.grid");
    gridButton.setAttribute("aria-pressed", "false");
    gridButton.title = t("paint.gridTitle");

    viewRow.append(zoomLabel, zoomSelect, gridButton);

    toolbar.append(actions, historyRow, toolsRow, colors, viewRow);

    const canvasWrap = document.createElement("div");
    canvasWrap.className = "paint-canvas-wrap";

    const stage = document.createElement("div");
    stage.className = "paint-stage";

    const canvas = document.createElement("canvas");
    canvas.className = "paint-canvas";
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", t("paint.canvasAria"));

    const gridCanvas = document.createElement("canvas");
    gridCanvas.className = "paint-grid";
    gridCanvas.width = CANVAS_WIDTH;
    gridCanvas.height = CANVAS_HEIGHT;
    gridCanvas.hidden = true;
    gridCanvas.setAttribute("aria-hidden", "true");

    stage.append(canvas, gridCanvas);
    canvasWrap.append(stage);

    const status = document.createElement("div");
    status.className = "paint-status";
    status.textContent = t("paint.ready");

    const dialogOverlay = document.createElement("div");
    dialogOverlay.className = "paint-dialog-overlay";
    dialogOverlay.hidden = true;

    const dialogBox = document.createElement("div");
    dialogBox.className = "paint-dialog";
    dialogBox.setAttribute("role", "dialog");
    dialogBox.setAttribute("aria-modal", "true");

    const dialogTitle = document.createElement("div");
    dialogTitle.className = "paint-dialog-title";

    const dialogMessage = document.createElement("div");
    dialogMessage.className = "paint-dialog-message";

    const dialogInput = document.createElement("input");
    dialogInput.className = "paint-dialog-input";
    dialogInput.type = "text";
    dialogInput.spellcheck = false;
    dialogInput.setAttribute("aria-label", t("paint.saveAsPathAria"));

    const dialogError = document.createElement("div");
    dialogError.className = "paint-dialog-error";

    const dialogActions = document.createElement("div");
    dialogActions.className = "paint-dialog-actions";

    const dialogOk = document.createElement("button");
    dialogOk.type = "button";
    dialogOk.className = "app-button paint-dialog-ok";
    dialogOk.textContent = t("paint.save");

    const dialogCancel = document.createElement("button");
    dialogCancel.type = "button";
    dialogCancel.className = "app-button paint-dialog-cancel";
    dialogCancel.textContent = t("common.cancel");

    dialogActions.append(dialogOk, dialogCancel);
    dialogBox.append(
      dialogTitle,
      dialogMessage,
      dialogInput,
      dialogError,
      dialogActions,
    );
    dialogOverlay.append(dialogBox);

    root.append(toolbar, canvasWrap, status, dialogOverlay);

    let currentColor = "#000000";
    let currentTool: PaintTool = "pencil";
    let zoomPercent = 100;
    let showGrid = false;
    let drawing = false;
    let lastX = 0;
    let lastY = 0;
    let shapeStartX = 0;
    let shapeStartY = 0;
    let shapeSnapshot: ImageData | null = null;
    let cachedContext: CanvasRenderingContext2D | null | undefined;
    let dialogMode: "save-as" | "overwrite" | null = null;
    let pendingSavePath = "";
    let history: ImageData[] = [];
    let historyIndex = -1;
    let renderStatus: () => string = () => t("paint.ready");

    const setStatus = (render: () => string): void => {
      renderStatus = render;
      status.textContent = render();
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
      color: string,
    ): void => {
      if (x < 0 || y < 0 || x >= CANVAS_WIDTH || y >= CANVAS_HEIGHT) {
        return;
      }
      context.fillStyle = color;
      context.fillRect(x, y, 1, 1);
    };

    const drawLine = (
      context: CanvasRenderingContext2D,
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      color: string,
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
        plot(context, x, y, color);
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

    const drawRectangle = (
      context: CanvasRenderingContext2D,
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      color: string,
    ): void => {
      const left = Math.min(Math.floor(fromX), Math.floor(toX));
      const right = Math.max(Math.floor(fromX), Math.floor(toX));
      const top = Math.min(Math.floor(fromY), Math.floor(toY));
      const bottom = Math.max(Math.floor(fromY), Math.floor(toY));
      drawLine(context, left, top, right, top, color);
      drawLine(context, right, top, right, bottom, color);
      drawLine(context, right, bottom, left, bottom, color);
      drawLine(context, left, bottom, left, top, color);
    };

    const drawEllipse = (
      context: CanvasRenderingContext2D,
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      color: string,
    ): void => {
      const left = Math.min(Math.floor(fromX), Math.floor(toX));
      const right = Math.max(Math.floor(fromX), Math.floor(toX));
      const top = Math.min(Math.floor(fromY), Math.floor(toY));
      const bottom = Math.max(Math.floor(fromY), Math.floor(toY));
      const centerX = (left + right) / 2;
      const centerY = (top + bottom) / 2;
      const radiusX = (right - left) / 2;
      const radiusY = (bottom - top) / 2;
      if (radiusX < 0.5 && radiusY < 0.5) {
        plot(context, Math.round(centerX), Math.round(centerY), color);
        return;
      }
      if (radiusX < 0.5) {
        drawLine(
          context,
          Math.round(centerX),
          top,
          Math.round(centerX),
          bottom,
          color,
        );
        return;
      }
      if (radiusY < 0.5) {
        drawLine(
          context,
          left,
          Math.round(centerY),
          right,
          Math.round(centerY),
          color,
        );
        return;
      }
      const steps = Math.max(32, Math.ceil((radiusX + radiusY) * 8));
      for (let step = 0; step <= steps; step += 1) {
        const angle = (step / steps) * Math.PI * 2;
        plot(
          context,
          Math.round(centerX + radiusX * Math.cos(angle)),
          Math.round(centerY + radiusY * Math.sin(angle)),
          color,
        );
      }
    };

    const floodFill = (
      context: CanvasRenderingContext2D,
      startX: number,
      startY: number,
      color: string,
    ): boolean => {
      const x = Math.floor(startX);
      const y = Math.floor(startY);
      if (x < 0 || y < 0 || x >= CANVAS_WIDTH || y >= CANVAS_HEIGHT) {
        return false;
      }
      if (typeof context.getImageData !== "function") {
        return false;
      }
      let image: ImageData;
      try {
        image = context.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      } catch {
        return false;
      }
      const data = image.data;
      const [targetR, targetG, targetB, targetA] = parseHexRgba(color);
      const startIndex = (y * CANVAS_WIDTH + x) * 4;
      const startR = data[startIndex];
      const startG = data[startIndex + 1];
      const startB = data[startIndex + 2];
      const startA = data[startIndex + 3];
      if (
        startR === targetR &&
        startG === targetG &&
        startB === targetB &&
        startA === targetA
      ) {
        return false;
      }
      const stack: number[] = [y * CANVAS_WIDTH + x];
      const visited = new Uint8Array(CANVAS_WIDTH * CANVAS_HEIGHT);
      let filled = false;
      while (stack.length > 0) {
        const position = stack.pop();
        if (position === undefined || visited[position] === 1) {
          continue;
        }
        visited[position] = 1;
        const offset = position * 4;
        if (
          data[offset] !== startR ||
          data[offset + 1] !== startG ||
          data[offset + 2] !== startB ||
          data[offset + 3] !== startA
        ) {
          continue;
        }
        data[offset] = targetR;
        data[offset + 1] = targetG;
        data[offset + 2] = targetB;
        data[offset + 3] = targetA;
        filled = true;
        const px = position % CANVAS_WIDTH;
        const py = (position - px) / CANVAS_WIDTH;
        if (px > 0) {
          stack.push(position - 1);
        }
        if (px < CANVAS_WIDTH - 1) {
          stack.push(position + 1);
        }
        if (py > 0) {
          stack.push(position - CANVAS_WIDTH);
        }
        if (py < CANVAS_HEIGHT - 1) {
          stack.push(position + CANVAS_WIDTH);
        }
      }
      if (filled) {
        context.putImageData(image, 0, 0);
      }
      return filled;
    };

    const pointerPoint = (event: PointerEvent): { x: number; y: number } => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? CANVAS_WIDTH / rect.width : 1;
      const scaleY = rect.height > 0 ? CANVAS_HEIGHT / rect.height : 1;
      return {
        x: (event.clientX - rect.left) * scaleX,
        y: (event.clientY - rect.top) * scaleY,
      };
    };

    const captureSnapshot = (): ImageData | null => {
      const context = getContext();
      if (!context || typeof context.getImageData !== "function") {
        return null;
      }
      try {
        return context.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      } catch {
        return null;
      }
    };

    const syncHistoryButtons = (): void => {
      undoButton.disabled = historyIndex <= 0;
      redoButton.disabled = historyIndex >= history.length - 1;
    };

    const resetHistory = (): void => {
      history = [];
      historyIndex = -1;
      const snapshot = captureSnapshot();
      if (snapshot) {
        history.push(snapshot);
        historyIndex = 0;
      }
      syncHistoryButtons();
    };

    const pushHistory = (): void => {
      const snapshot = captureSnapshot();
      if (!snapshot) {
        return;
      }
      if (historyIndex < history.length - 1) {
        history = history.slice(0, historyIndex + 1);
      }
      history.push(snapshot);
      if (history.length > HISTORY_LIMIT) {
        history = history.slice(history.length - HISTORY_LIMIT);
      }
      historyIndex = history.length - 1;
      syncHistoryButtons();
    };

    const restoreHistory = (index: number): void => {
      const snapshot = history[index];
      const context = getContext();
      if (!snapshot || !context || typeof context.putImageData !== "function") {
        return;
      }
      context.putImageData(snapshot, 0, 0);
      historyIndex = index;
      syncHistoryButtons();
    };

    const undo = (): void => {
      if (historyIndex <= 0) {
        return;
      }
      restoreHistory(historyIndex - 1);
      setStatus(() => t("paint.status.undo"));
    };

    const redo = (): void => {
      if (historyIndex >= history.length - 1) {
        return;
      }
      restoreHistory(historyIndex + 1);
      setStatus(() => t("paint.status.redo"));
    };

    const activeStrokeColor = (): string =>
      currentTool === "eraser" ? "#ffffff" : currentColor;

    const drawShape = (
      context: CanvasRenderingContext2D,
      tool: PaintTool,
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      color: string,
    ): void => {
      if (tool === "line") {
        drawLine(context, fromX, fromY, toX, toY, color);
      } else if (tool === "rectangle") {
        drawRectangle(context, fromX, fromY, toX, toY, color);
      } else if (tool === "ellipse") {
        drawEllipse(context, fromX, fromY, toX, toY, color);
      }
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
      const pixelX = Math.floor(point.x);
      const pixelY = Math.floor(point.y);
      if (currentTool === "fill") {
        const filled = floodFill(context, pixelX, pixelY, currentColor);
        if (filled) {
          pushHistory();
          setStatus(() => t("paint.status.filled"));
        }
        return;
      }
      drawing = true;
      lastX = point.x;
      lastY = point.y;
      if (currentTool === "pencil" || currentTool === "eraser") {
        plot(context, pixelX, pixelY, activeStrokeColor());
      } else {
        shapeStartX = point.x;
        shapeStartY = point.y;
        shapeSnapshot = captureSnapshot();
        drawShape(
          context,
          currentTool,
          shapeStartX,
          shapeStartY,
          point.x,
          point.y,
          activeStrokeColor(),
        );
      }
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
      if (currentTool === "pencil" || currentTool === "eraser") {
        drawLine(context, lastX, lastY, point.x, point.y, activeStrokeColor());
        lastX = point.x;
        lastY = point.y;
        return;
      }
      if (shapeSnapshot && typeof context.putImageData === "function") {
        context.putImageData(shapeSnapshot, 0, 0);
      }
      drawShape(
        context,
        currentTool,
        shapeStartX,
        shapeStartY,
        point.x,
        point.y,
        activeStrokeColor(),
      );
    });

    const finishDrawing = (event: PointerEvent): void => {
      if (!drawing) {
        return;
      }
      const context = getContext();
      const point = pointerPoint(event);
      drawing = false;
      if (context) {
        if (currentTool !== "pencil" && currentTool !== "eraser") {
          if (shapeSnapshot && typeof context.putImageData === "function") {
            context.putImageData(shapeSnapshot, 0, 0);
          }
          drawShape(
            context,
            currentTool,
            shapeStartX,
            shapeStartY,
            point.x,
            point.y,
            activeStrokeColor(),
          );
        }
      }
      shapeSnapshot = null;
      pushHistory();
    };

    canvas.addEventListener("pointerup", finishDrawing);
    canvas.addEventListener("pointercancel", finishDrawing);

    const updateCurrentColorDisplay = (): void => {
      currentSwatch.dataset["color"] = currentColor;
      currentSwatch.style.backgroundColor = currentColor;
      currentSwatch.title = currentColor;
      currentHex.textContent = currentColor;
      colorPicker.value = currentColor;
      for (const button of palette.querySelectorAll<HTMLButtonElement>(
        ".paint-swatch",
      )) {
        button.classList.toggle(
          "paint-swatch-active",
          button.dataset["color"] === currentColor,
        );
      }
    };

    const setCurrentColor = (color: string): void => {
      currentColor = color.toLowerCase();
      updateCurrentColorDisplay();
    };

    for (const color of EGA_COLORS) {
      const swatch = document.createElement("button");
      swatch.type = "button";
      swatch.className = "paint-swatch";
      swatch.dataset["color"] = color;
      swatch.style.backgroundColor = color;
      swatch.title = color;
      swatch.setAttribute("aria-label", t("paint.colorAria", { color }));
      swatch.addEventListener("click", () => {
        setCurrentColor(color);
        setStatus(() => t("paint.status.color", { color }));
      });
      palette.append(swatch);
    }
    updateCurrentColorDisplay();

    colorPicker.addEventListener("input", () => {
      setCurrentColor(colorPicker.value);
    });
    colorPicker.addEventListener("change", () => {
      setCurrentColor(colorPicker.value);
    });

    const selectTool = (tool: PaintTool): void => {
      currentTool = tool;
      for (const [id, button] of toolButtons) {
        const active = id === tool;
        button.classList.toggle("paint-tool-active", active);
        button.setAttribute("aria-pressed", active ? "true" : "false");
      }
      setStatus(() =>
        t("paint.status.tool", { tool: t(`paint.tool.${currentTool}`) }),
      );
    };
    for (const [id, button] of toolButtons) {
      button.addEventListener("click", () => {
        selectTool(id);
      });
    }
    selectTool("pencil");
    setStatus(() => t("paint.ready"));

    const drawGrid = (): void => {
      const context = gridCanvas.getContext("2d");
      if (!context) {
        return;
      }
      const scale = zoomPercent / 100;
      const cssWidth = CANVAS_WIDTH * scale;
      const cssHeight = CANVAS_HEIGHT * scale;
      if (gridCanvas.width !== cssWidth || gridCanvas.height !== cssHeight) {
        gridCanvas.width = cssWidth;
        gridCanvas.height = cssHeight;
      }
      context.clearRect(0, 0, cssWidth, cssHeight);
      const step =
        (zoomPercent >= 400 ? 1 : zoomPercent >= 200 ? 2 : 8) * scale;
      context.fillStyle = "#808080";
      for (let x = 0; x <= cssWidth; x += step) {
        context.fillRect(Math.min(x, cssWidth - 1), 0, 1, cssHeight);
      }
      for (let y = 0; y <= cssHeight; y += step) {
        context.fillRect(0, Math.min(y, cssHeight - 1), cssWidth, 1);
      }
    };

    const applyZoom = (): void => {
      const scale = zoomPercent / 100;
      canvas.style.width = `${CANVAS_WIDTH * scale}px`;
      canvas.style.height = `${CANVAS_HEIGHT * scale}px`;
      gridCanvas.style.width = `${CANVAS_WIDTH * scale}px`;
      gridCanvas.style.height = `${CANVAS_HEIGHT * scale}px`;
      drawGrid();
    };

    zoomSelect.addEventListener("change", () => {
      const parsed = Number.parseInt(zoomSelect.value, 10);
      zoomPercent = (ZOOM_LEVELS as readonly number[]).includes(parsed)
        ? parsed
        : 100;
      applyZoom();
      setStatus(() => t("paint.status.zoom", { percent: zoomPercent }));
    });

    const setGridVisible = (visible: boolean): void => {
      showGrid = visible;
      gridCanvas.hidden = !visible;
      gridButton.classList.toggle("paint-tool-active", visible);
      gridButton.setAttribute("aria-pressed", visible ? "true" : "false");
    };
    gridButton.addEventListener("click", () => {
      setGridVisible(!showGrid);
      setStatus(() => (showGrid ? t("paint.gridOn") : t("paint.gridOff")));
    });

    applyZoom();
    setGridVisible(false);

    const encodePng = (): string | null => {
      try {
        const dataUrl = canvas.toDataURL("image/png");
        return decodeDataUrl(dataUrl) ? dataUrl : null;
      } catch {
        return null;
      }
    };

    const encodePngBytes = (): Uint8Array | null => {
      const dataUrl = encodePng();
      if (!dataUrl) {
        return null;
      }
      return decodeDataUrl(dataUrl)?.bytes ?? null;
    };

    const writePng = async (writePath: string): Promise<boolean> => {
      const bytes = encodePngBytes();
      if (!bytes) {
        setStatus(() => t("paint.encodeFailed"));
        return false;
      }
      const writeResult = await ctx.vfs.writeBinary(
        writePath,
        bytesToBlob(bytes, "image/png"),
        { mime: "image/png" },
      );
      if (!writeResult.ok) {
        setStatus(() => formatVfsError(writeResult.error));
        return false;
      }
      setStatus(() => t("paint.saved", { path: writePath }));
      return true;
    };

    const saveFile = async (): Promise<void> => {
      const pathResult = ctx.vfs.normalize(pathInput.value, "c:\\");
      if (!pathResult.ok) {
        setStatus(() => formatVfsError(pathResult.error));
        return;
      }
      const target = withPngExtension(pathResult.value);
      const writePath = target.toUpperCase();
      if (target !== pathResult.value) {
        pathInput.value = writePath;
      }
      await writePng(writePath);
    };

    const loadPng = (source: string): Promise<void> =>
      new Promise((resolve, reject) => {
        const context = getContext();
        if (!context) {
          reject(new Error(t("paint.canvasUnavailable")));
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
                : new Error(t("paint.couldNotDraw")),
            );
          }
        };
        image.onerror = () => {
          reject(new Error(t("paint.couldNotDecode")));
        };
        image.src = source;
      });

    const openPath = async (rawPath?: string): Promise<void> => {
      if (typeof rawPath === "string") {
        pathInput.value = rawPath;
      }
      const pathResult = ctx.vfs.normalize(pathInput.value, "c:\\");
      if (!pathResult.ok) {
        setStatus(() => formatVfsError(pathResult.error));
        return;
      }
      const blobResult = await ctx.vfs.readBlob(pathResult.value);
      if (!blobResult.ok) {
        setStatus(() => formatVfsError(blobResult.error));
        return;
      }
      const bytes = new Uint8Array(await blobResult.value.arrayBuffer());
      if (!hasPngSignature(bytes)) {
        setStatus(() =>
          t("paint.invalidImage", {
            path: pathResult.value.toUpperCase(),
          }),
        );
        return;
      }
      const canUseObjectUrl =
        typeof URL !== "undefined" && typeof URL.createObjectURL === "function";
      const source = canUseObjectUrl
        ? URL.createObjectURL(blobResult.value)
        : encodeDataUrl(bytes, "image/png");
      try {
        await loadPng(source);
        pushHistory();
        setStatus(() =>
          t("paint.opened", { path: pathResult.value.toUpperCase() }),
        );
      } catch (error) {
        setStatus(() =>
          error instanceof Error ? error.message : t("paint.couldNotOpen"),
        );
      } finally {
        if (canUseObjectUrl) {
          URL.revokeObjectURL(source);
        }
      }
    };

    const downloadFile = (): void => {
      const dataUrl = encodePng();
      if (!dataUrl) {
        setStatus(() => t("paint.encodeFailed"));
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
      setStatus(() => t("paint.downloaded", { fileName }));
    };

    clearButton.addEventListener("click", () => {
      const context = getContext();
      if (!context) {
        return;
      }
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      pushHistory();
      setStatus(() => t("paint.cleared"));
    });

    const closeDialog = (): void => {
      dialogOverlay.hidden = true;
      dialogMode = null;
      pendingSavePath = "";
      dialogError.textContent = "";
    };

    const openSaveAsDialog = (): void => {
      dialogMode = "save-as";
      pendingSavePath = "";
      dialogTitle.textContent = t("paint.saveAsTitle");
      dialogMessage.textContent = t("paint.saveAsMessage");
      dialogInput.hidden = false;
      dialogInput.value = pathInput.value;
      dialogInput.setAttribute("aria-label", t("paint.saveAsPathAria"));
      dialogError.textContent = "";
      dialogOk.textContent = t("paint.save");
      dialogOverlay.hidden = false;
      dialogInput.focus();
      dialogInput.select();
    };

    const openOverwriteDialog = (writePath: string): void => {
      dialogMode = "overwrite";
      pendingSavePath = writePath;
      dialogTitle.textContent = t("paint.overwriteTitle");
      dialogMessage.textContent = t("paint.overwriteMessage", {
        path: writePath,
      });
      dialogInput.hidden = true;
      dialogError.textContent = "";
      dialogOk.textContent = t("paint.overwrite");
      dialogOverlay.hidden = false;
      dialogOk.focus();
    };

    const confirmSaveAs = async (): Promise<void> => {
      if (dialogMode === null) {
        return;
      }
      if (dialogMode === "overwrite") {
        const writePath = pendingSavePath;
        const saved = await writePng(writePath);
        if (saved) {
          pathInput.value = writePath;
          closeDialog();
        } else {
          dialogError.textContent = status.textContent ?? "";
        }
        return;
      }
      const pathResult = ctx.vfs.normalize(dialogInput.value, "c:\\");
      if (!pathResult.ok) {
        dialogError.textContent = formatVfsError(pathResult.error);
        return;
      }
      const target = withPngExtension(pathResult.value);
      const writePath = target.toUpperCase();
      const existing = await ctx.vfs.exists(writePath);
      if (existing.ok && existing.value) {
        openOverwriteDialog(writePath);
        return;
      }
      const saved = await writePng(writePath);
      if (saved) {
        pathInput.value = writePath;
        closeDialog();
      } else {
        dialogError.textContent = status.textContent ?? "";
      }
    };

    saveButton.addEventListener("click", () => {
      void saveFile();
    });
    saveAsButton.addEventListener("click", () => {
      openSaveAsDialog();
    });
    openButton.addEventListener("click", () => {
      void openPath();
    });
    downloadButton.addEventListener("click", downloadFile);
    undoButton.addEventListener("click", undo);
    redoButton.addEventListener("click", redo);

    dialogOk.addEventListener("click", () => {
      void confirmSaveAs();
    });
    dialogCancel.addEventListener("click", closeDialog);
    dialogInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void confirmSaveAs();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeDialog();
      }
    });
    dialogBox.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeDialog();
      }
    });

    pathInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void openPath();
      }
    });

    root.addEventListener("keydown", (event) => {
      if (dialogMode !== null) {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      const ctrl = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (ctrl && !event.altKey && key === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          redo();
        } else {
          undo();
        }
      } else if (ctrl && !event.altKey && key === "y") {
        event.preventDefault();
        redo();
      }
    });

    resetHistory();

    root.addEventListener("dragover", (event) => {
      if (!hasFileDrag(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "copy";
      }
    });
    root.addEventListener("drop", (event) => {
      const droppedPath = readFileDragPath(event.dataTransfer);
      if (droppedPath === null) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      void openPath(droppedPath);
    });

    return {
      root,
      onFocus: () => {
        canvas.focus();
      },
      onLanguageChange: () => {
        pathLabel.textContent = t("paint.fileLabel");
        pathInput.setAttribute("aria-label", t("paint.imagePathAria"));
        saveButton.textContent = t("paint.save");
        saveAsButton.textContent = t("paint.saveAs");
        openButton.textContent = t("paint.open");
        downloadButton.textContent = t("paint.download");
        clearButton.textContent = t("paint.clear");
        historyLabel.textContent = t("paint.history");
        undoButton.textContent = t("paint.undo");
        undoButton.title = t("paint.undoTitle");
        redoButton.textContent = t("paint.redo");
        redoButton.title = t("paint.redoTitle");
        toolsLabel.textContent = t("paint.tools");
        for (const tool of PAINT_TOOLS) {
          const button = toolButtons.get(tool.id);
          if (!button) {
            continue;
          }
          const toolLabel = t(tool.labelKey);
          button.textContent = toolLabel;
          button.title = toolLabel;
        }
        label.textContent = t("paint.colors");
        for (const swatch of palette.querySelectorAll<HTMLButtonElement>(
          ".paint-swatch",
        )) {
          swatch.setAttribute(
            "aria-label",
            t("paint.colorAria", { color: swatch.dataset["color"] ?? "" }),
          );
        }
        customLabel.textContent = t("paint.custom");
        colorPicker.setAttribute("aria-label", t("paint.customColorAria"));
        currentLabel.textContent = t("paint.current");
        zoomLabel.textContent = t("paint.zoom");
        zoomSelect.setAttribute("aria-label", t("paint.zoomAria"));
        gridButton.textContent = t("paint.grid");
        gridButton.title = t("paint.gridTitle");
        canvas.setAttribute("aria-label", t("paint.canvasAria"));
        dialogInput.setAttribute("aria-label", t("paint.saveAsPathAria"));
        dialogCancel.textContent = t("common.cancel");
        if (dialogMode === "save-as") {
          dialogTitle.textContent = t("paint.saveAsTitle");
          dialogMessage.textContent = t("paint.saveAsMessage");
          dialogOk.textContent = t("paint.save");
        } else if (dialogMode === "overwrite") {
          dialogTitle.textContent = t("paint.overwriteTitle");
          dialogMessage.textContent = t("paint.overwriteMessage", {
            path: pendingSavePath,
          });
          dialogOk.textContent = t("paint.overwrite");
        }
        status.textContent = renderStatus();
      },
      onArgs: (args) => {
        const path = filePathFromArgs(args);
        if (path) {
          void openPath(path);
        }
      },
    };
  },
};
