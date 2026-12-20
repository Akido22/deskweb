import type { AppDefinition } from "../kernel/apps";
import { formatVfsError } from "../shell/format";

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

/** Notepad: open and save UTF-8 text files through the VFS. */
export const notepadApp: AppDefinition = {
  id: "notepad",
  title: "Notepad",
  icon: "📝",
  defaultSize: { w: 520, h: 380 },
  minSize: { w: 320, h: 220 },
  resizable: true,
  singleton: true,
  create(ctx) {
    const root = document.createElement("div");
    root.className = "app-root app-notepad";

    const toolbar = document.createElement("div");
    toolbar.className = "notepad-toolbar";

    const pathLabel = document.createElement("span");
    pathLabel.className = "notepad-label";
    pathLabel.textContent = "File:";

    const pathInput = document.createElement("input");
    pathInput.className = "notepad-path";
    pathInput.type = "text";
    pathInput.value = "C:\\DESKWEB\\DOCS\\README.TXT";
    pathInput.spellcheck = false;
    pathInput.setAttribute("aria-label", "File path");

    const openButton = document.createElement("button");
    openButton.type = "button";
    openButton.className = "app-button notepad-open";
    openButton.textContent = "Open";

    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.className = "app-button notepad-save";
    saveButton.textContent = "Save";

    toolbar.append(pathLabel, pathInput, openButton, saveButton);

    const editor = document.createElement("textarea");
    editor.className = "notepad-editor";
    editor.spellcheck = false;
    editor.setAttribute("aria-label", "Document");

    const status = document.createElement("div");
    status.className = "notepad-status";
    status.textContent = "Ready";

    root.append(toolbar, editor, status);

    const setStatus = (message: string): void => {
      status.textContent = message;
    };

    const openPath = async (rawPath: string): Promise<void> => {
      pathInput.value = rawPath;
      const pathResult = ctx.vfs.normalize(rawPath, "c:\\");
      if (!pathResult.ok) {
        setStatus(formatVfsError(pathResult.error));
        return;
      }
      const contentResult = await ctx.vfs.readFile(pathResult.value);
      if (!contentResult.ok) {
        setStatus(formatVfsError(contentResult.error));
        return;
      }
      editor.value = contentResult.value;
      setStatus(`Opened ${pathResult.value.toUpperCase()}`);
    };

    const openFile = async (): Promise<void> => {
      await openPath(pathInput.value);
    };

    const saveFile = async (): Promise<void> => {
      const pathResult = ctx.vfs.normalize(pathInput.value, "c:\\");
      if (!pathResult.ok) {
        setStatus(formatVfsError(pathResult.error));
        return;
      }
      const writeResult = await ctx.vfs.writeFile(
        pathResult.value,
        editor.value,
      );
      if (!writeResult.ok) {
        setStatus(formatVfsError(writeResult.error));
        return;
      }
      setStatus(`Saved ${pathResult.value.toUpperCase()}`);
    };

    openButton.addEventListener("click", () => {
      void openFile();
    });
    saveButton.addEventListener("click", () => {
      void saveFile();
    });
    pathInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void openFile();
      }
    });
    root.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveFile();
      }
    });

    return {
      root,
      onFocus: () => {
        editor.focus();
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
