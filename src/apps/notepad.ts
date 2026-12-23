import type { AppDefinition } from "../kernel/apps";
import { formatVfsError } from "../shell/format";
import { t } from "../i18n";
import type { AppStorage } from "../kernel/services";
import { hasFileDrag, readFileDragPath } from "../kernel/file-drag";
import { isMarkdownPath, renderMarkdown } from "./markdown";
import { decodeUtf8 } from "../vfs/binary";

const INITIAL_PATH = "C:\\DESKWEB\\DOCS\\README.TXT";
const NEW_DOCUMENT_PATH = "C:\\UNTITLED.TXT";
const RECENT_STORAGE_KEY = "recent";
const RECENT_LIMIT = 8;
/** Must match the line-height used by .notepad-editor and .notepad-lines. */
const LINE_HEIGHT = 18;
/** Guard so the gutter keeps a line box for a trailing empty/blank row. */
const LAST_LINE_GUARD = "\u200b";
/** Above this many lines soft-wrap measuring falls back to logical rows. */
const MAX_MEASURED_LINES = 2000;
/** Per-tab undo history is capped so long sessions stay bounded. */
const MAX_UNDO = 100;
/** Hard cap for "Find in Files" results so huge trees stay responsive. */
const FIND_IN_FILES_LIMIT = 200;
const BINARY_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "bmp",
  "ico",
  "mp3",
  "wav",
  "ogg",
  "zip",
  "exe",
]);

interface FindInFilesResult {
  path: string;
  line: number;
  snippet: string;
}

function directoryName(filePath: string): string {
  const index = Math.max(filePath.lastIndexOf("\\"), filePath.lastIndexOf("/"));
  return index > 0 ? filePath.slice(0, index) : "c:\\";
}

function hasBinaryExtension(filePath: string): boolean {
  const name = baseName(filePath).toLowerCase();
  const dot = name.lastIndexOf(".");
  return dot >= 0 && BINARY_EXTENSIONS.has(name.slice(dot + 1));
}

function hasNulByte(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 8192);
  for (let index = 0; index < limit; index += 1) {
    if (bytes[index] === 0) {
      return true;
    }
  }
  return false;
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

function loadRecentFiles(storage: AppStorage): string[] {
  const parsed: unknown = storage.get<unknown>(RECENT_STORAGE_KEY, []);
  if (!Array.isArray(parsed)) {
    return [];
  }
  const result: string[] = [];
  for (const entry of parsed) {
    if (typeof entry !== "string" || entry.trim() === "") {
      continue;
    }
    const duplicate = result.some(
      (existing) => existing.toLowerCase() === entry.toLowerCase(),
    );
    if (!duplicate) {
      result.push(entry);
    }
    if (result.length >= RECENT_LIMIT) {
      break;
    }
  }
  return result;
}

function persistRecentFiles(storage: AppStorage, paths: string[]): void {
  storage.set(RECENT_STORAGE_KEY, paths);
}

function baseName(filePath: string): string {
  const parts = filePath.split(/[\\/]/).filter((part) => part !== "");
  return parts[parts.length - 1] ?? filePath;
}

interface NotepadTab {
  id: string;
  path: string;
  value: string;
  savedValue: string;
  undo: string[];
  redo: string[];
  /** True once the tab has been loaded from or saved to a real file. */
  loaded: boolean;
  /** Markdown tabs can be shown rendered instead of as source. */
  preview: boolean;
}

