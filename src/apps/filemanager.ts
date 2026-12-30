import type { AppDefinition } from "../kernel/apps";
import { t } from "../i18n";
import { FILE_OPEN_EVENT } from "../kernel/bus";
import { fileExtension, resolveFileApp } from "../settings/store";
import { formatVfsError } from "../shell/format";
import type { DirEntry } from "../vfs";
import {
  decodeBase64,
  detectImageKind,
  encodeDataUrl,
  type ImageKind,
} from "../vfs/binary";
import {
  collectVfsArchive,
  createZip,
  importArchiveToVfs,
} from "../vfs/archive";
import { moveToRecycle } from "../vfs/recycle";
import { MAX_NAME_LENGTH, validateName } from "../vfs/types";
import {
  getFileClipboard,
  setFileClipboard,
  clearFileClipboard,
  subscribeFileClipboard,
  type FileClipboardEntry,
} from "../kernel/file-clipboard";
import { setFileDragData } from "../kernel/file-drag";
import {
  chooseHostFolder,
  clearHostFolderMount,
  getHostPermission,
  hostFolderPath,
  listHostDirectory,
  loadHostFolderMount,
  readHostFile,
  supportsHostFolders,
  writeHostFile,
  type HostEntry,
  type HostFolderMount,
  type HostMountMode,
  type HostPermission,
} from "../vfs/host-folder";
import {
  listAllFileVersions,
  listFileVersions,
  restoreFileVersion,
  type FileVersion,
} from "../vfs/history";

