import type { AppDefinition } from "../kernel/apps";
import { formatVfsError } from "../shell/format";
import { t } from "../i18n";
import { hasFileDrag, readFileDragPath } from "../kernel/file-drag";
import {
  bytesToBlob,
  detectImageKind,
  decodeDataUrl,
  encodeDataUrl,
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
const IMAGE_EXTENSION = /\.(png|jpe?g)$/i;
type PaintFormat = "png" | "jpeg";
const FORMAT_BY_EXTENSION: ReadonlyArray<[RegExp, PaintFormat]> = [
  [/\.png$/i, "png"],
  [/\.jpe?g$/i, "jpeg"],
];
const FORMAT_MIME: Readonly<Record<PaintFormat, string>> = {
  png: "image/png",
  jpeg: "image/jpeg",
};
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

type Rgba = [number, number, number, number];

interface PaintLayer {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  /** Straight-alpha RGBA pixels, CANVAS_WIDTH × CANVAS_HEIGHT. */
  data: Uint8ClampedArray;
}

interface PaintSnapshot {
  layers: PaintLayer[];
  activeLayerId: string;
}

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

function formatFromPath(path: string): PaintFormat | null {
  for (const [pattern, format] of FORMAT_BY_EXTENSION) {
    if (pattern.test(path)) {
      return format;
    }
  }
  return null;
}

function withImageExtension(path: string, format: PaintFormat): string {
  if (IMAGE_EXTENSION.test(path)) {
    return path;
  }
  return `${path}.${format === "jpeg" ? "JPG" : "PNG"}`;
}

function fileNameFromPath(path: string): string {
  const name = path.split("\\").pop() ?? "";
  return name.length > 0 ? name : "PAINT.PNG";
}

function parseHexRgba(value: string): Rgba {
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

function makeImageData(data: Uint8ClampedArray): ImageData {
  if (typeof ImageData !== "undefined") {
    try {
      // A fresh length-based copy is backed by a plain ArrayBuffer, which the
      // ImageData constructor accepts without casts.
      const copy = new Uint8ClampedArray(data.length);
      copy.set(data);
      return new ImageData(copy, CANVAS_WIDTH, CANVAS_HEIGHT);
    } catch {
      // Fall through to the plain object compatible with putImageData.
    }
  }
  return {
    data,
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
  } as ImageData;
}

/** Paint: 320×200 layered canvas with the EGA palette and PNG VFS support. */
export const paintApp: AppDefinition = {
  id: "paint",
  get title() {
    return t("app.paint.title");
  },
  icon: "🎨",
  defaultSize: { w: 620, h: 420 },
  minSize: { w: 420, h: 320 },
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

    const formatLabel = document.createElement("span");
    formatLabel.className = "paint-label";
    formatLabel.textContent = t("paint.format");

    const formatSelect = document.createElement("select");
    formatSelect.className = "paint-format";
    formatSelect.setAttribute("aria-label", t("paint.formatAria"));
    const formatPngOption = document.createElement("option");
    formatPngOption.value = "png";
    formatPngOption.textContent = t("paint.formatPng");
    const formatJpegOption = document.createElement("option");
    formatJpegOption.value = "jpeg";
    formatJpegOption.textContent = t("paint.formatJpeg");
    formatSelect.append(formatPngOption, formatJpegOption);
    formatSelect.value = "png";

    const qualityLabel = document.createElement("span");
    qualityLabel.className = "paint-label";
    qualityLabel.textContent = t("paint.quality");

    const qualityInput = document.createElement("input");
    qualityInput.type = "range";
    qualityInput.className = "paint-quality";
    qualityInput.min = "10";
    qualityInput.max = "100";
    qualityInput.step = "5";
    qualityInput.value = "90";
    qualityInput.setAttribute("aria-label", t("paint.qualityAria"));

    const qualityValue = document.createElement("span");
    qualityValue.className = "paint-quality-value";
    qualityValue.textContent = "90%";

    viewRow.append(
      zoomLabel,
      zoomSelect,
      gridButton,
      formatLabel,
      formatSelect,
      qualityLabel,
      qualityInput,
      qualityValue,
    );

    toolbar.append(actions, historyRow, toolsRow, colors, viewRow);

    const workspace = document.createElement("div");
    workspace.className = "paint-workspace";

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

    const layerPanel = document.createElement("aside");
    layerPanel.className = "paint-layers";
    layerPanel.setAttribute("aria-label", t("paint.layersAria"));

    const layersTitle = document.createElement("div");
    layersTitle.className = "paint-layers-title";
    layersTitle.textContent = t("paint.layers");

    const layerList = document.createElement("div");
    layerList.className = "paint-layer-list";
    layerList.setAttribute("role", "listbox");
    layerList.setAttribute("aria-label", t("paint.layerListAria"));

    const addLayerButton = document.createElement("button");
    addLayerButton.type = "button";
    addLayerButton.className = "app-button paint-layer-add";
    addLayerButton.textContent = t("paint.layerAdd");

    const duplicateLayerButton = document.createElement("button");
    duplicateLayerButton.type = "button";
    duplicateLayerButton.className = "app-button paint-layer-duplicate";
    duplicateLayerButton.textContent = t("paint.layerDuplicate");

    const deleteLayerButton = document.createElement("button");
    deleteLayerButton.type = "button";
    deleteLayerButton.className = "app-button paint-layer-delete";
    deleteLayerButton.textContent = t("paint.layerDelete");

    const upLayerButton = document.createElement("button");
    upLayerButton.type = "button";
    upLayerButton.className = "app-button paint-layer-up";
    upLayerButton.textContent = t("paint.layerUp");

    const downLayerButton = document.createElement("button");
    downLayerButton.type = "button";
    downLayerButton.className = "app-button paint-layer-down";
    downLayerButton.textContent = t("paint.layerDown");

    const renameLayerButton = document.createElement("button");
    renameLayerButton.type = "button";
    renameLayerButton.className = "app-button paint-layer-rename";
    renameLayerButton.textContent = t("paint.layerRename");

    const layerButtons = document.createElement("div");
    layerButtons.className = "paint-layer-buttons";
    layerButtons.append(
      addLayerButton,
      duplicateLayerButton,
      deleteLayerButton,
      upLayerButton,
      downLayerButton,
      renameLayerButton,
    );

    const opacityRow = document.createElement("label");
    opacityRow.className = "paint-layer-opacity-row";

    const opacityLabel = document.createElement("span");
    opacityLabel.className = "paint-label";
    opacityLabel.textContent = t("paint.layerOpacity");

    const opacitySlider = document.createElement("input");
    opacitySlider.type = "range";
    opacitySlider.className = "paint-layer-opacity";
    opacitySlider.min = "0";
    opacitySlider.max = "100";
    opacitySlider.step = "5";
    opacitySlider.value = "100";
    opacitySlider.setAttribute("aria-label", t("paint.layerOpacityAria"));

    const opacityValue = document.createElement("span");
    opacityValue.className = "paint-layer-opacity-value";
    opacityValue.textContent = "100%";

    opacityRow.append(opacityLabel, opacitySlider, opacityValue);

    layerPanel.append(layersTitle, layerList, layerButtons, opacityRow);

    workspace.append(canvasWrap, layerPanel);

    const status = document.createElement("div");
    status.className = "paint-status";
    status.textContent = t("paint.ready");

    root.append(toolbar, workspace, status);

    let currentColor = "#000000";
    let currentTool: PaintTool = "pencil";
    let zoomPercent = 100;
    let showGrid = false;
    let drawing = false;
    let lastX = 0;
    let lastY = 0;
    let shapeStartX = 0;
    let shapeStartY = 0;
    let shapeSnapshot: Uint8ClampedArray | null = null;
    let cachedContext: CanvasRenderingContext2D | null | undefined;
    let history: PaintSnapshot[] = [];
    let historyIndex = -1;
    let renderStatus: () => string = () => t("paint.ready");

    let layers: PaintLayer[] = [];
    let activeLayerId = "";
    let layerCounter = 0;
    let layerNameCounter = 0;
    let currentFormat: PaintFormat = "png";
    let jpegQuality = 90;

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

    const makeLayerData = (): Uint8ClampedArray =>
      new Uint8ClampedArray(CANVAS_WIDTH * CANVAS_HEIGHT * 4);

    const nextLayerName = (): string => {
      layerNameCounter += 1;
      return t("paint.layerName", { n: layerNameCounter });
    };

    const createLayer = (
      name: string,
      data: Uint8ClampedArray = makeLayerData(),
    ): PaintLayer => {
      layerCounter += 1;
      return {
        id: `layer-${layerCounter}`,
        name,
        visible: true,
        opacity: 1,
        data,
      };
    };

    const cloneLayer = (layer: PaintLayer): PaintLayer => ({
      ...layer,
      data: new Uint8ClampedArray(layer.data),
    });

    const getActiveLayer = (): PaintLayer =>
      layers.find((layer) => layer.id === activeLayerId) ?? layers[0];

    const compositePixels = (): Uint8ClampedArray => {
      const output = makeLayerData();
      for (const layer of layers) {
        if (!layer.visible || layer.opacity <= 0) {
          continue;
        }
        const source = layer.data;
        for (let offset = 0; offset < output.length; offset += 4) {
          const sourceAlpha = source[offset + 3] ?? 0;
          if (sourceAlpha === 0) {
            continue;
          }
          const sa = (sourceAlpha / 255) * layer.opacity;
          const da = (output[offset + 3] ?? 0) / 255;
          const outAlpha = sa + da * (1 - sa);
          if (outAlpha <= 0) {
            continue;
          }
          const keep = da * (1 - sa);
          output[offset] = Math.round(
            ((source[offset] ?? 0) * sa + (output[offset] ?? 0) * keep) /
              outAlpha,
          );
          output[offset + 1] = Math.round(
            ((source[offset + 1] ?? 0) * sa +
              (output[offset + 1] ?? 0) * keep) /
              outAlpha,
          );
          output[offset + 2] = Math.round(
            ((source[offset + 2] ?? 0) * sa +
              (output[offset + 2] ?? 0) * keep) /
              outAlpha,
          );
          output[offset + 3] = Math.round(outAlpha * 255);
        }
      }
      return output;
    };

    const renderCanvas = (): void => {
      const context = getContext();
      if (!context || typeof context.putImageData !== "function") {
        return;
      }
      try {
        context.putImageData(makeImageData(compositePixels()), 0, 0);
      } catch {
        // A headless canvas mock may not implement pixel writes.
      }
    };

    const plot = (
      data: Uint8ClampedArray,
      x: number,
      y: number,
      color: Rgba,
    ): void => {
      if (x < 0 || y < 0 || x >= CANVAS_WIDTH || y >= CANVAS_HEIGHT) {
        return;
      }
      const offset = (y * CANVAS_WIDTH + x) * 4;
      data[offset] = color[0];
      data[offset + 1] = color[1];
      data[offset + 2] = color[2];
      data[offset + 3] = color[3];
    };

    const drawLine = (
      data: Uint8ClampedArray,
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      color: Rgba,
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
        plot(data, x, y, color);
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
      data: Uint8ClampedArray,
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      color: Rgba,
    ): void => {
      const left = Math.min(Math.floor(fromX), Math.floor(toX));
      const right = Math.max(Math.floor(fromX), Math.floor(toX));
      const top = Math.min(Math.floor(fromY), Math.floor(toY));
      const bottom = Math.max(Math.floor(fromY), Math.floor(toY));
      drawLine(data, left, top, right, top, color);
      drawLine(data, right, top, right, bottom, color);
      drawLine(data, right, bottom, left, bottom, color);
      drawLine(data, left, bottom, left, top, color);
    };

    const drawEllipse = (
      data: Uint8ClampedArray,
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      color: Rgba,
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
        plot(data, Math.round(centerX), Math.round(centerY), color);
        return;
      }
      if (radiusX < 0.5) {
        drawLine(
          data,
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
          data,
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
          data,
          Math.round(centerX + radiusX * Math.cos(angle)),
          Math.round(centerY + radiusY * Math.sin(angle)),
          color,
        );
      }
    };

    const drawShape = (
      data: Uint8ClampedArray,
      tool: PaintTool,
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      color: string,
    ): void => {
      const rgba = parseHexRgba(color);
      if (tool === "line") {
        drawLine(data, fromX, fromY, toX, toY, rgba);
      } else if (tool === "rectangle") {
        drawRectangle(data, fromX, fromY, toX, toY, rgba);
      } else if (tool === "ellipse") {
        drawEllipse(data, fromX, fromY, toX, toY, rgba);
      }
    };

    const floodFill = (
      data: Uint8ClampedArray,
      startX: number,
      startY: number,
      color: string,
    ): boolean => {
      const x = Math.floor(startX);
      const y = Math.floor(startY);
      if (x < 0 || y < 0 || x >= CANVAS_WIDTH || y >= CANVAS_HEIGHT) {
        return false;
      }
      const [targetR, targetG, targetB, targetA] = parseHexRgba(color);
      const startIndex = (y * CANVAS_WIDTH + x) * 4;
      const startR = data[startIndex] ?? 0;
      const startG = data[startIndex + 1] ?? 0;
      const startB = data[startIndex + 2] ?? 0;
      const startA = data[startIndex + 3] ?? 0;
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

    const captureSnapshot = (): PaintSnapshot => ({
      layers: layers.map(cloneLayer),
      activeLayerId,
    });

    const syncHistoryButtons = (): void => {
      undoButton.disabled = historyIndex <= 0;
      redoButton.disabled = historyIndex >= history.length - 1;
    };

    const syncLayerControls = (): void => {
      const active = getActiveLayer();
      const index = layers.indexOf(active);
      deleteLayerButton.disabled = layers.length <= 1;
      upLayerButton.disabled = index >= layers.length - 1;
      downLayerButton.disabled = index <= 0;
      const percent = Math.round(active.opacity * 100);
      opacitySlider.value = String(percent);
      opacitySlider.setAttribute("aria-valuetext", `${percent}%`);
      opacityValue.textContent = `${percent}%`;
    };

    const renderLayers = (): void => {
      layerList.replaceChildren();
      for (const layer of [...layers].reverse()) {
        const active = layer.id === activeLayerId;
        const item = document.createElement("div");
        item.className = "paint-layer";
        item.dataset.layerId = layer.id;
        if (active) {
          item.classList.add("is-active");
        }
        if (!layer.visible) {
          item.classList.add("is-hidden");
        }

        // The listbox option is text-only: the visibility toggle is its
        // sibling, because an option must not contain interactive controls.
        const option = document.createElement("div");
        option.className = "paint-layer-option";
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", active ? "true" : "false");
        option.setAttribute(
          "aria-label",
          t("paint.layerAria", {
            name: layer.name,
            opacity: Math.round(layer.opacity * 100),
            state: t(
              layer.visible
                ? "paint.layerVisibleState"
                : "paint.layerHiddenState",
            ),
          }),
        );
        option.setAttribute("aria-keyshortcuts", "V");
        option.tabIndex = active ? 0 : -1;

        const visibilityButton = document.createElement("button");
        visibilityButton.type = "button";
        visibilityButton.className = "paint-layer-visible";
        visibilityButton.textContent = layer.visible ? "👁" : "–";
        // A listbox option may not own interactive descendants. The button
        // stays clickable but is hidden from assistive tech; V on the focused
        // layer toggles visibility (aria-keyshortcuts above).
        visibilityButton.tabIndex = -1;
        visibilityButton.setAttribute("aria-hidden", "true");
        visibilityButton.setAttribute(
          "aria-pressed",
          layer.visible ? "true" : "false",
        );
        visibilityButton.setAttribute(
          "aria-label",
          t(layer.visible ? "paint.layerHide" : "paint.layerShow", {
            name: layer.name,
          }),
        );
        visibilityButton.addEventListener("click", (event) => {
          event.stopPropagation();
          setLayerVisibility(layer.id, !layer.visible);
        });

        const name = document.createElement("span");
        name.className = "paint-layer-name";
        name.textContent = layer.name;
        name.title = layer.name;

        const opacityBadge = document.createElement("span");
        opacityBadge.className = "paint-layer-opacity-badge";
        opacityBadge.textContent = `${Math.round(layer.opacity * 100)}%`;

        option.append(name, " ", opacityBadge);
        item.append(option, visibilityButton);
        item.addEventListener("click", () => {
          selectLayer(layer.id);
        });
        option.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            selectLayer(layer.id);
            return;
          }
          if (event.key.toLowerCase() === "v") {
            event.preventDefault();
            setLayerVisibility(layer.id, !layer.visible);
            layerList
              .querySelector<HTMLElement>(
                `.paint-layer[data-layer-id="${layer.id}"] .paint-layer-option`,
              )
              ?.focus();
            return;
          }
          const displayed = [...layers].reverse();
          const position = displayed.indexOf(layer);
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            const step = event.key === "ArrowUp" ? -1 : 1;
            const next = displayed[position + step];
            if (next) {
              selectLayer(next.id);
              layerList
                .querySelector<HTMLElement>(
                  `.paint-layer[data-layer-id="${next.id}"] .paint-layer-option`,
                )
                ?.focus();
            }
          }
        });
        layerList.append(item);
      }
    };

    const selectLayer = (layerId: string): void => {
      if (layerId === activeLayerId) {
        return;
      }
      if (!layers.some((layer) => layer.id === layerId)) {
        return;
      }
      activeLayerId = layerId;
      renderLayers();
      syncLayerControls();
      setStatus(() =>
        t("paint.status.layerActive", { name: getActiveLayer().name }),
      );
    };

    const pushHistory = (): void => {
      const snapshot = captureSnapshot();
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

    const resetHistory = (): void => {
      history = [captureSnapshot()];
      historyIndex = 0;
      syncHistoryButtons();
    };

    const applySnapshot = (snapshot: PaintSnapshot): void => {
      layers = snapshot.layers.map(cloneLayer);
      activeLayerId = layers.some(
        (layer) => layer.id === snapshot.activeLayerId,
      )
        ? snapshot.activeLayerId
        : (layers[0]?.id ?? "");
      renderLayers();
      syncLayerControls();
      renderCanvas();
    };

    const restoreHistory = (index: number): void => {
      const snapshot = history[index];
      if (!snapshot) {
        return;
      }
      applySnapshot(snapshot);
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

    canvas.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) {
        return;
      }
      const layer = getActiveLayer();
      if (!layer) {
        return;
      }
      event.preventDefault();
      const point = pointerPoint(event);
      const pixelX = Math.floor(point.x);
      const pixelY = Math.floor(point.y);
      if (currentTool === "fill") {
        const filled = floodFill(layer.data, pixelX, pixelY, currentColor);
        if (filled) {
          renderCanvas();
          pushHistory();
          setStatus(() => t("paint.status.filled"));
        }
        return;
      }
      drawing = true;
      lastX = point.x;
      lastY = point.y;
      if (currentTool === "pencil" || currentTool === "eraser") {
        plot(layer.data, pixelX, pixelY, parseHexRgba(activeStrokeColor()));
        renderCanvas();
      } else {
        shapeStartX = point.x;
        shapeStartY = point.y;
        shapeSnapshot = new Uint8ClampedArray(layer.data);
        drawShape(
          layer.data,
          currentTool,
          shapeStartX,
          shapeStartY,
          point.x,
          point.y,
          activeStrokeColor(),
        );
        renderCanvas();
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
      const layer = getActiveLayer();
      if (!layer) {
        return;
      }
      const point = pointerPoint(event);
      if (currentTool === "pencil" || currentTool === "eraser") {
        drawLine(
          layer.data,
          lastX,
          lastY,
          point.x,
          point.y,
          parseHexRgba(activeStrokeColor()),
        );
        lastX = point.x;
        lastY = point.y;
        renderCanvas();
        return;
      }
      if (shapeSnapshot) {
        layer.data.set(shapeSnapshot);
      }
      drawShape(
        layer.data,
        currentTool,
        shapeStartX,
        shapeStartY,
        point.x,
        point.y,
        activeStrokeColor(),
      );
      renderCanvas();
    });

    const finishDrawing = (event: PointerEvent): void => {
      if (!drawing) {
        return;
      }
      const layer = getActiveLayer();
      const point = pointerPoint(event);
      drawing = false;
      if (layer) {
        if (currentTool !== "pencil" && currentTool !== "eraser") {
          if (shapeSnapshot) {
            layer.data.set(shapeSnapshot);
          }
          drawShape(
            layer.data,
            currentTool,
            shapeStartX,
            shapeStartY,
            point.x,
            point.y,
            activeStrokeColor(),
          );
        }
        renderCanvas();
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
    formatSelect.addEventListener("change", () => {
      const format: PaintFormat =
        formatSelect.value === "jpeg" ? "jpeg" : "png";
      currentFormat = format;
      const raw = pathInput.value.trim();
      if (IMAGE_EXTENSION.test(raw)) {
        pathInput.value = raw.replace(
          /\.(png|jpe?g)$/i,
          format === "jpeg" ? ".JPG" : ".PNG",
        );
      }
      setStatus(() =>
        t("paint.status.format", { format: format.toUpperCase() }),
      );
    });
    qualityInput.addEventListener("input", () => {
      jpegQuality = Math.max(
        10,
        Math.min(100, Number.parseInt(qualityInput.value, 10) || 90),
      );
      qualityValue.textContent = `${jpegQuality}%`;
    });

    applyZoom();
    setGridVisible(false);

    const setLayerVisibility = (layerId: string, visible: boolean): void => {
      const layer = layers.find((entry) => entry.id === layerId);
      if (!layer) {
        return;
      }
      layer.visible = visible;
      renderCanvas();
      renderLayers();
      syncLayerControls();
      pushHistory();
      setStatus(() => t("paint.status.layerVisibility", { name: layer.name }));
    };

    const addLayer = (): void => {
      const active = getActiveLayer();
      const index = layers.indexOf(active);
      const layer = createLayer(nextLayerName());
      layers.splice(index + 1, 0, layer);
      activeLayerId = layer.id;
      renderCanvas();
      renderLayers();
      syncLayerControls();
      pushHistory();
      setStatus(() => t("paint.status.layerAdded", { name: layer.name }));
    };

    const duplicateLayer = (): void => {
      const active = getActiveLayer();
      if (!active) {
        return;
      }
      const index = layers.indexOf(active);
      const copy = createLayer(
        t("paint.layerCopyName", { name: active.name }),
        new Uint8ClampedArray(active.data),
      );
      copy.visible = active.visible;
      copy.opacity = active.opacity;
      layers.splice(index + 1, 0, copy);
      activeLayerId = copy.id;
      renderCanvas();
      renderLayers();
      syncLayerControls();
      pushHistory();
      setStatus(() => t("paint.status.layerDuplicated", { name: copy.name }));
    };

    const deleteLayer = (): void => {
      if (layers.length <= 1) {
        return;
      }
      const active = getActiveLayer();
      const index = layers.indexOf(active);
      layers.splice(index, 1);
      const next = layers[Math.min(index, layers.length - 1)];
      activeLayerId = next.id;
      renderCanvas();
      renderLayers();
      syncLayerControls();
      pushHistory();
      setStatus(() => t("paint.status.layerDeleted", { name: active.name }));
    };

    const moveLayer = (direction: 1 | -1): void => {
      const active = getActiveLayer();
      const index = layers.indexOf(active);
      const target = index + direction;
      if (target < 0 || target >= layers.length) {
        return;
      }
      const [moved] = layers.splice(index, 1);
      if (!moved) {
        return;
      }
      layers.splice(target, 0, moved);
      renderCanvas();
      renderLayers();
      syncLayerControls();
      pushHistory();
      setStatus(() =>
        t(
          direction > 0
            ? "paint.status.layerMovedUp"
            : "paint.status.layerMovedDown",
          { name: moved.name },
        ),
      );
    };

    const renameLayer = async (): Promise<void> => {
      const active = getActiveLayer();
      if (!active) {
        return;
      }
      const result = await ctx.dialogs.prompt({
        title: t("paint.layerRenameTitle"),
        message: t("paint.layerRenameMessage"),
        defaultValue: active.name,
        okLabel: t("paint.layerRename"),
        cancelLabel: t("common.cancel"),
        anchor: root,
        classPrefix: "paint",
      });
      if (result === null) {
        return;
      }
      const name = result.trim();
      if (name === "" || name === active.name) {
        return;
      }
      active.name = name;
      renderLayers();
      syncLayerControls();
      pushHistory();
      setStatus(() => t("paint.status.layerRenamed", { name }));
    };

    addLayerButton.addEventListener("click", addLayer);
    duplicateLayerButton.addEventListener("click", duplicateLayer);
    deleteLayerButton.addEventListener("click", deleteLayer);
    upLayerButton.addEventListener("click", () => {
      moveLayer(1);
    });
    downLayerButton.addEventListener("click", () => {
      moveLayer(-1);
    });
    renameLayerButton.addEventListener("click", () => {
      void renameLayer();
    });
    opacitySlider.addEventListener("input", () => {
      const active = getActiveLayer();
      if (!active) {
        return;
      }
      const percent = Math.max(
        0,
        Math.min(100, Number.parseInt(opacitySlider.value, 10) || 0),
      );
      active.opacity = percent / 100;
      opacityValue.textContent = `${percent}%`;
      opacitySlider.setAttribute("aria-valuetext", `${percent}%`);
      renderCanvas();
      renderLayers();
    });
    opacitySlider.addEventListener("change", () => {
      pushHistory();
      setStatus(() =>
        t("paint.status.layerOpacity", {
          name: getActiveLayer().name,
          percent: opacitySlider.value,
        }),
      );
    });

    const syncFormatUi = (format: PaintFormat): void => {
      currentFormat = format;
      formatSelect.value = format;
    };

    /** JPEG has no alpha channel, so transparent pixels become white. */
    const flattenForJpeg = (): HTMLCanvasElement | null => {
      try {
        const flat = document.createElement("canvas");
        flat.width = CANVAS_WIDTH;
        flat.height = CANVAS_HEIGHT;
        const context = flat.getContext("2d");
        if (!context) {
          return null;
        }
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
        context.drawImage(canvas, 0, 0);
        return flat;
      } catch {
        return null;
      }
    };

    const encodeImage = (format: PaintFormat): string | null => {
      try {
        let dataUrl: string;
        if (format === "jpeg") {
          const quality = Math.max(0.1, Math.min(1, jpegQuality / 100));
          const flat = flattenForJpeg();
          dataUrl = flat
            ? flat.toDataURL("image/jpeg", quality)
            : canvas.toDataURL("image/jpeg", quality);
        } else {
          dataUrl = canvas.toDataURL("image/png");
        }
        return decodeDataUrl(dataUrl) ? dataUrl : null;
      } catch {
        return null;
      }
    };

    const writeImage = async (
      writePath: string,
      format: PaintFormat,
    ): Promise<boolean> => {
      renderCanvas();
      const dataUrl = encodeImage(format);
      const bytes = dataUrl ? decodeDataUrl(dataUrl)?.bytes : null;
      if (!bytes) {
        setStatus(() => t("paint.encodeFailed"));
        return false;
      }
      const mime = FORMAT_MIME[format];
      const writeResult = await ctx.vfs.writeBinary(
        writePath,
        bytesToBlob(bytes, mime),
        { mime },
      );
      if (!writeResult.ok) {
        setStatus(() => formatVfsError(writeResult.error));
        return false;
      }
      setStatus(() => t("paint.saved", { path: writePath }));
      return true;
    };

    const saveFile = async (): Promise<void> => {
      const rawPath = pathInput.value.trim();
      const pathResult = ctx.vfs.normalize(rawPath, "c:\\");
      if (!pathResult.ok) {
        setStatus(() => formatVfsError(pathResult.error));
        return;
      }
      const format = formatFromPath(rawPath) ?? currentFormat;
      const target = withImageExtension(rawPath, format);
      const writePath = target.toUpperCase();
      if (target !== rawPath) {
        pathInput.value = writePath;
      }
      syncFormatUi(format);
      await writeImage(writePath, format);
    };

    const loadPixels = (source: string): Promise<Uint8ClampedArray> =>
      new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          try {
            const scratch = document.createElement("canvas");
            scratch.width = CANVAS_WIDTH;
            scratch.height = CANVAS_HEIGHT;
            const context = scratch.getContext("2d");
            if (!context) {
              reject(new Error(t("paint.canvasUnavailable")));
              return;
            }
            context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
            context.drawImage(image, 0, 0);
            if (typeof context.getImageData !== "function") {
              reject(new Error(t("paint.couldNotDecode")));
              return;
            }
            resolve(
              new Uint8ClampedArray(
                context.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT).data,
              ),
            );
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
      const kind = detectImageKind(bytes);
      if (kind !== "png" && kind !== "jpeg") {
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
        : encodeDataUrl(bytes, FORMAT_MIME[kind]);
      try {
        const pixels = await loadPixels(source);
        layerNameCounter = 0;
        const layer = createLayer(nextLayerName(), pixels);
        layers = [layer];
        activeLayerId = layer.id;
        resetHistory();
        renderLayers();
        syncLayerControls();
        renderCanvas();
        syncFormatUi(kind);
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
      renderCanvas();
      const rawPath = pathInput.value.trim();
      const format = formatFromPath(rawPath) ?? currentFormat;
      const dataUrl = encodeImage(format);
      if (!dataUrl) {
        setStatus(() => t("paint.encodeFailed"));
        return;
      }
      const pathResult = ctx.vfs.normalize(rawPath, "c:\\");
      const fileName = withImageExtension(
        fileNameFromPath(pathResult.ok ? pathResult.value : DEFAULT_PNG_PATH),
        format,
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
      const active = getActiveLayer();
      if (!active) {
        return;
      }
      // Keep the historic Clear semantics: the active layer becomes opaque
      // white. Lower layers still show through on this layer's transparency.
      active.data.fill(255);
      renderCanvas();
      renderLayers();
      syncLayerControls();
      pushHistory();
      setStatus(() => t("paint.cleared"));
    });

    const promptSaveAs = async (): Promise<void> => {
      const chosen = await ctx.dialogs.saveFile({
        title: t("paint.saveAsTitle"),
        message: t("paint.saveAsMessage"),
        startPath: pathInput.value,
        pathAria: t("paint.saveAsPathAria"),
        anchor: root,
        classPrefix: "paint",
      });
      if (chosen === null) {
        return;
      }
      const format = formatFromPath(chosen) ?? currentFormat;
      const writePath = withImageExtension(chosen, format).toUpperCase();
      const existing = await ctx.vfs.exists(writePath);
      if (existing.ok && existing.value) {
        const overwrite = await ctx.dialogs.confirm({
          title: t("paint.overwriteTitle"),
          message: t("paint.overwriteMessage", { path: writePath }),
          okLabel: t("paint.overwrite"),
          cancelLabel: t("common.cancel"),
          anchor: root,
          classPrefix: "paint",
        });
        if (!overwrite) {
          return;
        }
      }
      const saved = await writeImage(
        writePath,
        formatFromPath(writePath) ?? format,
      );
      if (saved) {
        pathInput.value = writePath;
        syncFormatUi(formatFromPath(writePath) ?? format);
      }
    };

    const promptOpen = async (): Promise<void> => {
      const chosen = await ctx.dialogs.openFile({
        title: t("paint.open"),
        startPath: pathInput.value,
        pathAria: t("paint.imagePathAria"),
        anchor: root,
        classPrefix: "paint",
      });
      if (chosen !== null) {
        await openPath(chosen);
      }
    };

    saveButton.addEventListener("click", () => {
      void saveFile();
    });
    saveAsButton.addEventListener("click", () => {
      void promptSaveAs();
    });
    openButton.addEventListener("click", () => {
      void promptOpen();
    });
    downloadButton.addEventListener("click", downloadFile);
    undoButton.addEventListener("click", undo);
    redoButton.addEventListener("click", redo);

    pathInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void promptOpen();
      }
    });

    root.addEventListener("keydown", (event) => {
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

    const initialLayer = createLayer(nextLayerName());
    layers = [initialLayer];
    activeLayerId = initialLayer.id;
    resetHistory();
    renderLayers();
    syncLayerControls();
    renderCanvas();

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
        formatLabel.textContent = t("paint.format");
        formatSelect.setAttribute("aria-label", t("paint.formatAria"));
        formatPngOption.textContent = t("paint.formatPng");
        formatJpegOption.textContent = t("paint.formatJpeg");
        qualityLabel.textContent = t("paint.quality");
        qualityInput.setAttribute("aria-label", t("paint.qualityAria"));
        canvas.setAttribute("aria-label", t("paint.canvasAria"));
        layerPanel.setAttribute("aria-label", t("paint.layersAria"));
        layersTitle.textContent = t("paint.layers");
        layerList.setAttribute("aria-label", t("paint.layerListAria"));
        addLayerButton.textContent = t("paint.layerAdd");
        duplicateLayerButton.textContent = t("paint.layerDuplicate");
        deleteLayerButton.textContent = t("paint.layerDelete");
        upLayerButton.textContent = t("paint.layerUp");
        downLayerButton.textContent = t("paint.layerDown");
        renameLayerButton.textContent = t("paint.layerRename");
        opacityLabel.textContent = t("paint.layerOpacity");
        opacitySlider.setAttribute("aria-label", t("paint.layerOpacityAria"));
        renderLayers();
        syncLayerControls();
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
