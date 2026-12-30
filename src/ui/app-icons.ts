/**
 * DeskWeb pixel-icon set. Every icon is drawn on a 16×16 grid with the
 * classic 16-colour palette and rendered as inline SVG at 16 or 32 px.
 * No external images, icon fonts, or network requests are involved.
 */

export type PixelRect = readonly [
  x: number,
  y: number,
  width: number,
  height: number,
  color: string,
];

const K = "#000000";
const W = "#ffffff";
const G = "#c0c0c0";
const D = "#808080";
const B = "#000080";
const LB = "#0000ff";
const C = "#008080";
const LC = "#00ffff";
const GN = "#008000";
const LG = "#00ff00";
const LR = "#ff0000";
const LM = "#ff00ff";
const BR = "#808000";
const Y = "#ffff00";

const r = (
  x: number,
  y: number,
  width: number,
  height: number,
  color: string,
): PixelRect => [x, y, width, height, color];

const FOLDER_BODY: readonly PixelRect[] = [
  r(2, 2, 6, 2, K),
  r(2, 4, 12, 10, K),
  r(3, 3, 5, 1, Y),
  r(3, 5, 10, 8, Y),
  r(3, 5, 10, 1, W),
  r(12, 6, 1, 7, BR),
  r(4, 12, 8, 1, BR),
];

function circle(outer: string, fill: string): PixelRect[] {
  return [
    r(6, 1, 4, 1, outer),
    r(4, 2, 2, 1, outer),
    r(10, 2, 2, 1, outer),
    r(3, 3, 1, 1, outer),
    r(12, 3, 1, 1, outer),
    r(2, 4, 1, 2, outer),
    r(13, 4, 1, 2, outer),
    r(1, 6, 1, 4, outer),
    r(14, 6, 1, 4, outer),
    r(2, 10, 1, 2, outer),
    r(13, 10, 1, 2, outer),
    r(3, 12, 1, 1, outer),
    r(12, 12, 1, 1, outer),
    r(4, 13, 2, 1, outer),
    r(10, 13, 2, 1, outer),
    r(6, 14, 4, 1, outer),
    r(6, 2, 4, 1, fill),
    r(4, 3, 8, 1, fill),
    r(3, 4, 10, 2, fill),
    r(2, 6, 12, 4, fill),
    r(3, 10, 10, 2, fill),
    r(4, 12, 8, 1, fill),
    r(6, 13, 4, 1, fill),
  ];
}