const PREVIEW_IMAGE_PATTERN = /\.(png|jpe?g|gif|webp)$/i;
const IMAGE_PREVIEW_MIME: Readonly<Record<ImageKind, string>> = {
  png: "image/png",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

interface TreeFolder {
  path: string;
  name: string;
  depth: number;
}

interface FileMenuAction {
  label: string;
  action: () => void;
  disabled?: boolean;
}

interface FileRefreshOptions {
  selectName?: string;
  status?: () => string;
}

const ROOT_PATH = "c:\\";
function pathSegments(path: string): string[] {
  return path
    .replace(/^c:\\/i, "")
    .split("\\")
    .filter((part) => part.length > 0);
}

function parentPath(path: string): string {
  if (path === ROOT_PATH) {
    return ROOT_PATH;
  }
  const parts = pathSegments(path);
  parts.pop();
  return parts.length === 0 ? ROOT_PATH : `c:\\${parts.join("\\")}`;
}

function childPath(parent: string, name: string): string {
  return parent.endsWith("\\") ? `${parent}${name}` : `${parent}\\${name}`;
}

function baseName(path: string): string {
  const parts = pathSegments(path);
  return parts.length === 0 ? ROOT_PATH : (parts[parts.length - 1] ?? "");
}

function isAbsolutePath(value: string): boolean {
  return /^[cC]:\\/.test(value);
}

/** Make a host file name safe for the VFS (allowed charset, max length). */
export function sanitizeImportName(rawName: string): string {
  let name = rawName.replace(/[^A-Za-z0-9_.\- ]+/g, "_").trim();
  name = name.replace(/[. ]+$/g, "");
  if (name.length === 0 || name === "." || name === "..") {
    name = "imported";
  }
  if (name.length > MAX_NAME_LENGTH) {
    const dot = name.lastIndexOf(".");
    const extension = dot > 0 ? name.slice(dot) : "";
    name =
      extension.length > 0 && extension.length < MAX_NAME_LENGTH
        ? name.slice(0, MAX_NAME_LENGTH - extension.length) + extension
        : name.slice(0, MAX_NAME_LENGTH);
  }
  return name;
}

async function readHostFileBytes(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

/** File Manager: folder tree, directory listing, file preview and mutations. */
export const fileManagerApp: AppDefinition = {
  id: "fm",
  get title() {
    return t("app.fm.title");
  },
  icon: "📁",
  defaultSize: { w: 680, h: 460 },
  minSize: { w: 480, h: 320 },
  resizable: true,
  singleton: true,
  create(ctx) {
    const root = document.createElement("div");
    root.className = "app-root app-fm";
    root.tabIndex = -1;

    const toolbar = document.createElement("div");
    toolbar.className = "fm-toolbar";

    const navigationRow = document.createElement("div");
    navigationRow.className = "fm-toolbar-row";

    const upButton = document.createElement("button");
    upButton.type = "button";
    upButton.className = "app-button fm-up";
    upButton.textContent = t("fm.up");

    const refreshButton = document.createElement("button");
    refreshButton.type = "button";
    refreshButton.className = "app-button fm-refresh";
    refreshButton.textContent = t("fm.refresh");

    const addressInput = document.createElement("input");
    addressInput.className = "fm-address";
    addressInput.type = "text";
    addressInput.spellcheck = false;
    addressInput.placeholder = "C:\\";
    addressInput.setAttribute("aria-label", t("fm.currentPath"));

    navigationRow.append(upButton, refreshButton, addressInput);

    const pathLabel = document.createElement("div");
    pathLabel.className = "fm-crumbs fm-path";
    pathLabel.setAttribute("aria-label", t("fm.breadcrumbs"));

    const actionRow = document.createElement("div");
    actionRow.className = "fm-toolbar-row";

    const nameInput = document.createElement("input");
    nameInput.className = "fm-name-input";
    nameInput.type = "text";
    nameInput.placeholder = t("fm.newItemPlaceholder");
    nameInput.spellcheck = false;
    nameInput.setAttribute("aria-label", t("fm.newItemAria"));

    const newFileButton = document.createElement("button");
    newFileButton.type = "button";
    newFileButton.className = "app-button fm-new-file";
    newFileButton.textContent = t("fm.newFile");

    const mkdirButton = document.createElement("button");
    mkdirButton.type = "button";
    mkdirButton.className = "app-button fm-mkdir";
    mkdirButton.textContent = t("fm.newFolder");

    const renameButton = document.createElement("button");
    renameButton.type = "button";
    renameButton.className = "app-button fm-rename";
    renameButton.textContent = t("fm.rename");

    const copyButton = document.createElement("button");
    copyButton.type = "button";
    copyButton.className = "app-button fm-copy";
    copyButton.textContent = t("fm.copy");

    const cutButton = document.createElement("button");
    cutButton.type = "button";
    cutButton.className = "app-button fm-cut";
    cutButton.textContent = t("fm.cut");

    const pasteButton = document.createElement("button");
    pasteButton.type = "button";
    pasteButton.className = "app-button fm-paste";
    pasteButton.textContent = t("fm.paste");
    pasteButton.disabled = true;

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "app-button fm-delete";
    deleteButton.textContent = t("fm.delete");

    const importButton = document.createElement("button");
    importButton.type = "button";
    importButton.className = "app-button fm-import";
    importButton.textContent = t("fm.import");

    const importInput = document.createElement("input");
    importInput.type = "file";
    importInput.multiple = true;
    importInput.className = "fm-import-input";
    importInput.hidden = true;
    importInput.setAttribute("aria-label", t("fm.import"));

    const exportButton = document.createElement("button");
    exportButton.type = "button";
    exportButton.className = "app-button fm-export";
    exportButton.disabled = true;
    exportButton.textContent = t("fm.exportZip");

    const archiveImportButton = document.createElement("button");
    archiveImportButton.type = "button";
    archiveImportButton.className = "app-button fm-archive-import";
    archiveImportButton.textContent = t("fm.importArchive");

    const historyButton = document.createElement("button");
    historyButton.type = "button";
    historyButton.className = "app-button fm-history";
    historyButton.textContent = t("fm.history");

    const archiveInput = document.createElement("input");
    archiveInput.type = "file";
    archiveInput.accept = ".zip,.tar,application/zip,application/x-tar";
    archiveInput.className = "fm-archive-input";
    archiveInput.hidden = true;
    archiveInput.setAttribute("aria-label", t("fm.importArchive"));

    actionRow.append(
      nameInput,
      newFileButton,
      mkdirButton,
      renameButton,
      copyButton,
      cutButton,
      pasteButton,
      deleteButton,
      importButton,
      exportButton,
      archiveImportButton,
      historyButton,
    );
    toolbar.append(
      navigationRow,
      pathLabel,
      actionRow,
      importInput,
      archiveInput,
    );

    const hostPanel = document.createElement("div");
    hostPanel.className = "fm-host";

    const hostControls = document.createElement("div");
    hostControls.className = "fm-toolbar-row fm-host-controls";

    const hostModeLabel = document.createElement("label");
    hostModeLabel.className = "fm-host-mode-label";
    const hostModeText = document.createElement("span");
    const hostModeSelect = document.createElement("select");
    hostModeSelect.className = "fm-host-mode";
    for (const mode of ["read", "readwrite"] as const) {
      const option = document.createElement("option");
      option.value = mode;
      hostModeSelect.append(option);
    }
    hostModeLabel.append(hostModeText, hostModeSelect);

    const hostMountButton = document.createElement("button");
    hostMountButton.type = "button";
    hostMountButton.className = "app-button fm-host-mount";

    const hostAccessButton = document.createElement("button");
    hostAccessButton.type = "button";
    hostAccessButton.className = "app-button fm-host-access";
    hostAccessButton.hidden = true;

    const hostUnmountButton = document.createElement("button");
    hostUnmountButton.type = "button";
    hostUnmountButton.className = "app-button fm-host-unmount";
    hostUnmountButton.hidden = true;

    hostControls.append(
      hostModeLabel,
      hostMountButton,
      hostAccessButton,
      hostUnmountButton,
    );

    const hostPath = document.createElement("div");
    hostPath.className = "fm-host-path";
    const hostStatus = document.createElement("div");
    hostStatus.className = "fm-host-status";
    hostStatus.setAttribute("role", "status");

    const hostBrowser = document.createElement("div");
    hostBrowser.className = "fm-host-browser";
    hostBrowser.hidden = true;
    const hostBrowserRow = document.createElement("div");
    hostBrowserRow.className = "fm-toolbar-row";
    const hostUpButton = document.createElement("button");
    hostUpButton.type = "button";
    hostUpButton.className = "app-button fm-host-up";
    const hostUploadButton = document.createElement("button");
    hostUploadButton.type = "button";
    hostUploadButton.className = "app-button fm-host-upload";
    const hostUploadInput = document.createElement("input");
    hostUploadInput.type = "file";
    hostUploadInput.multiple = true;
    hostUploadInput.className = "fm-host-upload-input";
    hostUploadInput.hidden = true;
    hostBrowserRow.append(hostUpButton, hostUploadButton, hostUploadInput);
    const hostList = document.createElement("div");
    hostList.className = "fm-host-list";
    const hostPreview = document.createElement("div");
    hostPreview.className = "fm-host-preview";
    hostPreview.hidden = true;
    hostBrowser.append(hostBrowserRow, hostList, hostPreview);
    hostPanel.append(hostControls, hostPath, hostStatus, hostBrowser);
    toolbar.append(hostPanel);

    const body = document.createElement("div");
    body.className = "fm-body";

    const tree = document.createElement("div");
    tree.className = "fm-tree";
    tree.setAttribute("role", "tree");
    tree.setAttribute("aria-label", t("fm.folders"));

    const content = document.createElement("div");
    content.className = "fm-content";

    const list = document.createElement("div");
    list.className = "fm-list";

    const preview = document.createElement("div");
    preview.className = "fm-preview";

    content.append(list, preview);
    body.append(tree, content);

    const status = document.createElement("div");
    status.className = "fm-status";
    status.textContent = t("fm.ready");

    const transferPanel = document.createElement("div");
    transferPanel.className = "fm-transfer";
    transferPanel.hidden = true;
    const transferText = document.createElement("div");
    transferText.className = "fm-transfer-text";
    transferText.setAttribute("role", "status");
    transferText.setAttribute("aria-live", "polite");
    const transferCancel = document.createElement("button");
    transferCancel.type = "button";
    transferCancel.className = "app-button fm-transfer-cancel";
    transferPanel.append(transferText, transferCancel);

    const menu = document.createElement("div");
    menu.className = "fm-menu";
    menu.setAttribute("role", "menu");
    menu.hidden = true;

    const dialogOverlay = document.createElement("div");
    dialogOverlay.className = "fm-dialog-overlay";
    dialogOverlay.hidden = true;

    const dialogBox = document.createElement("div");
    dialogBox.className = "fm-dialog";
    dialogBox.setAttribute("role", "dialog");
    dialogBox.setAttribute("aria-modal", "true");

    const dialogTitle = document.createElement("div");
    dialogTitle.className = "fm-dialog-title";

    const dialogMessage = document.createElement("div");
    dialogMessage.className = "fm-dialog-message";

    const dialogInput = document.createElement("input");
    dialogInput.className = "fm-dialog-input";
    dialogInput.type = "text";
    dialogInput.spellcheck = false;

    const dialogAppSelect = document.createElement("select");
    dialogAppSelect.className = "fm-dialog-app";
    dialogAppSelect.hidden = true;
    dialogAppSelect.setAttribute("aria-label", t("fm.openWith"));
    const nonHandlerApps = new Set([
      "about",
      "calc",
      "clock",
      "fm",
      "recycle",
      "settings",
      "taskmgr",
      "terminal",
    ]);
    for (const definition of ctx.apps.list()) {
      if (nonHandlerApps.has(definition.id)) {
        continue;
      }
      const option = document.createElement("option");
      option.value = definition.id;
      option.textContent = definition.title;
      dialogAppSelect.append(option);
    }

    const dialogRememberLabel = document.createElement("label");
    dialogRememberLabel.className = "fm-dialog-remember";
    dialogRememberLabel.hidden = true;
    const dialogRemember = document.createElement("input");
    dialogRemember.type = "checkbox";
    dialogRemember.className = "fm-dialog-remember-check";
    const dialogRememberText = document.createElement("span");
    dialogRememberLabel.append(dialogRemember, dialogRememberText);

    const dialogError = document.createElement("div");
    dialogError.className = "fm-dialog-error";

    const dialogActions = document.createElement("div");
    dialogActions.className = "fm-dialog-actions";

    const dialogOk = document.createElement("button");
    dialogOk.type = "button";
    dialogOk.className = "app-button fm-dialog-ok";
    dialogOk.textContent = t("fm.ok");

    const dialogCancel = document.createElement("button");
    dialogCancel.type = "button";
    dialogCancel.className = "app-button fm-dialog-cancel";
    dialogCancel.textContent = t("common.cancel");

    dialogActions.append(dialogOk, dialogCancel);
    dialogBox.append(
      dialogTitle,
      dialogMessage,
      dialogInput,
      dialogAppSelect,
      dialogRememberLabel,
      dialogError,
      dialogActions,
    );
    dialogOverlay.append(dialogBox);

    const historyOverlay = document.createElement("div");
    historyOverlay.className = "fm-history-overlay";
    historyOverlay.hidden = true;
    const historyBox = document.createElement("div");
    historyBox.className = "fm-history-dialog";
    historyBox.setAttribute("role", "dialog");
    historyBox.setAttribute("aria-modal", "true");
    historyBox.setAttribute("aria-labelledby", "fm-history-title");
    const historyTitle = document.createElement("div");
    historyTitle.className = "fm-dialog-title";
    historyTitle.id = "fm-history-title";
    const historySummary = document.createElement("div");
    historySummary.className = "fm-dialog-message fm-history-summary";
    const historyList = document.createElement("div");
    historyList.className = "fm-history-list";
    const historyPreview = document.createElement("div");
    historyPreview.className = "fm-history-preview";
    historyPreview.hidden = true;
    const historyActions = document.createElement("div");
    historyActions.className = "fm-dialog-actions";
    const historyClose = document.createElement("button");
    historyClose.type = "button";
    historyClose.className = "app-button fm-history-close";
    historyClose.textContent = t("fm.history.close");
    historyActions.append(historyClose);
    historyBox.append(
      historyTitle,
      historySummary,
      historyList,
      historyPreview,
      historyActions,
    );
    historyOverlay.append(historyBox);

    root.append(
      toolbar,
      body,
      transferPanel,
      status,
      menu,
      dialogOverlay,
      historyOverlay,
    );

    let currentPath = ROOT_PATH;
    let entries: DirEntry[] = [];
    let selected: DirEntry | null = null;
    let selectedRow: HTMLButtonElement | null = null;
    let clipboard: FileClipboardEntry | null = getFileClipboard();
    let previewGeneration = 0;
    let previewLabel: (() => string) | null = null;
    let previewObjectUrl: string | null = null;
    let hostMount: HostFolderMount | null = null;
    let hostAccess: HostPermission = "prompt";
    let hostSegments: string[] = [];
    let hostEntries: HostEntry[] = [];
    let hostPreviewUrl: string | null = null;
    let hostMessage: (() => string) | null = null;
    let historyScope: string | null = null;
    let historyRecords: FileVersion[] = [];
    let historyPreviewUrl: string | null = null;
    let historyError: string | null = null;
    let transferController: AbortController | null = null;
    let transferState: {
      name: string;
      completed: number;
      total: number;
    } | null = null;

    let dragging: { entry: DirEntry; path: string } | null = null;
    let dropTarget: HTMLElement | null = null;

    let dialogKind: "rename" | "delete" | "openWith" | null = null;
    let dialogTarget: DirEntry | null = null;
    let dialogBusy = false;
    let renderStatus: () => string = () => t("fm.ready");

    const setStatus = (render: () => string): void => {
      renderStatus = render;
      status.textContent = render();
    };

    const setClipboard = (item: FileClipboardEntry | null): void => {
      clipboard = item;
      if (item) {
        setFileClipboard(item);
      } else {
        clearFileClipboard();
      }
      pasteButton.disabled = item === null;
    };
    const unsubscribeFileClipboard = subscribeFileClipboard((item) => {
      clipboard = item;
      pasteButton.disabled = item === null;
    });
    pasteButton.disabled = clipboard === null;

    const resolveEntry = (entry: DirEntry): string => {
      const normalized = ctx.vfs.normalize(entry.name, currentPath);
      return normalized.ok
        ? normalized.value
        : childPath(currentPath, entry.name);
    };

    const syncAddress = (): void => {
      addressInput.value = currentPath.toUpperCase();
    };

    const releasePreviewUrl = (): void => {
      if (
        previewObjectUrl !== null &&
        typeof URL !== "undefined" &&
        typeof URL.revokeObjectURL === "function"
      ) {
        URL.revokeObjectURL(previewObjectUrl);
      }
      previewObjectUrl = null;
    };

    const clearPreview = (): void => {
      previewGeneration += 1;
      previewLabel = null;
      releasePreviewUrl();
      preview.replaceChildren();
    };

    const showPreview = async (entry: DirEntry): Promise<void> => {
      const generation = (previewGeneration += 1);
      releasePreviewUrl();
      if (entry.type === "dir") {
        previewLabel = () => t("fm.directory");
        preview.textContent = previewLabel();
        return;
      }
      if (entry.type === "file" && PREVIEW_IMAGE_PATTERN.test(entry.name)) {
        previewLabel = () => t("fm.loadingImage");
        preview.textContent = previewLabel();
        const contentResult = await ctx.vfs.readBlob(resolveEntry(entry));
        if (generation !== previewGeneration) {
          return;
        }
        if (!contentResult.ok) {
          previewLabel = () => formatVfsError(contentResult.error);
          preview.textContent = previewLabel();
          return;
        }
        const bytes = new Uint8Array(await contentResult.value.arrayBuffer());
        const kind = detectImageKind(bytes);
        if (!kind) {
          previewLabel = () => t("fm.invalidImage");
          preview.textContent = previewLabel();
          return;
        }
        releasePreviewUrl();
        const canUseObjectUrl =
          typeof URL !== "undefined" &&
          typeof URL.createObjectURL === "function";
        const source = canUseObjectUrl
          ? URL.createObjectURL(contentResult.value)
          : encodeDataUrl(bytes, IMAGE_PREVIEW_MIME[kind]);
        if (canUseObjectUrl) {
          previewObjectUrl = source;
        }
        const image = document.createElement("img");
        image.className = "fm-preview-image";
        image.alt = entry.name;
        image.src = source;
        image.addEventListener("load", () => {
          if (previewObjectUrl === source) {
            releasePreviewUrl();
          }
        });
        image.addEventListener("error", () => {
          if (generation !== previewGeneration) {
            return;
          }
          preview.replaceChildren();
          releasePreviewUrl();
          previewLabel = () => t("fm.invalidImage");
          preview.textContent = previewLabel();
        });
        previewLabel = null;
        preview.replaceChildren(image);
        return;
      }
      const contentResult = await ctx.vfs.readFile(resolveEntry(entry));
      if (generation !== previewGeneration) {
        return;
      }
      previewLabel = null;
      preview.textContent = contentResult.ok
        ? contentResult.value
        : formatVfsError(contentResult.error);
    };

    const clearSelection = (): void => {
      selectedRow?.classList.remove("fm-entry-selected");
      selectedRow = null;
      selected = null;
      exportButton.disabled = true;
    };

    const selectEntry = (entry: DirEntry, row: HTMLButtonElement): void => {
      if (selectedRow !== row) {
        selectedRow?.classList.remove("fm-entry-selected");
        selectedRow = row;
      }
      row.classList.add("fm-entry-selected");
      selected = entry;
      exportButton.disabled = false;
      void showPreview(entry);
    };

    const selectByName = (name: string): void => {
      const target = entries.find(
        (entry) => entry.name.toLowerCase() === name.toLowerCase(),
      );
      if (!target) {
        return;
      }
      const rows = list.querySelectorAll<HTMLButtonElement>(".fm-entry");
      const row = Array.from(rows).find(
        (candidate) =>
          candidate.dataset["name"]?.toLowerCase() === name.toLowerCase(),
      );
      if (row) {
        selectEntry(target, row);
      }
    };

    const renderPath = (): void => {
      pathLabel.replaceChildren();
      const addCrumb = (label: string, path: string): void => {
        const crumb = document.createElement("button");
        crumb.type = "button";
        crumb.className = "fm-crumb";
        crumb.dataset["path"] = path;
        crumb.textContent = label.toUpperCase();
        crumb.addEventListener("click", () => {
          void navigate(path);
        });
        pathLabel.append(crumb);
      };
      const addSeparator = (): void => {
        const separator = document.createElement("span");
        separator.className = "fm-crumb-sep";
        separator.setAttribute("aria-hidden", "true");
        separator.textContent = "\\";
        pathLabel.append(separator);
      };

      const segments = pathSegments(currentPath);
      if (segments.length === 0) {
        addCrumb("C:\\", ROOT_PATH);
        return;
      }
      addCrumb("C:", ROOT_PATH);
      let accumulated = ROOT_PATH;
      for (const segment of segments) {
        addSeparator();
        accumulated = childPath(accumulated, segment);
        addCrumb(segment, accumulated);
      }
    };

    const openEntry = (entry: DirEntry): void => {
      if (entry.type === "dir") {
        void navigate(resolveEntry(entry));
        return;
      }
      ctx.bus.emit(FILE_OPEN_EVENT, { path: resolveEntry(entry) });
    };

    const collectFolders = async (
      path: string,
      depth: number,
      output: TreeFolder[],
    ): Promise<void> => {
      const result = await ctx.vfs.ls(path);
      if (!result.ok) {
        return;
      }
      for (const entry of result.value) {
        if (entry.type !== "dir") {
          continue;
        }
        const normalized = ctx.vfs.normalize(entry.name, path);
        if (!normalized.ok) {
          continue;
        }
        output.push({
          path: normalized.value,
          name: entry.name,
          depth,
        });
        await collectFolders(normalized.value, depth + 1, output);
      }
    };

    const clearDropHighlight = (): void => {
      dropTarget?.classList.remove("fm-drop-target");
      dropTarget = null;
    };

    const markDropTarget = (event: DragEvent, element: HTMLElement): void => {
      if (!dragging) {
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "move";
      }
      if (dropTarget !== element) {
        clearDropHighlight();
        element.classList.add("fm-drop-target");
        dropTarget = element;
      }
    };

    const dropOnFolder = (event: DragEvent, targetPath: string): void => {
      event.preventDefault();
      const item = dragging;
      dragging = null;
      clearDropHighlight();
      if (!item) {
        return;
      }
      const destination = childPath(targetPath, item.entry.name);
      const normalized = ctx.vfs.normalize(destination, currentPath);
      if (!normalized.ok) {
        setStatus(() => formatVfsError(normalized.error));
        return;
      }
      if (normalized.value === item.path) {
        setStatus(() => t("fm.status.sameFolder"));
        return;
      }
      void (async () => {
        const result = await ctx.vfs.move(item.path, destination);
        if (!result.ok) {
          setStatus(() => formatVfsError(result.error));
          return;
        }
        const statusRender = () =>
          t("fm.status.moved", {
            name: item.entry.name,
            path: targetPath.toUpperCase(),
          });
        setStatus(statusRender);
        await refresh({ status: statusRender });
      })();
    };

    const beginDrag = (
      event: DragEvent,
      entry: DirEntry,
      path: string,
    ): void => {
      dragging = { entry, path };
      clearDropHighlight();
      const transfer = event.dataTransfer;
      if (transfer) {
        setFileDragData(transfer, path);
      }
    };

    const endDrag = (): void => {
      const cancelled = dragging !== null;
      dragging = null;
      clearDropHighlight();
      if (cancelled) {
        setStatus(() => t("fm.status.moveCancelled"));
      }
    };

    const renderTree = async (): Promise<void> => {
      const folders: TreeFolder[] = [];
      await collectFolders(ROOT_PATH, 1, folders);
      tree.replaceChildren();

      const addNode = (label: string, path: string, depth: number): void => {
        const node = document.createElement("button");
        node.type = "button";
        node.className = "fm-tree-node";
        node.dataset["path"] = path;
        node.style.paddingLeft = `${8 + depth * 12}px`;
        node.textContent = `📁 ${label}`;
        if (path === currentPath) {
          node.classList.add("fm-tree-current");
        }
        node.addEventListener("click", () => {
          void navigate(path);
        });
        node.addEventListener("dragover", (event) => {
          markDropTarget(event, node);
        });
        node.addEventListener("drop", (event) => {
          dropOnFolder(event, path);
        });
        tree.append(node);
      };

      addNode("C:\\", ROOT_PATH, 0);
      for (const folder of folders) {
        addNode(folder.name, folder.path, folder.depth);
      }
    };

    const renderList = (): void => {
      list.replaceChildren();
      for (const entry of entries) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "fm-entry";
        row.dataset["name"] = entry.name;
        row.draggable = true;
        if (entry.type === "dir") {
          row.classList.add("fm-entry-dir");
        }

        const name = document.createElement("span");
        name.className = "fm-entry-name";
        name.textContent = `${entry.type === "dir" ? "📁" : "📄"} ${entry.name}`;

        const size = document.createElement("span");
        size.className = "fm-entry-size";
        size.textContent = entry.type === "dir" ? "<DIR>" : `${entry.size}`;

        row.append(name, size);
        row.addEventListener("click", () => {
          selectEntry(entry, row);
        });
        row.addEventListener("dblclick", () => {
          openEntry(entry);
        });
        row.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          event.stopPropagation();
          selectEntry(entry, row);
          showEntryMenu(entry, event.clientX, event.clientY);
        });
        row.addEventListener("dragstart", (event) => {
          beginDrag(event, entry, resolveEntry(entry));
        });
        row.addEventListener("dragend", () => {
          endDrag();
        });
        if (entry.type === "dir") {
          row.addEventListener("dragover", (event) => {
            markDropTarget(event, row);
          });
          row.addEventListener("drop", (event) => {
            dropOnFolder(event, resolveEntry(entry));
          });
        }
        list.append(row);
      }
    };

    const refresh = async (options: FileRefreshOptions = {}): Promise<void> => {
      renderPath();
      syncAddress();
      upButton.disabled = currentPath === ROOT_PATH;
      clearSelection();
      clearPreview();
      closeMenu();

      const result = await ctx.vfs.ls(currentPath);
      if (!result.ok) {
        entries = [];
        setStatus(() => formatVfsError(result.error));
      } else {
        entries = result.value;
        setStatus(
          options.status ??
            (() =>
              t("fm.status.itemCount", {
                count: entries.length,
                path: currentPath.toUpperCase(),
              })),
        );
      }
      renderList();
      if (options.selectName !== undefined) {
        selectByName(options.selectName);
      }
      await renderTree();
    };

    const navigate = async (path: string): Promise<void> => {
      const normalized = ctx.vfs.normalize(path, currentPath);
      if (!normalized.ok) {
        setStatus(() => formatVfsError(normalized.error));
        syncAddress();
        return;
      }
      const stat = await ctx.vfs.stat(normalized.value);
      if (!stat.ok) {
        setStatus(() => formatVfsError(stat.error));
        syncAddress();
        return;
      }
      if (stat.value.type !== "dir") {
        setStatus(() =>
          t("fm.status.notDirectory", { path: normalized.value }),
        );
        syncAddress();
        return;
      }
      currentPath = normalized.value;
      await refresh();
    };

    const releaseHostPreview = (): void => {
      if (
        hostPreviewUrl !== null &&
        typeof URL !== "undefined" &&
        typeof URL.revokeObjectURL === "function"
      ) {
        URL.revokeObjectURL(hostPreviewUrl);
      }
      hostPreviewUrl = null;
      hostPreview.replaceChildren();
      hostPreview.hidden = true;
    };

    const renderHostList = (): void => {
      hostList.replaceChildren();
      hostList.setAttribute("aria-label", t("fm.host.files"));
      if (hostMount === null || hostAccess !== "granted") {
        return;
      }
      if (hostEntries.length === 0) {
        const empty = document.createElement("div");
        empty.className = "fm-host-empty";
        empty.textContent = t("fm.host.empty");
        hostList.append(empty);
        return;
      }
      for (const entry of hostEntries) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "fm-host-entry";
        row.dataset["name"] = entry.name;
        row.dataset["kind"] = entry.kind;
        row.textContent = `${entry.kind === "dir" ? "📁" : "📄"} ${entry.name}`;
        row.addEventListener("click", () => {
          if (entry.kind === "dir") {
            hostSegments.push(entry.name);
            releaseHostPreview();
            void refreshHost();
          } else {
            void showHostFile(entry.name);
          }
        });
        hostList.append(row);
      }
    };

    const renderHostUi = (): void => {
      const supported = supportsHostFolders();
      hostModeText.textContent = t("fm.host.mode");
      hostModeSelect.setAttribute("aria-label", t("fm.host.modeAria"));
      hostModeSelect.options[0].textContent = t("fm.host.mode.read");
      hostModeSelect.options[1].textContent = t("fm.host.mode.readwrite");
      hostModeSelect.disabled = !supported || hostMount !== null;
      hostMountButton.disabled = !supported;
      hostMountButton.textContent = t(
        hostMount === null ? "fm.host.mount" : "fm.host.change",
      );
      hostUnmountButton.hidden = hostMount === null;
      hostUnmountButton.disabled = !supported;
      hostUnmountButton.textContent = t("fm.host.unmount");
      hostAccessButton.hidden =
        hostMount === null || hostAccess === "granted" || !supported;
      hostAccessButton.textContent = t("fm.host.grant");
      hostUpButton.textContent = t("fm.up");
      hostUpButton.disabled = hostSegments.length === 0;
      hostUploadButton.textContent = t("fm.host.upload");
      hostUploadButton.hidden =
        hostMount === null ||
        hostAccess !== "granted" ||
        hostMount.mode !== "readwrite";
      hostUploadInput.setAttribute("aria-label", t("fm.host.upload"));
      if (!supported) {
        hostPath.textContent = t("fm.host.path.none");
        hostStatus.textContent = t("fm.host.unsupported");
        hostBrowser.hidden = true;
        return;
      }
      if (hostMount === null) {
        hostPath.textContent = t("fm.host.path.none");
        hostStatus.textContent = hostMessage
          ? hostMessage()
          : t("fm.host.hint");
        hostBrowser.hidden = true;
        return;
      }
      hostModeSelect.value = hostMount.mode;
      hostPath.textContent = t("fm.host.path", {
        path: hostFolderPath(hostMount.name, hostSegments),
      });
      hostBrowser.hidden = hostAccess !== "granted";
      if (hostAccess !== "granted") {
        hostStatus.textContent =
          hostAccess === "denied"
            ? t("fm.host.denied")
            : t("fm.host.needAccess");
        return;
      }
      hostStatus.textContent = hostMessage
        ? hostMessage()
        : t("fm.host.items", { count: hostEntries.length });
    };

    const refreshHost = async (
      message: (() => string) | null = null,
    ): Promise<void> => {
      if (hostMount === null || hostAccess !== "granted") {
        hostEntries = [];
        hostMessage = null;
        releaseHostPreview();
        renderHostList();
        renderHostUi();
        return;
      }
      const result = await listHostDirectory(hostMount, hostSegments);
      releaseHostPreview();
      if (!result.ok) {
        hostEntries = [];
        hostMessage = () =>
          t("fm.host.readFailed", { message: result.error.message });
        renderHostList();
        renderHostUi();
        return;
      }
      hostEntries = result.value;
      hostMessage = message;
      renderHostList();
      renderHostUi();
    };

    const showHostFile = async (name: string): Promise<void> => {
      if (hostMount === null) {
        return;
      }
      const result = await readHostFile(hostMount, hostSegments, name);
      releaseHostPreview();
      if (!result.ok) {
        hostPreview.textContent = t("fm.host.readFailed", {
          message: result.error.message,
        });
        hostPreview.hidden = false;
        return;
      }
      try {
        const bytes = new Uint8Array(await result.value.blob.arrayBuffer());
        const kind = detectImageKind(bytes);
        if (kind && typeof URL.createObjectURL === "function") {
          hostPreviewUrl = URL.createObjectURL(result.value.blob);
          const image = document.createElement("img");
          image.className = "fm-preview-image";
          image.alt = name;
          image.src = hostPreviewUrl;
          hostPreview.replaceChildren(image);
        } else {
          const previewLimit = 64 * 1024;
          const text = new TextDecoder().decode(
            bytes.subarray(0, previewLimit),
          );
          hostPreview.textContent =
            bytes.byteLength > previewLimit ? `${text}\n…` : text;
        }
      } catch (error) {
        hostPreview.textContent = t("fm.host.readFailed", {
          message: error instanceof Error ? error.message : String(error),
        });
      }
      hostPreview.hidden = false;
    };

    const uniqueHostName = (rawName: string, existing: Set<string>): string => {
      const safe = sanitizeImportName(rawName);
      if (!existing.has(safe.toLowerCase())) {
        return safe;
      }
      const dot = safe.lastIndexOf(".");
      const extension = dot > 0 ? safe.slice(dot) : "";
      const base = extension ? safe.slice(0, dot) : safe;
      for (let index = 1; index < 1000; index += 1) {
        const suffix = `-${index}`;
        const candidate = `${base.slice(0, Math.max(1, MAX_NAME_LENGTH - extension.length - suffix.length))}${suffix}${extension}`;
        if (!existing.has(candidate.toLowerCase())) {
          return candidate;
        }
      }
      return `${base.slice(0, 48)}-${Date.now()}${extension}`.slice(
        0,
        MAX_NAME_LENGTH,
      );
    };

    const uploadHostFiles = async (files: File[]): Promise<void> => {
      if (
        hostMount === null ||
        hostMount.mode !== "readwrite" ||
        hostAccess !== "granted"
      ) {
        return;
      }
      const existing = new Set(
        hostEntries.map((entry) => entry.name.toLowerCase()),
      );
      let uploaded = 0;
      for (const file of files) {
        const name = uniqueHostName(file.name, existing);
        const result = await writeHostFile(
          hostMount,
          hostSegments,
          name,
          file,
          { overwrite: false },
        );
        if (result.ok) {
          uploaded += 1;
          existing.add(name.toLowerCase());
        }
      }
      await refreshHost(
        uploaded > 0
          ? () => t("fm.host.uploaded", { count: uploaded })
          : () => t("fm.host.uploadFailed"),
      );
    };

    const initHost = async (): Promise<void> => {
      renderHostUi();
      if (!supportsHostFolders()) {
        return;
      }
      hostMount = await loadHostFolderMount();
      if (hostMount === null) {
        renderHostUi();
        return;
      }
      hostModeSelect.value = hostMount.mode;
      hostAccess = await getHostPermission(hostMount);
      if (hostAccess === "granted") {
        await refreshHost();
      } else {
        renderHostList();
        renderHostUi();
      }
    };

    const availableImportName = async (name: string): Promise<string> => {
      const exists = async (candidate: string): Promise<boolean> => {
        const result = await ctx.vfs.exists(childPath(currentPath, candidate));
        return result.ok && result.value;
      };
      if (!(await exists(name))) {
        return name;
      }
      const dot = name.lastIndexOf(".");
      const extension =
        dot > 0 && name.length - dot <= 16 ? name.slice(dot) : "";
      const base = extension.length > 0 ? name.slice(0, dot) : name;
      for (let index = 1; index < 1000; index += 1) {
        const suffix = `-${index}`;
        const room = MAX_NAME_LENGTH - extension.length - suffix.length;
        const candidate = `${base.slice(0, Math.max(1, room))}${suffix}${extension}`;
        if (!(await exists(candidate))) {
          return candidate;
        }
      }
      return `${base.slice(0, 32)}-${Date.now()}${extension}`.slice(
        0,
        MAX_NAME_LENGTH,
      );
    };

    const importFiles = async (files: File[]): Promise<void> => {
      let imported = 0;
      let skipped = 0;
      let firstImported: string | undefined;
      for (const file of files) {
        try {
          const content = await readHostFileBytes(file);
          const name = await availableImportName(sanitizeImportName(file.name));
          const result = await ctx.vfs.writeBinary(
            childPath(currentPath, name),
            content,
            { mime: file.type || undefined },
          );
          if (!result.ok) {
            skipped += 1;
            continue;
          }
          imported += 1;
          firstImported ??= name;
        } catch {
          skipped += 1;
        }
      }
      const statusRender = () =>
        skipped > 0
          ? t("fm.status.importedSkipped", { count: imported, skipped })
          : t("fm.status.imported", { count: imported });
      setStatus(statusRender);
      await refresh({ selectName: firstImported, status: statusRender });
    };

    const downloadArchive = (name: string, bytes: Uint8Array): void => {
      const blob = new Blob([bytes as unknown as BlobPart], {
        type: "application/zip",
      });
      const canUseObjectUrl =
        typeof URL !== "undefined" && typeof URL.createObjectURL === "function";
      let objectUrl: string | null = null;
      const href = canUseObjectUrl
        ? (objectUrl = URL.createObjectURL(blob))
        : encodeDataUrl(bytes, "application/zip");
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = name;
      anchor.style.display = "none";
      document.body.append(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
        if (objectUrl !== null) {
          const url = objectUrl;
          setTimeout(() => URL.revokeObjectURL(url), 0);
        }
      }
    };

    const exportSelectedArchive = async (): Promise<void> => {
      if (!selected) {
        return;
      }
      const source = resolveEntry(selected);
      const selectedName = selected.name;
      const collected = await collectVfsArchive(ctx.vfs, source);
      if (!collected.ok) {
        const message = collected.error.message;
        setStatus(() => t("fm.status.archiveFailed", { message }));
        return;
      }
      let bytes: Uint8Array;
      try {
        bytes = createZip(collected.value);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setStatus(() => t("fm.status.archiveFailed", { message }));
        return;
      }
      const fileName = `${selectedName}.zip`;
      downloadArchive(fileName, bytes);
      setStatus(() => t("fm.status.archiveExported", { name: fileName }));
    };

    const importArchiveFile = async (file: File): Promise<void> => {
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await file.arrayBuffer());
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setStatus(() => t("fm.status.archiveFailed", { message }));
        return;
      }
      const result = await importArchiveToVfs(
        ctx.vfs,
        currentPath,
        bytes,
        file.name,
      );
      if (!result.ok) {
        const message = result.error.message;
        setStatus(() => t("fm.status.archiveFailed", { message }));
        return;
      }
      const statusRender = () =>
        t("fm.status.archiveImported", { count: result.value.files });
      setStatus(statusRender);
      await refresh({ status: statusRender });
    };

    const releaseHistoryPreview = (): void => {
      if (
        historyPreviewUrl !== null &&
        typeof URL !== "undefined" &&
        typeof URL.revokeObjectURL === "function"
      ) {
        URL.revokeObjectURL(historyPreviewUrl);
      }
      historyPreviewUrl = null;
      historyPreview.replaceChildren();
      historyPreview.hidden = true;
    };

    const renderHistory = (): void => {
      historyTitle.textContent = t("fm.history.title");
      historySummary.textContent = historyScope
        ? t("fm.history.for", { path: historyScope.toUpperCase() })
        : t("fm.history.all");
      historyClose.textContent = t("fm.history.close");
      historyList.replaceChildren();
      if (historyError !== null) {
        const error = document.createElement("div");
        error.className = "fm-history-error";
        error.setAttribute("role", "alert");
        error.textContent = historyError;
        historyList.append(error);
      }
      if (historyRecords.length === 0) {
        const empty = document.createElement("div");
        empty.className = "fm-history-empty";
        empty.textContent = t("fm.history.empty");
        historyList.append(empty);
        return;
      }
      historyRecords.forEach((version, index) => {
        const item = document.createElement("div");
        item.className = "fm-history-item";
        item.dataset["versionId"] = version.id;
        const meta = document.createElement("div");
        meta.className = "fm-history-meta";
        const date = new Date(version.savedAt).toLocaleString();
        const reason = t(
          version.reason === "delete"
            ? "fm.history.reason.delete"
            : "fm.history.reason.overwrite",
        );
        meta.textContent = `${index + 1}. ${date} · ${reason} · ${version.size} B${
          historyScope === null ? ` · ${version.path.toUpperCase()}` : ""
        }`;
        const actions = document.createElement("div");
        actions.className = "fm-history-item-actions";
        const viewButton = document.createElement("button");
        viewButton.type = "button";
        viewButton.className = "app-button fm-history-view";
        viewButton.textContent = t("fm.history.view");
        viewButton.addEventListener("click", () => {
          previewHistoryVersion(version);
        });
        const restoreButton = document.createElement("button");
        restoreButton.type = "button";
        restoreButton.className = "app-button fm-history-restore";
        restoreButton.textContent = t("fm.history.restore");
        restoreButton.addEventListener("click", () => {
          void restoreHistoryVersion(version);
        });
        actions.append(viewButton, restoreButton);
        item.append(meta, actions);
        historyList.append(item);
      });
    };

    const refreshHistory = async (): Promise<void> => {
      historyError = null;
      releaseHistoryPreview();
      historyRecords =
        historyScope === null
          ? await listAllFileVersions(ctx.vfs, 100)
          : await listFileVersions(ctx.vfs, historyScope);
      renderHistory();
    };

    const previewHistoryVersion = (version: FileVersion): void => {
      releaseHistoryPreview();
      const bytes = decodeBase64(version.data);
      if (!bytes) {
        historyError = t("fm.history.damaged");
        renderHistory();
        return;
      }
      const kind = detectImageKind(bytes);
      if (kind && typeof URL.createObjectURL === "function") {
        const blob = new Blob([bytes as unknown as BlobPart], {
          type: version.mime || `image/${kind}`,
        });
        historyPreviewUrl = URL.createObjectURL(blob);
        const image = document.createElement("img");
        image.className = "fm-preview-image";
        image.alt = version.name;
        image.src = historyPreviewUrl;
        historyPreview.replaceChildren(image);
      } else {
        const limit = 64 * 1024;
        const text = new TextDecoder().decode(bytes.subarray(0, limit));
        historyPreview.textContent =
          bytes.byteLength > limit ? `${text}\n…` : text;
      }
      historyPreview.hidden = false;
    };

    const restoreHistoryVersion = async (
      version: FileVersion,
    ): Promise<void> => {
      const result = await restoreFileVersion(ctx.vfs, version.id);
      if (!result.ok) {
        historyError = t("fm.history.restoreFailed", {
          message: result.error.message,
        });
        renderHistory();
        return;
      }
      const statusRender = () =>
        t("fm.status.historyRestored", { name: version.name });
      await refresh({ status: statusRender });
      await refreshHistory();
    };

    const openHistory = async (scope: string | null): Promise<void> => {
      historyScope = scope;
      historyError = null;
      releaseHistoryPreview();
      historyOverlay.hidden = false;
      await refreshHistory();
      historyClose.focus();
    };

    const closeHistory = (): void => {
      historyOverlay.hidden = true;
      historyScope = null;
      historyRecords = [];
      historyError = null;
      releaseHistoryPreview();
    };

    const renderTransfer = (): void => {
      if (transferState === null) {
        transferPanel.hidden = true;
        return;
      }
      transferPanel.hidden = false;
      transferText.textContent = t("fm.transfer.progress", {
        name: transferState.name,
        completed: transferState.completed,
        total: transferState.total,
      });
      transferCancel.textContent = t("fm.transfer.cancel");
      transferCancel.disabled = transferController === null;
    };

    const createFile = async (): Promise<void> => {
      const name = nameInput.value.trim();
      if (name.length === 0) {
        setStatus(() => t("fm.status.enterFileName"));
        nameInput.focus();
        return;
      }
      const pathResult = ctx.vfs.normalize(name, currentPath);
      if (!pathResult.ok) {
        setStatus(() => formatVfsError(pathResult.error));
        return;
      }
      const rawTarget = isAbsolutePath(name)
        ? name
        : childPath(currentPath, name);
      const exists = await ctx.vfs.exists(rawTarget);
      if (!exists.ok) {
        setStatus(() => formatVfsError(exists.error));
        return;
      }
      if (exists.value) {
        setStatus(() =>
          t("fm.status.fileExists", {
            path: pathResult.value.toUpperCase(),
          }),
        );
        return;
      }
      const result = await ctx.vfs.writeFile(rawTarget, "");
      if (!result.ok) {
        setStatus(() => formatVfsError(result.error));
        return;
      }
      nameInput.value = "";
      const statusRender = () =>
        t("fm.status.created", {
          path: pathResult.value.toUpperCase(),
        });
      setStatus(statusRender);
      await refresh({
        selectName: baseName(pathResult.value),
        status: statusRender,
      });
    };

    const createFolder = async (): Promise<void> => {
      const name = nameInput.value.trim();
      if (name.length === 0) {
        setStatus(() => t("fm.status.enterFolderName"));
        nameInput.focus();
        return;
      }
      const pathResult = ctx.vfs.normalize(name, currentPath);
      if (!pathResult.ok) {
        setStatus(() => formatVfsError(pathResult.error));
        return;
      }
      const rawTarget = isAbsolutePath(name)
        ? name
        : childPath(currentPath, name);
      const result = await ctx.vfs.mkdir(rawTarget);
      if (!result.ok) {
        setStatus(() => formatVfsError(result.error));
        return;
      }
      nameInput.value = "";
      const statusRender = () =>
        t("fm.status.created", {
          path: pathResult.value.toUpperCase(),
        });
      setStatus(statusRender);
      await refresh({
        selectName: baseName(pathResult.value),
        status: statusRender,
      });
    };

    const copySelected = (): void => {
      if (!selected) {
        setStatus(() => t("fm.status.selectToCopy"));
        return;
      }
      const name = selected.name;
      setClipboard({
        mode: "copy",
        path: resolveEntry(selected),
        name,
        type: selected.type,
      });
      setStatus(() => t("fm.status.copied", { name }));
    };

    const cutSelected = (): void => {
      if (!selected) {
        setStatus(() => t("fm.status.selectToCut"));
        return;
      }
      const name = selected.name;
      setClipboard({
        mode: "cut",
        path: resolveEntry(selected),
        name,
        type: selected.type,
      });
      setStatus(() => t("fm.status.cut", { name }));
    };

    const pasteClipboard = async (): Promise<void> => {
      if (!clipboard) {
        setStatus(() => t("fm.status.clipboardEmpty"));
        return;
      }
      if (transferController !== null) {
        return;
      }
      const item = clipboard;
      const destination = childPath(currentPath, item.name);
      const normalized = ctx.vfs.normalize(destination, currentPath);
      if (!normalized.ok) {
        setStatus(() => formatVfsError(normalized.error));
        return;
      }
      if (normalized.value === item.path) {
        setStatus(() => t("fm.status.sameFolder"));
        return;
      }
      const controller = new AbortController();
      transferController = controller;
      transferState = { name: item.name, completed: 0, total: 0 };
      renderTransfer();
      let result;
      try {
        const options = {
          signal: controller.signal,
          onProgress: (progress: {
            completed: number;
            total: number;
          }): void => {
            transferState = {
              name: item.name,
              completed: progress.completed,
              total: progress.total,
            };
            renderTransfer();
          },
        };
        result =
          item.mode === "copy"
            ? await ctx.vfs.copy(item.path, destination, options)
            : await ctx.vfs.move(item.path, destination, options);
      } finally {
        if (transferController === controller) {
          transferController = null;
          transferState = null;
          renderTransfer();
        }
      }
      if (!result.ok) {
        if (result.error.code === "E_ABORTED") {
          setStatus(() => t("fm.status.transferCancelled"));
        } else {
          setStatus(() => formatVfsError(result.error));
        }
        return;
      }
      if (item.mode === "cut") {
        setClipboard(null);
      }
      const statusRender = () =>
        item.mode === "copy"
          ? t("fm.status.copiedTo", {
              name: item.name,
              path: currentPath.toUpperCase(),
            })
          : t("fm.status.moved", {
              name: item.name,
              path: currentPath.toUpperCase(),
            });
      setStatus(statusRender);
      await refresh({ selectName: item.name, status: statusRender });
    };

    const closeDialog = (): void => {
      dialogOverlay.hidden = true;
      dialogKind = null;
      dialogTarget = null;
      dialogBusy = false;
      dialogInput.value = "";
      dialogAppSelect.hidden = true;
      dialogRememberLabel.hidden = true;
      dialogRemember.checked = false;
      dialogError.textContent = "";
    };

    const cancelDialog = (): void => {
      const kind = dialogKind;
      closeDialog();
      if (kind === "rename") {
        setStatus(() => t("fm.status.renameCancelled"));
      } else if (kind === "delete") {
        setStatus(() => t("fm.status.deleteCancelled"));
      }
    };

    const openRenameDialog = (): void => {
      if (!selected) {
        setStatus(() => t("fm.status.selectToRename"));
        return;
      }
      closeMenu();
      const target = selected;
      dialogKind = "rename";
      dialogTarget = target;
      dialogBusy = false;
      dialogTitle.textContent = t("fm.rename");
      dialogMessage.textContent = t("fm.rename.message", {
        name: target.name,
      });
      dialogInput.hidden = false;
      dialogAppSelect.hidden = true;
      dialogRememberLabel.hidden = true;
      dialogInput.value = target.name;
      dialogInput.setAttribute("aria-label", t("fm.rename.aria"));
      dialogError.textContent = "";
      dialogOk.textContent = t("fm.rename");
      dialogCancel.textContent = t("common.cancel");
      dialogOverlay.hidden = false;
      dialogInput.focus();
      dialogInput.select();
    };

    const openDeleteDialog = (): void => {
      if (!selected) {
        setStatus(() => t("fm.status.selectToDelete"));
        return;
      }
      closeMenu();
      const target = selected;
      void (async () => {
        const confirmed = await ctx.dialogs.confirm({
          title: t("fm.delete"),
          message:
            target.type === "dir"
              ? t("fm.delete.confirmFolder", { name: target.name })
              : t("fm.delete.confirmFile", { name: target.name }),
          okLabel: t("fm.delete"),
          cancelLabel: t("common.cancel"),
          anchor: root,
        });
        if (!confirmed) {
          setStatus(() => t("fm.status.deleteCancelled"));
          return;
        }
        const targetPath = resolveEntry(target);
        const result = await moveToRecycle(ctx.vfs, targetPath);
        if (!result.ok) {
          setStatus(() => formatVfsError(result.error));
          return;
        }
        if (
          clipboard &&
          (clipboard.path === targetPath ||
            clipboard.path.startsWith(`${targetPath}\\`))
        ) {
          setClipboard(null);
        }
        const statusRender = () =>
          t("fm.status.deleted", {
            path: targetPath.toUpperCase(),
          });
        setStatus(statusRender);
        await refresh({ status: statusRender });
      })();
    };

    const openWithDialog = (entry: DirEntry): void => {
      if (entry.type !== "file") {
        return;
      }
      closeMenu();
      const extension = fileExtension(entry.name);
      const preferred = resolveFileApp(entry.name, ctx.settings.get());
      dialogKind = "openWith";
      dialogTarget = entry;
      dialogBusy = false;
      dialogTitle.textContent = t("fm.openWith");
      dialogMessage.textContent = t("fm.openWith.message", {
        name: entry.name,
      });
      dialogInput.hidden = true;
      dialogInput.value = "";
      dialogAppSelect.hidden = false;
      dialogAppSelect.value = preferred;
      if (dialogAppSelect.value === "") {
        dialogAppSelect.selectedIndex = 0;
      }
      dialogRememberLabel.hidden = extension.length === 0;
      dialogRemember.checked = false;
      dialogRememberText.textContent = t("fm.openWith.remember", {
        ext: extension.toUpperCase(),
      });
      dialogError.textContent = "";
      dialogOk.textContent = t("fm.openWith");
      dialogCancel.textContent = t("common.cancel");
      dialogOverlay.hidden = false;
      dialogAppSelect.focus();
    };

    const confirmDialog = async (): Promise<void> => {
      if (dialogKind === null || dialogBusy) {
        return;
      }
      const target = dialogTarget;
      if (!target) {
        closeDialog();
        return;
      }

      if (dialogKind === "rename") {
        const newName = dialogInput.value.trim();
        if (newName.length === 0) {
          dialogError.textContent = t("fm.status.nameEmpty");
          setStatus(() => t("fm.status.enterNewName"));
          dialogInput.focus();
          return;
        }
        const nameError = validateName(newName);
        if (nameError) {
          const message = formatVfsError(nameError);
          dialogError.textContent = message;
          setStatus(() => formatVfsError(nameError));
          dialogInput.focus();
          return;
        }
        const oldPath = resolveEntry(target);
        const destination = childPath(currentPath, newName);
        const normalized = ctx.vfs.normalize(destination, currentPath);
        if (!normalized.ok) {
          const message = formatVfsError(normalized.error);
          dialogError.textContent = message;
          setStatus(() => formatVfsError(normalized.error));
          return;
        }
        if (normalized.value === oldPath) {
          closeDialog();
          setStatus(() => t("fm.status.nameUnchanged"));
          return;
        }
        dialogBusy = true;
        const result = await ctx.vfs.move(oldPath, destination);
        dialogBusy = false;
        if (!result.ok) {
          const message = formatVfsError(result.error);
          dialogError.textContent = message;
          setStatus(() => formatVfsError(result.error));
          return;
        }
        if (clipboard) {
          if (clipboard.path === oldPath) {
            setClipboard({
              ...clipboard,
              path: normalized.value,
              name: newName,
            });
          } else if (clipboard.path.startsWith(`${oldPath}\\`)) {
            setClipboard(null);
          }
        }
        const statusRender = () =>
          t("fm.status.renamed", {
            oldName: target.name,
            newName,
          });
        closeDialog();
        setStatus(statusRender);
        await refresh({ selectName: newName, status: statusRender });
        return;
      }

      if (dialogKind === "openWith") {
        const appId = dialogAppSelect.value;
        if (appId === "") {
          closeDialog();
          return;
        }
        const extension = fileExtension(target.name);
        if (dialogRemember.checked && extension.length > 0) {
          ctx.settings.setFileAssociation(extension, appId);
        }
        const statusRender = () =>
          t("fm.status.openedWith", {
            name: target.name,
            app: ctx.apps.get(appId)?.title ?? appId,
          });
        closeDialog();
        setStatus(statusRender);
        ctx.bus.emit(FILE_OPEN_EVENT, {
          path: resolveEntry(target),
          appId,
        });
        return;
      }

      const targetPath = resolveEntry(target);
      dialogBusy = true;
      const result = await moveToRecycle(ctx.vfs, targetPath);
      dialogBusy = false;
      if (!result.ok) {
        const message = formatVfsError(result.error);
        dialogError.textContent = message;
        setStatus(() => formatVfsError(result.error));
        return;
      }
      if (
        clipboard &&
        (clipboard.path === targetPath ||
          clipboard.path.startsWith(`${targetPath}\\`))
      ) {
        setClipboard(null);
      }
      const statusRender = () =>
        t("fm.status.deleted", {
          path: targetPath.toUpperCase(),
        });
      closeDialog();
      setStatus(statusRender);
      await refresh({ status: statusRender });
    };

    const showMenu = (
      items: FileMenuAction[],
      clientX: number,
      clientY: number,
    ): void => {
      menu.replaceChildren();
      for (const item of items) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "fm-menu-item";
        button.setAttribute("role", "menuitem");
        button.textContent = item.label;
        button.disabled = item.disabled === true;
        button.addEventListener("click", () => {
          closeMenu();
          item.action();
        });
        menu.append(button);
      }
      menu.hidden = false;
      const rootRect = root.getBoundingClientRect();
      const menuRect = menu.getBoundingClientRect();
      const maxLeft = Math.max(0, root.clientWidth - menuRect.width);
      const maxTop = Math.max(0, root.clientHeight - menuRect.height);
      const left = Math.min(Math.max(0, clientX - rootRect.left), maxLeft);
      const top = Math.min(Math.max(0, clientY - rootRect.top), maxTop);
      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;
    };

    const showEntryMenu = (
      entry: DirEntry,
      clientX: number,
      clientY: number,
    ): void => {
      showMenu(
        [
          { label: t("fm.menu.open"), action: () => openEntry(entry) },
          ...(entry.type === "file"
            ? [
                {
                  label: t("fm.menu.openWith"),
                  action: () => openWithDialog(entry),
                },
                ...(ctx.system?.createDesktopShortcut
                  ? [
                      {
                        label: t("fm.createShortcut"),
                        action: () => {
                          const created = ctx.system?.createDesktopShortcut?.({
                            kind: "file",
                            path: resolveEntry(entry),
                          });
                          setStatus(() =>
                            created
                              ? t("fm.status.shortcutCreated", {
                                  name: entry.name,
                                })
                              : t("fm.status.shortcutFailed"),
                          );
                        },
                      },
                    ]
                  : []),
              ]
            : []),
          { label: t("fm.rename"), action: () => openRenameDialog() },
          { label: t("fm.copy"), action: () => copySelected() },
          { label: t("fm.cut"), action: () => cutSelected() },
          {
            label: t("fm.paste"),
            action: () => {
              void pasteClipboard();
            },
            disabled: clipboard === null,
          },
          { label: t("fm.delete"), action: () => openDeleteDialog() },
          {
            label: t("fm.refresh"),
            action: () => {
              void refresh();
            },
          },
        ],
        clientX,
        clientY,
      );
    };

    const showEmptyMenu = (clientX: number, clientY: number): void => {
      showMenu(
        [
          {
            label: t("fm.newFile"),
            action: () => {
              void createFile();
            },
          },
          {
            label: t("fm.newFolder"),
            action: () => {
              void createFolder();
            },
          },
          {
            label: t("fm.paste"),
            action: () => {
              void pasteClipboard();
            },
            disabled: clipboard === null,
          },
          {
            label: t("fm.refresh"),
            action: () => {
              void refresh();
            },
          },
        ],
        clientX,
        clientY,
      );
    };

    const closeMenu = (): void => {
      menu.hidden = true;
    };

    const isTextEntry = (target: EventTarget | null): boolean =>
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLElement && target.isContentEditable);

    const onRootKeyDown = (event: KeyboardEvent): void => {
      if (dialogKind !== null || !historyOverlay.hidden) {
        return;
      }
      if (isTextEntry(event.target)) {
        return;
      }
      const ctrl = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (ctrl && key === "c") {
        event.preventDefault();
        copySelected();
        return;
      }
      if (ctrl && key === "x") {
        event.preventDefault();
        cutSelected();
        return;
      }
      if (ctrl && key === "v") {
        event.preventDefault();
        void pasteClipboard();
        return;
      }
      if (event.key === "F2") {
        event.preventDefault();
        openRenameDialog();
        return;
      }
      if (event.key === "Delete") {
        event.preventDefault();
        openDeleteDialog();
        return;
      }
      if (event.key === "Escape" && !menu.hidden) {
        event.preventDefault();
        closeMenu();
      }
    };

    const onDocumentMouseDown = (event: MouseEvent): void => {
      if (menu.hidden) {
        return;
      }
      if (event.target instanceof Node && menu.contains(event.target)) {
        return;
      }
      closeMenu();
    };

    const onDocumentKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !menu.hidden) {
        closeMenu();
      } else if (event.key === "Escape" && !historyOverlay.hidden) {
        closeHistory();
      }
    };

    upButton.addEventListener("click", () => {
      if (currentPath !== ROOT_PATH) {
        void navigate(parentPath(currentPath));
      }
    });

    refreshButton.addEventListener("click", () => {
      void refresh();
    });

    addressInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void navigate(addressInput.value);
      } else if (event.key === "Escape") {
        event.preventDefault();
        syncAddress();
      }
    });
    addressInput.addEventListener("blur", () => {
      syncAddress();
    });

    nameInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void createFolder();
      }
    });

    newFileButton.addEventListener("click", () => {
      void createFile();
    });
    mkdirButton.addEventListener("click", () => {
      void createFolder();
    });
    renameButton.addEventListener("click", () => {
      openRenameDialog();
    });
    copyButton.addEventListener("click", () => {
      copySelected();
    });
    cutButton.addEventListener("click", () => {
      cutSelected();
    });
    pasteButton.addEventListener("click", () => {
      void pasteClipboard();
    });
    deleteButton.addEventListener("click", () => {
      openDeleteDialog();
    });
    importButton.addEventListener("click", () => {
      importInput.click();
    });
    importInput.addEventListener("change", () => {
      const files = Array.from(importInput.files ?? []);
      importInput.value = "";
      if (files.length > 0) {
        void importFiles(files);
      }
    });
    exportButton.addEventListener("click", () => {
      void exportSelectedArchive();
    });
    archiveImportButton.addEventListener("click", () => {
      archiveInput.click();
    });
    archiveInput.addEventListener("change", () => {
      const file = archiveInput.files?.[0];
      archiveInput.value = "";
      if (file) {
        void importArchiveFile(file);
      }
    });
    historyButton.addEventListener("click", () => {
      void openHistory(
        selected?.type === "file" ? resolveEntry(selected) : null,
      );
    });
    historyClose.addEventListener("click", closeHistory);
    historyOverlay.addEventListener("click", (event) => {
      if (event.target === historyOverlay) {
        closeHistory();
      }
    });
    transferCancel.addEventListener("click", () => {
      transferCancel.disabled = true;
      transferController?.abort();
    });

    hostMountButton.addEventListener("click", () => {
      void (async () => {
        const mode: HostMountMode =
          hostModeSelect.value === "readwrite" ? "readwrite" : "read";
        const result = await chooseHostFolder(mode);
        if (!result.ok) {
          if (result.error !== "cancelled") {
            hostMessage = () =>
              t(
                result.error === "unsupported"
                  ? "fm.host.unsupported"
                  : result.error === "denied"
                    ? "fm.host.denied"
                    : "fm.host.mountFailed",
              );
            renderHostUi();
          }
          return;
        }
        hostMount = result.mount;
        hostAccess = result.permission;
        hostSegments = [];
        hostEntries = [];
        releaseHostPreview();
        await refreshHost(() =>
          t("fm.host.mounted", { name: result.mount.name }),
        );
      })();
    });

    hostAccessButton.addEventListener("click", () => {
      void (async () => {
        if (hostMount === null) {
          return;
        }
        hostAccess = await getHostPermission(hostMount, true);
        if (hostAccess === "granted") {
          await refreshHost(() => t("fm.host.accessGranted"));
        } else {
          hostMessage = null;
          renderHostUi();
        }
      })();
    });

    hostUnmountButton.addEventListener("click", () => {
      void (async () => {
        await clearHostFolderMount();
        hostMount = null;
        hostAccess = "prompt";
        hostSegments = [];
        hostEntries = [];
        hostMessage = null;
        releaseHostPreview();
        renderHostList();
        renderHostUi();
      })();
    });

    hostUpButton.addEventListener("click", () => {
      if (hostSegments.length === 0) {
        return;
      }
      hostSegments.pop();
      releaseHostPreview();
      void refreshHost();
    });

    hostUploadButton.addEventListener("click", () => {
      hostUploadInput.click();
    });
    hostUploadInput.addEventListener("change", () => {
      const files = Array.from(hostUploadInput.files ?? []);
      hostUploadInput.value = "";
      if (files.length > 0) {
        void uploadHostFiles(files);
      }
    });

    dialogOk.addEventListener("click", () => {
      void confirmDialog();
    });
    dialogCancel.addEventListener("click", () => {
      cancelDialog();
    });
    dialogBox.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        cancelDialog();
        return;
      }
      if (event.key === "Enter") {
        if (event.target === dialogInput) {
          event.preventDefault();
          event.stopPropagation();
          void confirmDialog();
        } else if (
          dialogInput.hidden &&
          !(event.target instanceof HTMLButtonElement) &&
          event.target !== dialogAppSelect
        ) {
          event.preventDefault();
          event.stopPropagation();
          void confirmDialog();
        }
      }
    });

    list.addEventListener("contextmenu", (event) => {
      if (
        event.target instanceof Element &&
        event.target.closest(".fm-entry")
      ) {
        return;
      }
      event.preventDefault();
      showEmptyMenu(event.clientX, event.clientY);
    });

    menu.addEventListener("contextmenu", (event) => {
      event.preventDefault();
    });

    root.addEventListener("keydown", onRootKeyDown);
    document.addEventListener("mousedown", onDocumentMouseDown);
    document.addEventListener("keydown", onDocumentKeyDown);

    void refresh();
    void initHost();
    return {
      root,
      dispose() {
        document.removeEventListener("mousedown", onDocumentMouseDown);
        document.removeEventListener("keydown", onDocumentKeyDown);
        unsubscribeFileClipboard();
        releasePreviewUrl();
        releaseHostPreview();
        releaseHistoryPreview();
      },
      onLanguageChange: () => {
        upButton.textContent = t("fm.up");
        refreshButton.textContent = t("fm.refresh");
        addressInput.setAttribute("aria-label", t("fm.currentPath"));
        pathLabel.setAttribute("aria-label", t("fm.breadcrumbs"));
        nameInput.placeholder = t("fm.newItemPlaceholder");
        nameInput.setAttribute("aria-label", t("fm.newItemAria"));
        newFileButton.textContent = t("fm.newFile");
        mkdirButton.textContent = t("fm.newFolder");
        renameButton.textContent = t("fm.rename");
        copyButton.textContent = t("fm.copy");
        cutButton.textContent = t("fm.cut");
        pasteButton.textContent = t("fm.paste");
        deleteButton.textContent = t("fm.delete");
        importButton.textContent = t("fm.import");
        importInput.setAttribute("aria-label", t("fm.import"));
        exportButton.textContent = t("fm.exportZip");
        archiveImportButton.textContent = t("fm.importArchive");
        archiveInput.setAttribute("aria-label", t("fm.importArchive"));
        historyButton.textContent = t("fm.history");
        if (!historyOverlay.hidden) {
          renderHistory();
        }
        renderTransfer();
        tree.setAttribute("aria-label", t("fm.folders"));
        dialogAppSelect.setAttribute("aria-label", t("fm.openWith"));
        for (const option of dialogAppSelect.options) {
          option.textContent = t(`app.${option.value}.title`);
        }
        dialogOk.textContent = t("fm.ok");
        dialogCancel.textContent = t("common.cancel");
        if (dialogKind === "rename" && dialogTarget) {
          dialogTitle.textContent = t("fm.rename");
          dialogMessage.textContent = t("fm.rename.message", {
            name: dialogTarget.name,
          });
          dialogInput.setAttribute("aria-label", t("fm.rename.aria"));
          dialogOk.textContent = t("fm.rename");
        } else if (dialogKind === "delete" && dialogTarget) {
          dialogTitle.textContent = t("fm.delete");
          dialogMessage.textContent =
            dialogTarget.type === "dir"
              ? t("fm.delete.confirmFolder", { name: dialogTarget.name })
              : t("fm.delete.confirmFile", { name: dialogTarget.name });
          dialogOk.textContent = t("fm.delete");
        } else if (dialogKind === "openWith" && dialogTarget) {
          const extension = fileExtension(dialogTarget.name);
          dialogTitle.textContent = t("fm.openWith");
          dialogMessage.textContent = t("fm.openWith.message", {
            name: dialogTarget.name,
          });
          dialogRememberText.textContent = t("fm.openWith.remember", {
            ext: extension.toUpperCase(),
          });
          dialogOk.textContent = t("fm.openWith");
        }
        status.textContent = renderStatus();
        renderHostUi();
        renderHostList();
        if (previewLabel) {
          preview.textContent = previewLabel();
        }
      },
    };
  },
};
