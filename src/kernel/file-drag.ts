/**
 * Drag-and-drop payload for moving a VFS path between applications.
 * File Manager writes it; Notepad and Paint read it to open the dropped file.
 */

export const DESKWEB_FILE_DRAG_TYPE = "application/x-deskweb-path";

interface DragTransfer {
  setData(format: string, data: string): void;
  getData(format: string): string;
  readonly types: readonly string[];
  dropEffect?: string;
  effectAllowed?: string;
}

export function setFileDragData(transfer: DragTransfer, path: string): void {
  transfer.effectAllowed = "copyMove";
  transfer.setData(DESKWEB_FILE_DRAG_TYPE, path);
  transfer.setData("text/plain", path);
}

export function hasFileDrag(transfer: DragTransfer | null): boolean {
  if (!transfer) {
    return false;
  }
  return Array.from(transfer.types).includes(DESKWEB_FILE_DRAG_TYPE);
}

export function readFileDragPath(transfer: DragTransfer | null): string | null {
  if (!transfer) {
    return null;
  }
  const value = transfer.getData(DESKWEB_FILE_DRAG_TYPE);
  return value.trim().length > 0 ? value : null;
}