/** Notepad: tabs, open and save UTF-8 text files through the VFS. */
export const notepadApp: AppDefinition = {
  id: "notepad",
  get title() {
    return t("app.notepad.title");
  },
  icon: "📝",
  defaultSize: { w: 520, h: 380 },
  minSize: { w: 320, h: 220 },
  resizable: true,
  singleton: true,
  // Keep the pre-0.11 key so existing recent-file lists survive the upgrade.
  storageNamespace: "deskweb.notepad.",
  create(ctx) {
    const root = document.createElement("div");
    root.className = "app-root app-notepad";

    const toolbar = document.createElement("div");
    toolbar.className = "notepad-toolbar";

    const pathLabel = document.createElement("span");
    pathLabel.className = "notepad-label";
    pathLabel.textContent = t("notepad.fileLabel");

    const pathInput = document.createElement("input");
    pathInput.className = "notepad-path";
    pathInput.type = "text";
    pathInput.value = INITIAL_PATH;
    pathInput.spellcheck = false;
    pathInput.setAttribute("aria-label", t("notepad.filePathAria"));

    const newButton = document.createElement("button");
    newButton.type = "button";
    newButton.className = "app-button notepad-new";
    newButton.textContent = t("notepad.new");

    const openButton = document.createElement("button");
    openButton.type = "button";
    openButton.className = "app-button notepad-open";
    openButton.textContent = t("notepad.open");

    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.className = "app-button notepad-save";
    saveButton.textContent = t("notepad.save");

    const saveAsButton = document.createElement("button");
    saveAsButton.type = "button";
    saveAsButton.className = "app-button notepad-save-as";
    saveAsButton.textContent = t("notepad.saveAs");

    const undoButton = document.createElement("button");
    undoButton.type = "button";
    undoButton.className = "app-button notepad-undo";
    undoButton.textContent = t("notepad.undo");

    const redoButton = document.createElement("button");
    redoButton.type = "button";
    redoButton.className = "app-button notepad-redo";
    redoButton.textContent = t("notepad.redo");

    toolbar.append(
      pathLabel,
      pathInput,
      newButton,
      openButton,
      saveButton,
      saveAsButton,
      undoButton,
      redoButton,
    );

    const tabBar = document.createElement("div");
    tabBar.className = "notepad-tabs";
    tabBar.setAttribute("role", "tablist");
    tabBar.setAttribute("aria-label", t("notepad.tabsAria"));

    const options = document.createElement("div");
    options.className = "notepad-options";

    const findToggle = document.createElement("button");
    findToggle.type = "button";
    findToggle.className = "app-button notepad-find-toggle";
    findToggle.textContent = t("notepad.find");

    const replaceToggle = document.createElement("button");
    replaceToggle.type = "button";
    replaceToggle.className = "app-button notepad-replace-toggle";
    replaceToggle.textContent = t("notepad.replace");

    const findInFilesButton = document.createElement("button");
    findInFilesButton.type = "button";
    findInFilesButton.className = "app-button notepad-find-in-files";
    findInFilesButton.textContent = t("notepad.findInFiles");

    const viewSourceButton = document.createElement("button");
    viewSourceButton.type = "button";
    viewSourceButton.className = "app-button notepad-view-source";
    viewSourceButton.textContent = t("notepad.source");
    viewSourceButton.hidden = true;

    const viewPreviewButton = document.createElement("button");
    viewPreviewButton.type = "button";
    viewPreviewButton.className = "app-button notepad-view-preview";
    viewPreviewButton.textContent = t("notepad.preview");
    viewPreviewButton.hidden = true;

    const wrapLabel = document.createElement("label");
    wrapLabel.className = "notepad-wrap-label";

    const wrapCheckbox = document.createElement("input");
    wrapCheckbox.type = "checkbox";
    wrapCheckbox.className = "notepad-wrap";
    wrapCheckbox.checked = true;
    wrapCheckbox.setAttribute("aria-label", t("notepad.wrapAria"));

    const wrapText = document.createElement("span");
    wrapText.textContent = t("notepad.wrap");
    wrapLabel.append(wrapCheckbox, wrapText);

    const recentLabel = document.createElement("span");
    recentLabel.className = "notepad-label";
    recentLabel.textContent = t("notepad.recent");

    const recentSelect = document.createElement("select");
    recentSelect.className = "notepad-recent";
    recentSelect.setAttribute("aria-label", t("notepad.recentAria"));

    options.append(
      findToggle,
      replaceToggle,
      findInFilesButton,
      viewSourceButton,
      viewPreviewButton,
      wrapLabel,
      recentLabel,
      recentSelect,
    );

    const searchPanel = document.createElement("div");
    searchPanel.className = "notepad-search";
    searchPanel.hidden = true;

    const findInput = document.createElement("input");
    findInput.className = "notepad-find-input";
    findInput.type = "text";
    findInput.placeholder = t("notepad.findPlaceholder");
    findInput.spellcheck = false;
    findInput.setAttribute("aria-label", t("notepad.findAria"));

    const findPrevButton = document.createElement("button");
    findPrevButton.type = "button";
    findPrevButton.className = "app-button notepad-find-prev";
    findPrevButton.textContent = t("notepad.prev");

    const findNextButton = document.createElement("button");
    findNextButton.type = "button";
    findNextButton.className = "app-button notepad-find-next";
    findNextButton.textContent = t("notepad.next");

    const replaceInput = document.createElement("input");
    replaceInput.className = "notepad-replace-input";
    replaceInput.type = "text";
    replaceInput.placeholder = t("notepad.replaceWithPlaceholder");
    replaceInput.spellcheck = false;
    replaceInput.setAttribute("aria-label", t("notepad.replaceWithAria"));

    const replaceOneButton = document.createElement("button");
    replaceOneButton.type = "button";
    replaceOneButton.className = "app-button notepad-replace-one";
    replaceOneButton.textContent = t("notepad.replace");

    const replaceAllButton = document.createElement("button");
    replaceAllButton.type = "button";
    replaceAllButton.className = "app-button notepad-replace-all";
    replaceAllButton.textContent = t("notepad.replaceAll");

    const searchCloseButton = document.createElement("button");
    searchCloseButton.type = "button";
    searchCloseButton.className = "app-button notepad-close";
    searchCloseButton.textContent = t("notepad.close");

    searchPanel.append(
      findInput,
      findPrevButton,
      findNextButton,
      replaceInput,
      replaceOneButton,
      replaceAllButton,
      searchCloseButton,
    );

    const fifPanel = document.createElement("div");
    fifPanel.className = "notepad-fif";
    fifPanel.hidden = true;
    fifPanel.setAttribute("role", "region");
    fifPanel.setAttribute("aria-label", t("notepad.fifPanelAria"));

    const fifRow = document.createElement("div");
    fifRow.className = "notepad-fif-row";

    const fifQuery = document.createElement("input");
    fifQuery.className = "notepad-fif-query";
    fifQuery.type = "text";
    fifQuery.placeholder = t("notepad.fifQueryPlaceholder");
    fifQuery.spellcheck = false;
    fifQuery.setAttribute("aria-label", t("notepad.fifQueryAria"));

    const fifScope = document.createElement("select");
    fifScope.className = "notepad-fif-scope";
    fifScope.setAttribute("aria-label", t("notepad.fifScopeAria"));
    const fifScopeCurrent = document.createElement("option");
    fifScopeCurrent.value = "current";
    fifScopeCurrent.textContent = t("notepad.fifScopeCurrent");
    const fifScopeRoot = document.createElement("option");
    fifScopeRoot.value = "root";
    fifScopeRoot.textContent = t("notepad.fifScopeRoot");
    fifScope.append(fifScopeCurrent, fifScopeRoot);

    const fifSearchButton = document.createElement("button");
    fifSearchButton.type = "button";
    fifSearchButton.className = "app-button notepad-fif-search";
    fifSearchButton.textContent = t("notepad.fifSearch");

    const fifCancelButton = document.createElement("button");
    fifCancelButton.type = "button";
    fifCancelButton.className = "app-button notepad-fif-cancel";
    fifCancelButton.textContent = t("notepad.fifCancel");
    fifCancelButton.disabled = true;

    const fifCloseButton = document.createElement("button");
    fifCloseButton.type = "button";
    fifCloseButton.className = "app-button notepad-fif-close";
    fifCloseButton.textContent = t("notepad.close");

    fifRow.append(
      fifQuery,
      fifScope,
      fifSearchButton,
      fifCancelButton,
      fifCloseButton,
    );

    const fifStatus = document.createElement("div");
    fifStatus.className = "notepad-fif-status";
    fifStatus.setAttribute("role", "status");

    const fifResults = document.createElement("ul");
    fifResults.className = "notepad-fif-results";
    fifResults.setAttribute("aria-label", t("notepad.fifResultsAria"));

    fifPanel.append(fifRow, fifStatus, fifResults);

    const preview = document.createElement("div");
    preview.className = "notepad-preview";
    preview.hidden = true;
    preview.tabIndex = 0;
    preview.setAttribute("aria-label", t("notepad.previewAria"));

    const editorArea = document.createElement("div");
    editorArea.className = "notepad-editor-area";

    const gutter = document.createElement("pre");
    gutter.className = "notepad-lines";
    gutter.setAttribute("aria-hidden", "true");

    const editor = document.createElement("textarea");
    editor.className = "notepad-editor";
    editor.spellcheck = false;
    editor.wrap = "soft";
    editor.setAttribute("aria-label", t("notepad.documentAria"));

    const measure = document.createElement("div");
    measure.className = "notepad-measure";
    measure.setAttribute("aria-hidden", "true");

    editorArea.append(gutter, editor, measure);

    const status = document.createElement("div");
    status.className = "notepad-status";

    const statusText = document.createElement("span");
    statusText.className = "notepad-status-text";
    statusText.textContent = t("notepad.ready");

    const dirtyBadge = document.createElement("span");
    dirtyBadge.className = "notepad-dirty";
    dirtyBadge.textContent = t("notepad.modified");
    dirtyBadge.hidden = true;

    status.append(statusText, dirtyBadge);

    root.append(
      toolbar,
      tabBar,
      options,
      searchPanel,
      fifPanel,
      preview,
      editorArea,
      status,
    );

    let tabCounter = 0;
    const createTab = (
      path: string,
      value: string,
      loaded: boolean,
    ): NotepadTab => {
      tabCounter += 1;
      return {
        id: `tab-${tabCounter}`,
        path,
        value,
        savedValue: value,
        undo: [],
        redo: [],
        loaded,
        preview: false,
      };
    };

    // The initial tab mirrors the historic Notepad start state: the path field
    // shows README.TXT but nothing has been read from it yet.
    const tabs: NotepadTab[] = [createTab(INITIAL_PATH, "", false)];
    let activeTabId = tabs[0].id;
    let recentFiles = loadRecentFiles(ctx.storage);
    let renderStatus: () => string = () => t("notepad.ready");

    const setStatus = (render: () => string): void => {
      renderStatus = render;
      statusText.textContent = render();
    };

    const getActiveTab = (): NotepadTab =>
      tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];

    const isTabDirty = (tab: NotepadTab): boolean =>
      tab.value !== tab.savedValue;

    let renderTabs: () => void = () => undefined;
    let updateTitle: () => void = () => undefined;

    const tabName = (tab: NotepadTab): string => baseName(tab.path);

    updateTitle = (): void => {
      const tab = getActiveTab();
      ctx.window.setTitle(
        tab.loaded
          ? `${tabName(tab)} - ${t("app.notepad.title")}`
          : t("app.notepad.title"),
      );
    };

    /** Reflect the active tab's dirty state in the chrome and tab strip. */
    const updateDirtyUi = (): void => {
      const dirty = isTabDirty(getActiveTab());
      root.dataset.dirty = dirty ? "true" : "false";
      dirtyBadge.hidden = !dirty;
      renderTabs();
    };

    const updateMarkdownUi = (): void => {
      const tab = getActiveTab();
      const markdown = isMarkdownPath(tab.path);
      if (!markdown) {
        tab.preview = false;
      }
      viewSourceButton.hidden = !markdown;
      viewPreviewButton.hidden = !markdown;
      viewSourceButton.setAttribute(
        "aria-pressed",
        tab.preview ? "false" : "true",
      );
      viewPreviewButton.setAttribute(
        "aria-pressed",
        tab.preview ? "true" : "false",
      );
      root.dataset.view = tab.preview ? "preview" : "source";
      if (tab.preview) {
        // Read-only render of the current source; the source itself is never
        // rewritten by switching views.
        preview.replaceChildren(renderMarkdown(editor.value));
        preview.hidden = false;
        editorArea.hidden = true;
      } else {
        preview.hidden = true;
        preview.replaceChildren();
        editorArea.hidden = false;
      }
    };

    const setPreview = (enabled: boolean): void => {
      const tab = getActiveTab();
      if (enabled && !isMarkdownPath(tab.path)) {
        return;
      }
      tab.preview = enabled;
      updateMarkdownUi();
      if (enabled) {
        preview.focus();
        setStatus(() => t("notepad.previewShown"));
      } else {
        editor.focus();
        setStatus(() => t("notepad.sourceShown"));
      }
    };

    const syncActiveTabFromEditor = (): void => {
      getActiveTab().value = editor.value;
    };

    const updateLineNumbers = (): void => {
      const lines = editor.value.split("\n");
      let rowCounts: number[];
      if (editor.wrap === "off" || lines.length > MAX_MEASURED_LINES) {
        rowCounts = lines.map(() => 1);
      } else {
        measure.replaceChildren();
        for (const line of lines) {
          const row = document.createElement("div");
          row.className = "notepad-measure-line";
          row.textContent = line;
          measure.append(row);
        }
        measure.style.width =
          editor.clientWidth > 0 ? `${editor.clientWidth}px` : "";
        rowCounts = Array.from(measure.children).map((child) => {
          const height = (child as HTMLElement).offsetHeight;
          return Math.max(1, Math.round(height / LINE_HEIGHT));
        });
      }

      const labels: string[] = [];
      for (let index = 0; index < lines.length; index += 1) {
        labels.push(String(index + 1));
        const rows = rowCounts[index] ?? 1;
        for (let extra = 1; extra < rows; extra += 1) {
          labels.push("");
        }
      }
      if (labels.length > 0) {
        labels[labels.length - 1] =
          `${labels[labels.length - 1]}${LAST_LINE_GUARD}`;
      }
      gutter.textContent = labels.join("\n");
      gutter.dataset.lines = String(lines.length);
      gutter.dataset.rows = String(labels.length);
      gutter.scrollTop = editor.scrollTop;
    };

    const closeSearch = (): void => {
      searchPanel.hidden = true;
    };

    renderTabs = (): void => {
      tabBar.replaceChildren();
      for (const tab of tabs) {
        const active = tab.id === activeTabId;
        const item = document.createElement("div");
        item.className = "notepad-tab";
        item.dataset.tabId = tab.id;
        if (active) {
          item.classList.add("is-active");
        }
        if (isTabDirty(tab)) {
          item.classList.add("is-dirty");
        }

        // The tab role lives on an inner element so the close button is its
        // sibling: interactive controls must not be nested inside role="tab".
        const tabButton = document.createElement("div");
        tabButton.className = "notepad-tab-button";
        tabButton.setAttribute("role", "tab");
        tabButton.setAttribute("aria-selected", active ? "true" : "false");
        tabButton.setAttribute("aria-keyshortcuts", "Delete");
        tabButton.tabIndex = active ? 0 : -1;

        const label = document.createElement("span");
        label.className = "notepad-tab-label";
        label.textContent = tabName(tab);

        const dirtyDot = document.createElement("span");
        dirtyDot.className = "notepad-tab-dirty";
        dirtyDot.textContent = "●";
        dirtyDot.setAttribute("aria-hidden", "true");
        dirtyDot.hidden = !isTabDirty(tab);

        const closeButton = document.createElement("button");
        closeButton.type = "button";
        closeButton.className = "notepad-tab-close";
        closeButton.textContent = "×";
        // A tablist may only own tabs. The close button stays clickable but is
        // hidden from the accessibility tree; keyboard users close the focused
        // tab with Delete (announced through aria-keyshortcuts).
        closeButton.tabIndex = -1;
        closeButton.setAttribute("aria-hidden", "true");
        closeButton.title = t("notepad.closeTabAria", { name: tabName(tab) });
        closeButton.setAttribute(
          "aria-label",
          t("notepad.closeTabAria", { name: tabName(tab) }),
        );

        tabButton.append(label, dirtyDot);
        item.append(tabButton, closeButton);
        item.addEventListener("click", (event) => {
          if (event.target === closeButton) {
            return;
          }
          activateTab(tab.id);
        });
        closeButton.addEventListener("click", (event) => {
          event.stopPropagation();
          requestCloseTab(tab.id);
        });
        tabButton.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            activateTab(tab.id);
            return;
          }
          if (event.key === "Delete") {
            event.preventDefault();
            requestCloseTab(tab.id);
            return;
          }
          if (
            event.key === "ArrowLeft" ||
            event.key === "ArrowRight" ||
            event.key === "Home" ||
            event.key === "End"
          ) {
            event.preventDefault();
            const index = tabs.indexOf(tab);
            let nextIndex: number;
            if (event.key === "ArrowLeft") {
              nextIndex = (index - 1 + tabs.length) % tabs.length;
            } else if (event.key === "ArrowRight") {
              nextIndex = (index + 1) % tabs.length;
            } else if (event.key === "Home") {
              nextIndex = 0;
            } else {
              nextIndex = tabs.length - 1;
            }
            const next = tabs[nextIndex];
            activateTab(next.id);
            tabBar
              .querySelector<HTMLElement>(
                `.notepad-tab[data-tab-id="${next.id}"] .notepad-tab-button`,
              )
              ?.focus();
          }
        });
        tabBar.append(item);
      }
    };

    const renderRecent = (): void => {
      recentSelect.replaceChildren();
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = t("notepad.recentPlaceholder");
      recentSelect.append(placeholder);
      for (const recentPath of recentFiles) {
        const option = document.createElement("option");
        option.value = recentPath;
        option.textContent = recentPath.toUpperCase();
        recentSelect.append(option);
      }
      recentSelect.value = "";
    };

    const addRecent = (filePath: string): void => {
      if (filePath === "") {
        return;
      }
      const lower = filePath.toLowerCase();
      recentFiles = [
        filePath,
        ...recentFiles.filter((entry) => entry.toLowerCase() !== lower),
      ].slice(0, RECENT_LIMIT);
      persistRecentFiles(ctx.storage, recentFiles);
      renderRecent();
    };

    const activateTab = (tabId: string): void => {
      if (tabId === activeTabId) {
        return;
      }
      const next = tabs.find((tab) => tab.id === tabId);
      if (!next) {
        return;
      }
      syncActiveTabFromEditor();
      activeTabId = next.id;
      editor.value = next.value;
      pathInput.value = next.path;
      closeSearch();
      updateLineNumbers();
      setStatus(() => t("notepad.opened", { path: next.path.toUpperCase() }));
      updateTitle();
      updateDirtyUi();
      updateMarkdownUi();
    };

    const requestCloseTab = (tabId: string): void => {
      const tab = tabs.find((entry) => entry.id === tabId);
      if (!tab) {
        return;
      }
      const performClose = (): void => {
        if (tabs.length === 1) {
          const fresh = createTab(NEW_DOCUMENT_PATH, "", true);
          tabs.splice(0, tabs.length, fresh);
          activeTabId = fresh.id;
          editor.value = "";
          pathInput.value = fresh.path;
          closeSearch();
          updateLineNumbers();
          setStatus(() => t("notepad.newDocument"));
          updateTitle();
          updateDirtyUi();
          updateMarkdownUi();
          editor.focus();
          return;
        }
        const index = tabs.indexOf(tab);
        const wasActive = tab.id === activeTabId;
        tabs.splice(index, 1);
        if (wasActive) {
          const next = tabs[Math.min(index, tabs.length - 1)];
          activeTabId = next.id;
          editor.value = next.value;
          pathInput.value = next.path;
          closeSearch();
          updateLineNumbers();
        }
        setStatus(() => t("notepad.tabClosed", { name: tabName(tab) }));
        updateTitle();
        updateDirtyUi();
        updateMarkdownUi();
        editor.focus();
      };

      if (!isTabDirty(tab)) {
        performClose();
        return;
      }
      void (async () => {
        const confirmed = await ctx.dialogs.confirm({
          title: t("notepad.unsavedTitle"),
          message: t("notepad.closeTabMessage", { name: tabName(tab) }),
          okLabel: t("notepad.discard"),
          cancelLabel: t("common.cancel"),
          anchor: root,
          classPrefix: "notepad",
        });
        if (confirmed) {
          performClose();
        }
      })();
    };

    const openSearch = (focus: "find" | "replace"): void => {
      searchPanel.hidden = false;
      const selection = editor.value.slice(
        editor.selectionStart,
        editor.selectionEnd,
      );
      if (focus === "find" && selection !== "" && !selection.includes("\n")) {
        findInput.value = selection;
      }
      if (focus === "replace") {
        replaceInput.focus();
        replaceInput.select();
      } else {
        findInput.focus();
        findInput.select();
      }
    };

    const findMatch = (query: string, backwards: boolean): boolean => {
      const text = editor.value;
      let index = -1;
      if (backwards) {
        if (editor.selectionStart > 0) {
          index = text.lastIndexOf(query, editor.selectionStart - 1);
        }
        if (index === -1) {
          index = text.lastIndexOf(query);
        }
      } else {
        index = text.indexOf(query, editor.selectionEnd);
        if (index === -1) {
          index = text.indexOf(query);
        }
      }
      if (index === -1) {
        return false;
      }
      editor.setSelectionRange(index, index + query.length);
      return true;
    };

    const findNext = (backwards: boolean): void => {
      const query = findInput.value;
      if (query === "") {
        setStatus(() => t("notepad.searchEmpty"));
        findInput.focus();
        return;
      }
      const previousFocus =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      if (!findMatch(query, backwards)) {
        setStatus(() => t("notepad.notFound", { query }));
        return;
      }
      editor.focus();
      if (
        previousFocus !== null &&
        previousFocus !== editor &&
        root.contains(previousFocus)
      ) {
        previousFocus.focus();
      }
      setStatus(() => t("notepad.found", { query }));
    };

    /**
     * Record the pre-edit value for the active tab and make the manual edit
     * undoable. Programmatic replacements do not fire `input` events.
     */
    const pushHistory = (tab: NotepadTab, previous: string): void => {
      if (tab.undo[tab.undo.length - 1] !== previous) {
        tab.undo.push(previous);
      }
      if (tab.undo.length > MAX_UNDO) {
        tab.undo.shift();
      }
      tab.redo.length = 0;
    };

    const recordEdit = (previous: string): void => {
      const tab = getActiveTab();
      if (previous === editor.value) {
        return;
      }
      pushHistory(tab, previous);
      tab.value = editor.value;
    };

    const applyHistoryValue = (tab: NotepadTab, value: string): void => {
      tab.value = value;
      editor.value = value;
      const end = value.length;
      editor.setSelectionRange(end, end);
      updateLineNumbers();
      updateDirtyUi();
    };

    const undo = (): void => {
      const tab = getActiveTab();
      syncActiveTabFromEditor();
      const previous = tab.undo.pop();
      if (previous === undefined) {
        setStatus(() => t("notepad.nothingToUndo"));
        return;
      }
      tab.redo.push(tab.value);
      applyHistoryValue(tab, previous);
      setStatus(() => t("notepad.undone"));
      editor.focus();
    };

    const redo = (): void => {
      const tab = getActiveTab();
      syncActiveTabFromEditor();
      const next = tab.redo.pop();
      if (next === undefined) {
        setStatus(() => t("notepad.nothingToRedo"));
        return;
      }
      tab.undo.push(tab.value);
      applyHistoryValue(tab, next);
      setStatus(() => t("notepad.redone"));
      editor.focus();
    };

    const replaceOne = (): void => {
      const query = findInput.value;
      if (query === "") {
        setStatus(() => t("notepad.searchEmpty"));
        findInput.focus();
        return;
      }
      let start = editor.selectionStart;
      let end = editor.selectionEnd;
      if (editor.value.slice(start, end) !== query) {
        if (!findMatch(query, false)) {
          setStatus(() => t("notepad.notFound", { query }));
          return;
        }
        start = editor.selectionStart;
        end = editor.selectionEnd;
      }
      const before = editor.value;
      editor.setRangeText(replaceInput.value, start, end, "end");
      if (editor.value === before) {
        setStatus(() => t("notepad.noChange"));
        return;
      }
      recordEdit(before);
      updateLineNumbers();
      updateDirtyUi();
      setStatus(() => t("notepad.replacedOne"));
    };

    const replaceAll = (): void => {
      const query = findInput.value;
      if (query === "") {
        setStatus(() => t("notepad.searchEmpty"));
        findInput.focus();
        return;
      }
      const parts = editor.value.split(query);
      if (parts.length === 1) {
        setStatus(() => t("notepad.notFound", { query }));
        return;
      }
      const count = parts.length - 1;
      const nextValue = parts.join(replaceInput.value);
      if (nextValue !== editor.value) {
        const before = editor.value;
        editor.value = nextValue;
        recordEdit(before);
        updateLineNumbers();
        updateDirtyUi();
      }
      setStatus(() =>
        count === 1
          ? t("notepad.replacedOne")
          : t("notepad.replacedMany", { count }),
      );
    };

    const openPath = async (rawPath: string): Promise<void> => {
      const pathResult = ctx.vfs.normalize(rawPath, "c:\\");
      if (!pathResult.ok) {
        setStatus(() => formatVfsError(pathResult.error));
        return;
      }
      const contentResult = await ctx.vfs.readFile(pathResult.value);
      if (!contentResult.ok) {
        setStatus(() => formatVfsError(contentResult.error));
        return;
      }
      const existing = tabs.find(
        (tab) =>
          tab.loaded &&
          tab.path.toLowerCase() === pathResult.value.toLowerCase(),
      );
      if (existing) {
        activateTab(existing.id);
        addRecent(pathResult.value);
        setStatus(() =>
          t("notepad.opened", { path: pathResult.value.toUpperCase() }),
        );
        editor.focus();
        return;
      }
      syncActiveTabFromEditor();
      // Keep the user's spelling/casing for display and save targets; the VFS
      // itself normalizes case while reading and writing.
      // A window that still shows only the pristine start tab reuses it, so
      // launching with a file does not leave an empty "README.TXT" tab behind.
      const pristine =
        tabs.length === 1 &&
        !tabs[0].loaded &&
        tabs[0].value === "" &&
        tabs[0].savedValue === ""
          ? tabs[0]
          : null;
      let tab: NotepadTab;
      if (pristine) {
        pristine.path = rawPath;
        pristine.value = contentResult.value;
        pristine.savedValue = contentResult.value;
        pristine.undo = [];
        pristine.redo = [];
        pristine.loaded = true;
        tab = pristine;
      } else {
        tab = createTab(rawPath, contentResult.value, true);
        tabs.push(tab);
      }
      activeTabId = tab.id;
      editor.value = tab.value;
      pathInput.value = tab.path;
      closeSearch();
      updateLineNumbers();
      addRecent(pathResult.value);
      setStatus(() =>
        t("notepad.opened", { path: pathResult.value.toUpperCase() }),
      );
      updateTitle();
      updateDirtyUi();
      updateMarkdownUi();
      editor.focus();
    };

    const requestOpen = (rawPath: string): void => {
      void openPath(rawPath);
    };

    const openFile = async (): Promise<void> => {
      const chosen = await ctx.dialogs.openFile({
        title: t("notepad.open"),
        startPath: pathInput.value,
        pathAria: t("notepad.filePathAria"),
        anchor: root,
        classPrefix: "notepad",
      });
      if (chosen !== null) {
        requestOpen(chosen);
      }
    };

    const saveFile = async (): Promise<void> => {
      syncActiveTabFromEditor();
      const pathResult = ctx.vfs.normalize(pathInput.value, "c:\\");
      if (!pathResult.ok) {
        setStatus(() => formatVfsError(pathResult.error));
        return;
      }
      const tab = getActiveTab();
      const writeResult = await ctx.vfs.writeFile(
        pathResult.value,
        editor.value,
      );
      if (!writeResult.ok) {
        setStatus(() => formatVfsError(writeResult.error));
        return;
      }
      tab.path = pathInput.value;
      tab.loaded = true;
      tab.savedValue = tab.value;
      addRecent(pathResult.value);
      setStatus(() =>
        t("notepad.saved", { path: pathResult.value.toUpperCase() }),
      );
      updateTitle();
      updateDirtyUi();
      updateMarkdownUi();
    };

    const promptSaveAs = async (): Promise<void> => {
      const chosen = await ctx.dialogs.saveFile({
        title: t("notepad.saveAs"),
        message: t("notepad.saveAsMessage"),
        startPath: pathInput.value,
        pathAria: t("notepad.filePathAria"),
        anchor: root,
        classPrefix: "notepad",
      });
      if (chosen === null) {
        return;
      }
      syncActiveTabFromEditor();
      pathInput.value = chosen;
      await saveFile();
      editor.focus();
    };

    const requestNew = (): void => {
      syncActiveTabFromEditor();
      const tab = createTab(NEW_DOCUMENT_PATH, "", true);
      tabs.push(tab);
      activeTabId = tab.id;
      editor.value = "";
      pathInput.value = tab.path;
      closeSearch();
      updateLineNumbers();
      setStatus(() => t("notepad.newDocument"));
      updateTitle();
      updateDirtyUi();
      updateMarkdownUi();
      editor.focus();
    };

    const setWrap = (enabled: boolean): void => {
      editor.wrap = enabled ? "soft" : "off";
      updateLineNumbers();
      setStatus(() => (enabled ? t("notepad.wrapOn") : t("notepad.wrapOff")));
    };

    let fifToken = 0;
    let fifRunning = false;
    let fifStatusRender: () => string = () => t("notepad.fifIdle");

    const setFifStatus = (render: () => string): void => {
      fifStatusRender = render;
      fifStatus.textContent = render();
    };

    const setFifRunning = (running: boolean): void => {
      fifRunning = running;
      fifCancelButton.disabled = !running;
      fifSearchButton.disabled = running;
      fifQuery.disabled = running;
      fifScope.disabled = running;
    };

    const cancelFindInFiles = (): void => {
      if (!fifRunning) {
        return;
      }
      fifToken += 1;
      setFifRunning(false);
      setFifStatus(() => t("notepad.fifCancelled"));
    };

    const openFifPanel = (): void => {
      fifPanel.hidden = false;
      fifQuery.focus();
      fifQuery.select();
    };

    const closeFifPanel = (): void => {
      if (fifRunning) {
        cancelFindInFiles();
      }
      fifPanel.hidden = true;
      editor.focus();
    };

    const collectFiles = async (
      dirPath: string,
      token: number,
      files: string[],
    ): Promise<void> => {
      const listing = await ctx.vfs.ls(dirPath);
      if (!listing.ok || token !== fifToken) {
        return;
      }
      for (const entry of listing.value) {
        if (token !== fifToken) {
          return;
        }
        if (entry.name.toLowerCase() === ".deskweb-recycle") {
          continue;
        }
        const separator = dirPath.endsWith("\\") ? "" : "\\";
        const childPath = `${dirPath}${separator}${entry.name}`;
        if (entry.type === "dir") {
          await collectFiles(childPath, token, files);
        } else {
          files.push(childPath);
        }
      }
    };

    const renderFifResults = (results: FindInFilesResult[]): void => {
      fifResults.replaceChildren();
      for (const result of results) {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "notepad-fif-result";
        button.dataset.path = result.path;
        button.dataset.line = String(result.line);
        button.textContent = `${result.path}:${result.line}: ${result.snippet}`;
        button.addEventListener("click", () => {
          void openFindResult(result);
        });
        item.append(button);
        fifResults.append(item);
      }
    };

    const openFindResult = async (result: FindInFilesResult): Promise<void> => {
      await openPath(result.path);
      const tab = getActiveTab();
      if (tab.path.toLowerCase() !== result.path.toLowerCase()) {
        return;
      }
      if (tab.preview) {
        tab.preview = false;
        updateMarkdownUi();
      }
      const lines = editor.value.split("\n");
      const targetLine = Math.min(Math.max(result.line, 1), lines.length);
      const before = lines.slice(0, targetLine - 1).join("\n");
      const start = targetLine === 1 ? 0 : before.length + 1;
      const lineText = lines[targetLine - 1] ?? "";
      editor.focus();
      editor.setSelectionRange(start, start + lineText.length);
      editor.scrollTop = Math.max(0, (targetLine - 1) * LINE_HEIGHT);
      gutter.scrollTop = editor.scrollTop;
      updateLineNumbers();
      setStatus(() =>
        t("notepad.fifOpened", {
          path: result.path.toUpperCase(),
          line: String(targetLine),
        }),
      );
    };

    const runFindInFiles = async (): Promise<void> => {
      const query = fifQuery.value;
      if (query === "") {
        setFifStatus(() => t("notepad.fifEmpty"));
        fifQuery.focus();
        return;
      }
      const requested =
        fifScope.value === "root" ? "c:\\" : directoryName(getActiveTab().path);
      const normalized = ctx.vfs.normalize(requested, "c:\\");
      const scope = normalized.ok ? normalized.value : "c:\\";
      fifToken += 1;
      const token = fifToken;
      setFifRunning(true);
      renderFifResults([]);
      setFifStatus(() => t("notepad.fifSearching"));

      const files: string[] = [];
      await collectFiles(scope, token, files);
      if (token !== fifToken) {
        return;
      }

      const results: FindInFilesResult[] = [];
      const needle = query.toLowerCase();
      let truncated = false;
      files: for (const file of files) {
        if (token !== fifToken) {
          return;
        }
        if (hasBinaryExtension(file)) {
          continue;
        }
        const read = await ctx.vfs.readBinary(file);
        if (token !== fifToken) {
          return;
        }
        if (!read.ok) {
          continue;
        }
        const bytes = new Uint8Array(read.value);
        if (hasNulByte(bytes)) {
          continue;
        }
        const lines = decodeUtf8(bytes).split("\n");
        for (let index = 0; index < lines.length; index += 1) {
          if (!lines[index].toLowerCase().includes(needle)) {
            continue;
          }
          if (results.length >= FIND_IN_FILES_LIMIT) {
            truncated = true;
            break files;
          }
          results.push({
            path: file,
            line: index + 1,
            snippet: lines[index].trim().slice(0, 200),
          });
        }
      }

      if (token !== fifToken) {
        return;
      }
      setFifRunning(false);
      renderFifResults(results);
      if (results.length === 0) {
        setFifStatus(() => t("notepad.fifNone"));
      } else if (truncated) {
        setFifStatus(() =>
          t("notepad.fifTruncated", { count: results.length }),
        );
      } else {
        setFifStatus(() => t("notepad.fifCount", { count: results.length }));
      }
    };

    renderRecent();
    updateLineNumbers();
    renderTabs();
    updateTitle();
    updateDirtyUi();
    updateMarkdownUi();

    newButton.addEventListener("click", () => {
      requestNew();
    });
    openButton.addEventListener("click", () => {
      void openFile();
    });
    saveButton.addEventListener("click", () => {
      void saveFile();
    });
    saveAsButton.addEventListener("click", () => {
      void promptSaveAs();
    });
    undoButton.addEventListener("click", () => {
      undo();
    });
    redoButton.addEventListener("click", () => {
      redo();
    });
    recentSelect.addEventListener("change", () => {
      const selected = recentSelect.value;
      if (selected === "") {
        return;
      }
      requestOpen(selected);
      recentSelect.value = "";
    });
    findToggle.addEventListener("click", () => {
      openSearch("find");
    });
    replaceToggle.addEventListener("click", () => {
      openSearch("replace");
    });
    findInFilesButton.addEventListener("click", () => {
      openFifPanel();
    });
    fifSearchButton.addEventListener("click", () => {
      void runFindInFiles();
    });
    fifCancelButton.addEventListener("click", () => {
      cancelFindInFiles();
    });
    fifCloseButton.addEventListener("click", () => {
      closeFifPanel();
    });
    fifQuery.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void runFindInFiles();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeFifPanel();
      }
    });
    viewSourceButton.addEventListener("click", () => {
      setPreview(false);
    });
    viewPreviewButton.addEventListener("click", () => {
      setPreview(true);
    });
    wrapCheckbox.addEventListener("change", () => {
      setWrap(wrapCheckbox.checked);
    });
    findPrevButton.addEventListener("click", () => {
      findNext(true);
    });
    findNextButton.addEventListener("click", () => {
      findNext(false);
    });
    replaceOneButton.addEventListener("click", () => {
      replaceOne();
    });
    replaceAllButton.addEventListener("click", () => {
      replaceAll();
    });
    searchCloseButton.addEventListener("click", () => {
      closeSearch();
      editor.focus();
    });
    findInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        findNext(event.shiftKey);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeSearch();
        editor.focus();
      }
    });
    replaceInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        replaceOne();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeSearch();
        editor.focus();
      }
    });
    pathInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void openFile();
      }
    });
    editor.addEventListener("input", () => {
      const tab = getActiveTab();
      const previous = tab.value;
      const next = editor.value;
      if (next !== previous) {
        pushHistory(tab, previous);
        tab.value = next;
      }
      updateLineNumbers();
      setStatus(() => t("notepad.modified"));
      updateDirtyUi();
    });
    editor.addEventListener("scroll", () => {
      gutter.scrollTop = editor.scrollTop;
    });
    root.addEventListener("keydown", (event) => {
      const ctrl = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (event.defaultPrevented) {
        return;
      }
      if (ctrl && !event.altKey) {
        if (key === "n") {
          event.preventDefault();
          requestNew();
          return;
        }
        if (key === "o") {
          event.preventDefault();
          void openFile();
          return;
        }
        if (key === "s") {
          event.preventDefault();
          if (event.shiftKey) {
            void promptSaveAs();
          } else {
            void saveFile();
          }
          return;
        }
        if (key === "z" && event.shiftKey) {
          event.preventDefault();
          redo();
          return;
        }
        if (key === "z") {
          event.preventDefault();
          undo();
          return;
        }
        if (key === "y") {
          event.preventDefault();
          redo();
          return;
        }
        if (key === "f") {
          event.preventDefault();
          if (event.shiftKey) {
            openFifPanel();
          } else {
            openSearch("find");
          }
          return;
        }
        if (key === "h") {
          event.preventDefault();
          openSearch("replace");
          return;
        }
      }
      if (event.key === "Escape" && !searchPanel.hidden) {
        event.preventDefault();
        closeSearch();
        editor.focus();
        return;
      }
      if (event.key === "Escape" && !fifPanel.hidden) {
        event.preventDefault();
        closeFifPanel();
      }
    });

    const onWindowResize = (): void => {
      updateLineNumbers();
    };
    window.addEventListener("resize", onWindowResize);
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        updateLineNumbers();
      });
      resizeObserver.observe(editorArea);
      resizeObserver.observe(editor);
    }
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
      const path = readFileDragPath(event.dataTransfer);
      if (path === null) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      requestOpen(path);
    });

    return {
      root,
      dispose() {
        window.removeEventListener("resize", onWindowResize);
        resizeObserver?.disconnect();
      },
      onFocus: () => {
        editor.focus();
        updateLineNumbers();
      },
      onLanguageChange: () => {
        pathLabel.textContent = t("notepad.fileLabel");
        pathInput.setAttribute("aria-label", t("notepad.filePathAria"));
        newButton.textContent = t("notepad.new");
        openButton.textContent = t("notepad.open");
        saveButton.textContent = t("notepad.save");
        saveAsButton.textContent = t("notepad.saveAs");
        undoButton.textContent = t("notepad.undo");
        redoButton.textContent = t("notepad.redo");
        tabBar.setAttribute("aria-label", t("notepad.tabsAria"));
        findToggle.textContent = t("notepad.find");
        replaceToggle.textContent = t("notepad.replace");
        findInFilesButton.textContent = t("notepad.findInFiles");
        fifPanel.setAttribute("aria-label", t("notepad.fifPanelAria"));
        fifQuery.placeholder = t("notepad.fifQueryPlaceholder");
        fifQuery.setAttribute("aria-label", t("notepad.fifQueryAria"));
        fifScope.setAttribute("aria-label", t("notepad.fifScopeAria"));
        fifScopeCurrent.textContent = t("notepad.fifScopeCurrent");
        fifScopeRoot.textContent = t("notepad.fifScopeRoot");
        fifSearchButton.textContent = t("notepad.fifSearch");
        fifCancelButton.textContent = t("notepad.fifCancel");
        fifCloseButton.textContent = t("notepad.close");
        fifResults.setAttribute("aria-label", t("notepad.fifResultsAria"));
        fifStatus.textContent = fifStatusRender();
        viewSourceButton.textContent = t("notepad.source");
        viewPreviewButton.textContent = t("notepad.preview");
        preview.setAttribute("aria-label", t("notepad.previewAria"));
        wrapCheckbox.setAttribute("aria-label", t("notepad.wrapAria"));
        wrapText.textContent = t("notepad.wrap");
        recentLabel.textContent = t("notepad.recent");
        recentSelect.setAttribute("aria-label", t("notepad.recentAria"));
        const recentPlaceholder =
          recentSelect.querySelector<HTMLOptionElement>('option[value=""]');
        if (recentPlaceholder) {
          recentPlaceholder.textContent = t("notepad.recentPlaceholder");
        }
        findInput.placeholder = t("notepad.findPlaceholder");
        findInput.setAttribute("aria-label", t("notepad.findAria"));
        findPrevButton.textContent = t("notepad.prev");
        findNextButton.textContent = t("notepad.next");
        replaceInput.placeholder = t("notepad.replaceWithPlaceholder");
        replaceInput.setAttribute("aria-label", t("notepad.replaceWithAria"));
        replaceOneButton.textContent = t("notepad.replace");
        replaceAllButton.textContent = t("notepad.replaceAll");
        searchCloseButton.textContent = t("notepad.close");
        editor.setAttribute("aria-label", t("notepad.documentAria"));
        dirtyBadge.textContent = t("notepad.modified");
        renderRecent();
        renderTabs();
        updateMarkdownUi();
        updateTitle();
        statusText.textContent = renderStatus();
      },
      onArgs: (args) => {
        const path = filePathFromArgs(args);
        if (path) {
          requestOpen(path);
        }
      },
    };
  },
};