/** icon id → ordered pixel rectangles; later rectangles paint on top. */
export const PIXEL_ICONS: Readonly<Record<string, readonly PixelRect[]>> = {
  notepad: [
    r(3, 1, 9, 14, K),
    r(4, 2, 7, 12, W),
    r(10, 2, 1, 1, G),
    r(9, 3, 2, 1, G),
    r(5, 5, 5, 1, B),
    r(5, 7, 5, 1, D),
    r(5, 9, 4, 1, D),
    r(5, 11, 5, 1, D),
    r(5, 13, 3, 1, D),
    r(12, 9, 1, 1, LR),
    r(11, 10, 1, 1, Y),
    r(10, 11, 1, 1, Y),
    r(9, 12, 1, 1, Y),
    r(8, 13, 1, 1, Y),
    r(7, 14, 1, 1, K),
  ],
  calc: [
    r(3, 1, 10, 1, K),
    r(2, 2, 1, 12, K),
    r(13, 2, 1, 12, K),
    r(3, 14, 10, 1, K),
    r(3, 2, 10, 12, G),
    r(3, 2, 10, 1, W),
    r(3, 3, 1, 10, W),
    r(3, 13, 10, 1, D),
    r(12, 3, 1, 10, D),
    r(4, 3, 8, 3, K),
    r(5, 4, 2, 1, LG),
    r(8, 4, 2, 1, LG),
    r(11, 4, 1, 1, GN),
    r(4, 7, 2, 1, W),
    r(7, 7, 2, 1, W),
    r(10, 7, 2, 1, W),
    r(4, 9, 2, 1, W),
    r(7, 9, 2, 1, W),
    r(10, 9, 2, 1, W),
    r(4, 11, 2, 1, LR),
    r(7, 11, 2, 1, W),
    r(10, 11, 2, 1, B),
    r(4, 8, 2, 1, D),
    r(7, 8, 2, 1, D),
    r(10, 8, 2, 1, D),
    r(4, 10, 2, 1, D),
    r(7, 10, 2, 1, D),
    r(10, 10, 2, 1, D),
  ],
  fm: [r(6, 1, 5, 1, K), r(6, 2, 5, 2, W), r(7, 2, 3, 1, D), ...FOLDER_BODY],
  paint: [
    r(5, 2, 6, 1, K),
    r(3, 3, 2, 1, K),
    r(11, 3, 2, 1, K),
    r(4, 3, 8, 1, G),
    r(2, 4, 1, 6, K),
    r(13, 4, 1, 6, K),
    r(3, 4, 10, 6, G),
    r(3, 10, 2, 1, K),
    r(11, 10, 2, 1, K),
    r(5, 11, 6, 1, K),
    r(4, 10, 8, 1, G),
    r(4, 4, 2, 2, LR),
    r(7, 3, 2, 2, LB),
    r(10, 4, 2, 2, Y),
    r(4, 7, 2, 2, LG),
    r(10, 7, 2, 2, LM),
    r(7, 8, 2, 2, K),
    r(3, 5, 1, 3, D),
  ],
  terminal: [
    r(2, 2, 12, 9, K),
    r(3, 3, 10, 7, G),
    r(4, 4, 8, 5, K),
    r(5, 5, 1, 1, LG),
    r(6, 6, 1, 1, LG),
    r(5, 7, 1, 1, LG),
    r(7, 7, 2, 1, LG),
    r(9, 5, 2, 1, GN),
    r(7, 11, 2, 2, K),
    r(5, 13, 6, 1, K),
    r(6, 13, 4, 1, D),
    r(3, 3, 10, 1, W),
  ],
  settings: [
    r(6, 0, 4, 2, K),
    r(6, 14, 4, 2, K),
    r(0, 6, 2, 4, K),
    r(14, 6, 2, 4, K),
    r(3, 2, 2, 2, K),
    r(11, 2, 2, 2, K),
    r(3, 12, 2, 2, K),
    r(11, 12, 2, 2, K),
    ...circle(K, D),
    r(5, 4, 6, 1, G),
    r(4, 5, 8, 1, G),
    r(3, 6, 10, 1, G),
    r(3, 7, 10, 2, G),
    r(3, 9, 10, 1, G),
    r(4, 10, 8, 1, G),
    r(5, 11, 6, 1, G),
    r(5, 4, 2, 1, W),
    r(4, 5, 1, 2, W),
    r(11, 9, 1, 2, D),
    r(9, 11, 2, 1, D),
    r(6, 6, 4, 4, K),
    r(7, 7, 2, 2, LB),
  ],
  about: [
    ...circle(K, B),
    r(4, 3, 4, 1, LB),
    r(7, 4, 2, 2, W),
    r(7, 7, 2, 5, W),
    r(6, 11, 4, 1, W),
  ],
  taskmgr: [
    r(1, 2, 14, 12, K),
    r(2, 3, 12, 10, G),
    r(2, 3, 12, 2, B),
    r(3, 4, 2, 1, W),
    r(3, 6, 10, 5, K),
    r(4, 8, 1, 2, LG),
    r(6, 7, 1, 3, LG),
    r(8, 6, 1, 4, LG),
    r(10, 8, 1, 2, LG),
    r(12, 9, 1, 1, LG),
    r(2, 3, 12, 1, W),
    r(2, 13, 12, 1, D),
    r(13, 4, 1, 9, D),
  ],
  clock: [
    ...circle(K, W),
    r(7, 3, 2, 1, D),
    r(7, 12, 2, 1, D),
    r(3, 7, 1, 2, D),
    r(12, 7, 1, 2, D),
    r(8, 4, 1, 4, K),
    r(8, 8, 3, 1, K),
    r(7, 7, 2, 2, K),
    r(8, 7, 1, 1, LB),
    r(4, 2, 2, 1, BR),
    r(10, 2, 2, 1, BR),
  ],
  recycle: [
    r(6, 1, 4, 2, K),
    r(7, 2, 2, 1, G),
    r(2, 3, 12, 2, K),
    r(3, 4, 10, 1, D),
    r(3, 5, 10, 10, K),
    r(4, 6, 8, 8, G),
    r(4, 6, 8, 1, W),
    r(11, 6, 1, 8, D),
    r(6, 8, 3, 1, LG),
    r(8, 9, 2, 1, LG),
    r(5, 9, 1, 1, LG),
    r(6, 10, 3, 1, LG),
    r(8, 11, 2, 1, LG),
    r(5, 11, 1, 1, LG),
    r(6, 7, 1, 1, GN),
    r(9, 10, 1, 1, GN),
  ],
  search: [
    ...circle(K, LC),
    r(4, 3, 3, 1, W),
    r(3, 4, 1, 2, W),
    r(5, 5, 3, 3, LB),
    r(10, 9, 2, 2, K),
    r(10, 10, 1, 1, BR),
    r(12, 11, 2, 2, K),
    r(12, 12, 1, 1, BR),
    r(14, 13, 1, 2, K),
    r(13, 14, 1, 1, K),
  ],
  media: [
    r(2, 2, 12, 12, K),
    r(3, 3, 10, 10, W),
    r(4, 4, 8, 5, C),
    r(4, 4, 8, 1, LC),
    r(9, 4, 2, 2, Y),
    r(4, 10, 8, 3, GN),
    r(6, 9, 2, 1, GN),
    r(8, 8, 3, 2, GN),
    r(5, 10, 2, 1, LG),
    r(9, 8, 1, 1, LG),
    r(3, 13, 10, 1, D),
    r(13, 3, 1, 10, D),
    r(3, 3, 10, 1, W),
    r(3, 3, 1, 10, W),
  ],
  "group-main": [
    ...FOLDER_BODY,
    r(4, 6, 8, 6, K),
    r(5, 7, 6, 4, B),
    r(5, 7, 6, 1, LB),
    r(6, 9, 1, 1, W),
    r(8, 9, 1, 1, W),
    r(6, 10, 1, 1, LC),
    r(8, 10, 1, 1, LC),
  ],
  "group-accessories": [
    ...FOLDER_BODY,
    r(4, 6, 2, 2, LR),
    r(7, 6, 2, 2, LB),
    r(10, 7, 2, 2, Y),
    r(5, 9, 2, 2, LG),
    r(8, 10, 2, 2, LM),
  ],
  "group-games": [
    ...FOLDER_BODY,
    r(4, 7, 8, 4, K),
    r(5, 8, 6, 2, D),
    r(6, 8, 1, 1, Y),
    r(9, 8, 1, 1, LR),
    r(10, 2, 1, 1, K),
    r(9, 3, 3, 1, K),
  ],
};

