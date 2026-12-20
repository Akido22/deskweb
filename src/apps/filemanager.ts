import type { AppDefinition } from "../kernel/apps";
import { FILE_OPEN_EVENT, kernelBus } from "../kernel/bus";
import { formatVfsError } from "../shell/format";
import type { DirEntry } from "../vfs";

interface TreeFolder {
  path: string;
  name: string;
  depth: number;
}

const ROOT_PATH = "c:\\";

function parentPath(path: string): string {
  if (path === ROOT_PATH) {
    return ROOT_PATH;
  }
  const parts = path
    .replace(/^c:\\/i, "")
    .split("\\")
    .filter((part) => part.length > 0);
  parts.pop();
  return parts.length === 0 ? ROOT_PATH : `c:\\${parts.join("\\")}`;
}

function childPath(parent: string, name: string): string {
  return parent.endsWith("\\") ? `${parent}${name}` : `${parent}\\${name}`;
}

/** File Manager: folder tree, directory listing, file preview and mutations. */
export const fileManagerApp: AppDefinition = {
  id: "fm",
  title: "File Manager",
  icon: "📁",
  defaultSize: { w: 680, h: 460 },
  minSize: { w: 480, h: 320 },
  resizable: true,
  singleton: true,
  create(ctx) {
    const root = document.createElement("div");
    root.className = "app-root app-fm";

    const toolbar = document.createElement("div");
    toolbar.className = "fm-toolbar";

    const upButton = document.createElement("button");
    upButton.type = "button";
    upButton.className = "app-button fm-up";
    upButton.textContent = "Up";

    const pathLabel = document.createElement("span");
    pathLabel.className = "fm-path";
    pathLabel.textContent = ROOT_PATH.toUpperCase();

    const spacer = document.createElement("span");
    spacer.className = "fm-spacer";

    const nameInput = document.createElement("input");
    nameInput.className = "fm-name-input";
    nameInput.type = "text";
    nameInput.placeholder = "New folder";
    nameInput.spellcheck = false;
    nameInput.setAttribute("aria-label", "New folder name");

    const mkdirButton = document.createElement("button");
    mkdirButton.type = "button";
    mkdirButton.className = "app-button fm-mkdir";
    mkdirButton.textContent = "New Folder";

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "app-button fm-delete";
    deleteButton.textContent = "Delete";

    toolbar.append(
      upButton,
      pathLabel,
      spacer,
      nameInput,
      mkdirButton,
      deleteButton,
    );

    const body = document.createElement("div");
    body.className = "fm-body";

    const tree = document.createElement("div");
    tree.className = "fm-tree";
    tree.setAttribute("role", "tree");
    tree.setAttribute("aria-label", "Folders");

    const content = document.createElement("div");
    content.className = "fm-content";

    const list = document.createElement("div");
    list.className = "fm-list";

    const preview = document.createElement("pre");
    preview.className = "fm-preview";

    content.append(list, preview);
    body.append(tree, content);

    const status = document.createElement("div");
    status.className = "fm-status";
    status.textContent = "Ready";

    root.append(toolbar, body, status);

    let currentPath = ROOT_PATH;
    let entries: DirEntry[] = [];
    let selected: DirEntry | null = null;
    let selectedRow: HTMLButtonElement | null = null;

    const setStatus = (message: string): void => {
      status.textContent = message;
    };

    const resolveEntry = (entry: DirEntry): string => {
      const normalized = ctx.vfs.normalize(entry.name, currentPath);
      return normalized.ok ? normalized.value : childPath(currentPath, entry.name);
    };

    const clearPreview = (): void => {
      preview.textContent = "";
    };

    const showPreview = async (entry: DirEntry): Promise<void> => {
      if (entry.type === "dir") {
        preview.textContent = "Directory";
        return;
      }
      const contentResult = await ctx.vfs.readFile(resolveEntry(entry));
      if (!contentResult.ok) {
        preview.textContent = formatVfsError(contentResult.error);
        return;
      }
      preview.textContent = contentResult.value;
    };

    const clearSelection = (): void => {
      selectedRow?.classList.remove("fm-entry-selected");
      selectedRow = null;
      selected = null;
    };

    const selectEntry = (entry: DirEntry, row: HTMLButtonElement): void => {
      if (selectedRow !== row) {
        selectedRow?.classList.remove("fm-entry-selected");
        selectedRow = row;
      }
      row.classList.add("fm-entry-selected");
      selected = entry;
      void showPreview(entry);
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

    const renderTree = async (): Promise<void> => {
      const folders: TreeFolder[] = [];
      await collectFolders(ROOT_PATH, 1, folders);
      tree.replaceChildren();

      const addNode = (
        label: string,
        path: string,
        depth: number,
      ): void => {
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
          if (entry.type === "dir") {
            void navigate(resolveEntry(entry));
          } else {
            kernelBus.emit(FILE_OPEN_EVENT, {
              path: resolveEntry(entry),
            });
          }
        });
        list.append(row);
      }
    };

    const refresh = async (): Promise<void> => {
      pathLabel.textContent = currentPath.toUpperCase();
      upButton.disabled = currentPath === ROOT_PATH;
      clearSelection();
      clearPreview();

      const result = await ctx.vfs.ls(currentPath);
      if (!result.ok) {
        entries = [];
        setStatus(formatVfsError(result.error));
      } else {
        entries = result.value;
        setStatus(
          `${entries.length} item(s) in ${currentPath.toUpperCase()}`,
        );
      }
      renderList();
      await renderTree();
    };

    const navigate = async (path: string): Promise<void> => {
      const normalized = ctx.vfs.normalize(path, currentPath);
      if (!normalized.ok) {
        setStatus(formatVfsError(normalized.error));
        return;
      }
      const stat = await ctx.vfs.stat(normalized.value);
      if (!stat.ok) {
        setStatus(formatVfsError(stat.error));
        return;
      }
      if (stat.value.type !== "dir") {
        setStatus(`Not a directory: ${normalized.value}`);
        return;
      }
      currentPath = normalized.value;
      await refresh();
    };

    upButton.addEventListener("click", () => {
      if (currentPath !== ROOT_PATH) {
        void navigate(parentPath(currentPath));
      }
    });

    const createFolder = async (): Promise<void> => {
      const name = nameInput.value.trim();
      if (name.length === 0) {
        setStatus("Enter a folder name");
        return;
      }
      const pathResult = ctx.vfs.normalize(name, currentPath);
      if (!pathResult.ok) {
        setStatus(formatVfsError(pathResult.error));
        return;
      }
      const rawTarget = /^[cC]:\\/.test(name)
        ? name
        : childPath(currentPath, name);
      const result = await ctx.vfs.mkdir(rawTarget);
      if (!result.ok) {
        setStatus(formatVfsError(result.error));
        return;
      }
      nameInput.value = "";
      setStatus(`Created ${pathResult.value.toUpperCase()}`);
      await refresh();
    };

    mkdirButton.addEventListener("click", () => {
      void createFolder();
    });
    nameInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void createFolder();
      }
    });

    deleteButton.addEventListener("click", () => {
      if (!selected) {
        setStatus("Select an item to delete");
        return;
      }
      const target = selected;
      const path = resolveEntry(target);
      void (async () => {
        const result = await ctx.vfs.rm(path, {
          recursive: target.type === "dir",
        });
        if (!result.ok) {
          setStatus(formatVfsError(result.error));
          return;
        }
        setStatus(`Deleted ${path.toUpperCase()}`);
        await refresh();
      })();
    });

    void refresh();
    return { root };
  },
};
