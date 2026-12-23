import type { AppDefinition } from "../kernel/apps";
import { formatVfsError } from "../shell/format";
import { t } from "../i18n";
import type { AppStorage } from "../kernel/services";
import { hasFileDrag, readFileDragPath } from "../kernel/file-drag";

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

/** Notepad: open and save UTF-8 text files through the VFS. */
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

    toolbar.append(
      pathLabel,
      pathInput,
      newButton,
      openButton,
      saveButton,
      saveAsButton,
    );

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
    searchCloseButton.className = "app-button notepad-search-close";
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

    const editorArea = document.createElement("div");
    editorArea.className = "notepad-editor-area";

    const gutter = document.createElement("div");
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

    root.append(toolbar, options, searchPanel, editorArea, status);

    let dirty = false;
    let recentFiles = loadRecentFiles(ctx.storage);
    let renderStatus: () => string = () => t("notepad.ready");

    const setStatus = (render: () => string): void => {
      renderStatus = render;
      statusText.textContent = render();
    };

    const setDirty = (value: boolean): void => {
      dirty = value;
      root.dataset.dirty = value ? "true" : "false";
      dirtyBadge.hidden = !value;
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

    const resetDocument = (): void => {
      editor.value = "";
      setDirty(false);
      pathInput.value = NEW_DOCUMENT_PATH;
      closeSearch();
      updateLineNumbers();
      setStatus(() => t("notepad.newDocument"));
      editor.focus();
    };

    const openPath = async (rawPath: string): Promise<void> => {
      pathInput.value = rawPath;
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
      editor.value = contentResult.value;
      setDirty(false);
      updateLineNumbers();
      addRecent(pathResult.value);
      setStatus(() =>
        t("notepad.opened", { path: pathResult.value.toUpperCase() }),
      );
    };

    const confirmDiscard = async (): Promise<boolean> => {
      if (!dirty) {
        return true;
      }
      return ctx.dialogs.confirm({
        title: t("notepad.unsavedTitle"),
        message: t("notepad.discardMessage"),
        okLabel: t("notepad.discard"),
        cancelLabel: t("common.cancel"),
        anchor: root,
        classPrefix: "notepad",
      });
    };

    const requestOpen = (rawPath: string): void => {
      if (!dirty) {
        void openPath(rawPath);
        return;
      }
      void (async () => {
        if (!(await confirmDiscard())) {
          return;
        }
        await openPath(rawPath);
      })();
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
      const pathResult = ctx.vfs.normalize(pathInput.value, "c:\\");
      if (!pathResult.ok) {
        setStatus(() => formatVfsError(pathResult.error));
        return;
      }
      const writeResult = await ctx.vfs.writeFile(
        pathResult.value,
        editor.value,
      );
      if (!writeResult.ok) {
        setStatus(() => formatVfsError(writeResult.error));
        return;
      }
      setDirty(false);
      addRecent(pathResult.value);
      setStatus(() =>
        t("notepad.saved", { path: pathResult.value.toUpperCase() }),
      );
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
      pathInput.value = chosen;
      await saveFile();
      editor.focus();
    };

    const requestNew = (): void => {
      if (!dirty) {
        resetDocument();
        return;
      }
      void (async () => {
        if (!(await confirmDiscard())) {
          return;
        }
        resetDocument();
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
      setDirty(true);
      updateLineNumbers();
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
        editor.value = nextValue;
        setDirty(true);
        updateLineNumbers();
      }
      setStatus(() =>
        count === 1
          ? t("notepad.replacedOne")
          : t("notepad.replacedMany", { count }),
      );
    };

    const setWrap = (enabled: boolean): void => {
      editor.wrap = enabled ? "soft" : "off";
      updateLineNumbers();
      setStatus(() => (enabled ? t("notepad.wrapOn") : t("notepad.wrapOff")));
    };

    renderRecent();
    setDirty(false);
    updateLineNumbers();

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
      setDirty(true);
      updateLineNumbers();
      setStatus(() => t("notepad.modified"));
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
        if (key === "f") {
          event.preventDefault();
          openSearch("find");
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
        findToggle.textContent = t("notepad.find");
        replaceToggle.textContent = t("notepad.replace");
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