const SVG_NS = "http://www.w3.org/2000/svg";

export function hasPixelIcon(iconId: string): boolean {
  return Object.prototype.hasOwnProperty.call(PIXEL_ICONS, iconId);
}

/** Render a pixel icon, or the supplied emoji/text when no id matches. */
export function createPixelIconElement(
  doc: Document,
  iconId: string,
  fallback: string,
  className: string,
  size: 16 | 32 = 16,
): HTMLElement {
  const wrapper = doc.createElement("span");
  wrapper.className = className;
  wrapper.dataset["iconId"] = iconId;
  const rects = PIXEL_ICONS[iconId];
  if (!rects) {
    wrapper.textContent = fallback;
    return wrapper;
  }
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.classList.add("pixel-icon");
  for (const [x, y, width, height, color] of rects) {
    const rect = doc.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", String(x));
    rect.setAttribute("y", String(y));
    rect.setAttribute("width", String(width));
    rect.setAttribute("height", String(height));
    rect.setAttribute("fill", color);
    svg.append(rect);
  }
  wrapper.append(svg);
  return wrapper;
}

/** App id → pixel icon, with the application emoji as fallback. */
export function createAppIconElement(
  doc: Document,
  appId: string,
  fallback: string,
  className: string,
  size: 16 | 32 = 16,
): HTMLElement {
  return createPixelIconElement(doc, appId, fallback, className, size);
}
