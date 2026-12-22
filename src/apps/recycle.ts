import type { AppDefinition } from "../kernel/apps";
import { t } from "../i18n";
import { formatSettingsDateTime } from "../settings/time";
import { formatVfsError } from "../shell/format";
import {
  clearRecycleBin,
  loadRecycleItems,
  restoreAllFromRecycle,
  restoreFromRecycle,
  type RecycleItem,
} from "../vfs/recycle";

/** Recycle Bin: browse deleted items, restore them or empty the bin. */
export const recycleApp: AppDefinition = {
  id: "recycle",
  get title() {
    return t("app.recycle.title");
  },
  icon: "🗑️",
  defaultSize: { w: 600, h: 380 },
  minSize: { w: 460, h: 280 },
  resizable: true,
  singleton: true,
  create(ctx) {
    const doc = document;
    const root = doc.createElement("div");
    root.className = "app-root app-recycle";

    const toolbar = doc.createElement("div");
    toolbar.className = "recycle-toolbar";

    const restoreButton = doc.createElement("button");
    restoreButton.type = "button";
    restoreButton.className = "app-button recycle-restore";
    restoreButton.textContent = t("recycle.restore");
    restoreButton.disabled = true;

    const restoreAllButton = doc.createElement("button");
    restoreAllButton.type = "button";
    restoreAllButton.className = "app-button recycle-restore-all";
    restoreAllButton.textContent = t("recycle.restoreAll");
    restoreAllButton.disabled = true;

    const emptyButton = doc.createElement("button");
    emptyButton.type = "button";
    emptyButton.className = "app-button recycle-empty";
    emptyButton.textContent = t("recycle.empty");
    emptyButton.disabled = true;

    const refreshButton = doc.createElement("button");
    refreshButton.type = "button";
    refreshButton.className = "app-button recycle-refresh";
    refreshButton.textContent = t("common.refresh");

    toolbar.append(restoreButton, restoreAllButton, emptyButton, refreshButton);

    const confirmPanel = doc.createElement("div");
    confirmPanel.className = "recycle-confirm";
    confirmPanel.hidden = true;
    const confirmText = doc.createElement("p");
    confirmText.className = "recycle-confirm-text";
    const confirmButtons = doc.createElement("div");
    confirmButtons.className = "recycle-confirm-buttons";
    const confirmNo = doc.createElement("button");
    confirmNo.type = "button";
    confirmNo.className = "app-button recycle-empty-cancel";
    confirmNo.textContent = t("common.cancel");
    const confirmYes = doc.createElement("button");
    confirmYes.type = "button";
    confirmYes.className = "app-button recycle-empty-confirm";
    confirmYes.textContent = t("recycle.emptyConfirm");
    confirmButtons.append(confirmNo, confirmYes);
    confirmPanel.append(confirmText, confirmButtons);

    const table = doc.createElement("table");
    table.className = "recycle-table";
    const thead = doc.createElement("thead");
    const headerRow = doc.createElement("tr");
    const columnKeys = [
      "recycle.column.name",
      "recycle.column.original",
      "recycle.column.deleted",
      "recycle.column.type",
    ];
    for (const key of columnKeys) {
      const cell = doc.createElement("th");
      cell.textContent = t(key);
      headerRow.append(cell);
    }
    thead.append(headerRow);
    const tbody = doc.createElement("tbody");
    table.append(thead, tbody);

    const emptyMessage = doc.createElement("div");
    emptyMessage.className = "recycle-empty-message";
    emptyMessage.textContent = t("recycle.emptyMessage");

    const status = doc.createElement("div");
    status.className = "recycle-status";
    status.setAttribute("role", "status");
    status.textContent = t("common.ready");

    root.append(toolbar, confirmPanel, table, emptyMessage, status);

    let items: RecycleItem[] = [];
    let selectedId: string | null = null;
    let generation = 0;

    const updateSelection = (): void => {
      const rows = Array.from(
        tbody.querySelectorAll<HTMLTableRowElement>(".recycle-row"),
      );
      for (const row of rows) {
        row.classList.toggle(
          "recycle-row-selected",
          row.dataset["id"] === selectedId,
        );
      }
      restoreButton.disabled = selectedId === null;
      restoreAllButton.disabled = items.length === 0;
      emptyButton.disabled = items.length === 0;
    };

    const hideConfirm = (): void => {
      confirmPanel.hidden = true;
      confirmYes.disabled = false;
    };

    const refresh = async (): Promise<void> => {
      const currentGeneration = (generation += 1);
      const loaded = await loadRecycleItems(ctx.vfs);
      if (currentGeneration !== generation) {
        return;
      }
      items = loaded;
      if (
        selectedId !== null &&
        !items.some((item) => item.id === selectedId)
      ) {
        selectedId = null;
      }
      tbody.replaceChildren();
      for (const item of items) {
        const row = doc.createElement("tr");
        row.className = "recycle-row";
        row.dataset["id"] = item.id;
        row.dataset["name"] = item.name;

        const nameCell = doc.createElement("td");
        nameCell.className = "recycle-name";
        nameCell.textContent = item.name;

        const pathCell = doc.createElement("td");
        pathCell.className = "recycle-original";
        pathCell.textContent = item.originalPath;

        const dateCell = doc.createElement("td");
        dateCell.className = "recycle-deleted";
        dateCell.textContent = formatSettingsDateTime(
          new Date(item.deletedAt),
          true,
        );

        const typeCell = doc.createElement("td");
        typeCell.className = "recycle-type";
        typeCell.textContent =
          item.type === "dir" ? t("recycle.folder") : t("recycle.file");

        row.append(nameCell, pathCell, dateCell, typeCell);
        row.addEventListener("click", () => {
          selectedId = item.id;
          updateSelection();
          status.textContent = t("recycle.selected", { name: item.name });
        });
        row.addEventListener("dblclick", () => {
          selectedId = item.id;
          void restoreSelected();
        });
        tbody.append(row);
      }
      table.hidden = items.length === 0;
      emptyMessage.hidden = items.length > 0;
      if (items.length === 0) {
        hideConfirm();
      }
      if (!confirmPanel.hidden) {
        confirmText.textContent = t("recycle.confirmEmpty", {
          count: items.length,
          items: items.length === 1 ? t("recycle.item") : t("recycle.items"),
        });
      }
      updateSelection();
    };

    const restoreSelected = async (): Promise<void> => {
      if (selectedId === null) {
        status.textContent = t("recycle.selectToRestore");
        return;
      }
      const result = await restoreFromRecycle(ctx.vfs, selectedId);
      if (!result.ok) {
        status.textContent = t("recycle.restoreFailed", {
          error: formatVfsError(result.error),
        });
        return;
      }
      selectedId = null;
      await refresh();
      status.textContent = t("recycle.restored", {
        name: result.value.name,
        path: result.value.originalPath,
      });
    };

    const restoreAll = async (): Promise<void> => {
      const result = await restoreAllFromRecycle(ctx.vfs);
      selectedId = null;
      await refresh();
      if (result.failed.length === 0) {
        const count = result.restored.length;
        status.textContent =
          count === 1
            ? t("recycle.restoredOne")
            : t("recycle.restoredManyItems", { count });
      } else {
        status.textContent = t("recycle.restoredMany", {
          restored: result.restored.length,
          failed: result.failed.length,
          error: result.failed[0]?.message ?? "",
        });
      }
    };

    restoreButton.addEventListener("click", () => {
      void restoreSelected();
    });
    restoreAllButton.addEventListener("click", () => {
      void restoreAll();
    });
    refreshButton.addEventListener("click", () => {
      void refresh().then(() => {
        status.textContent = t("recycle.refreshed");
      });
    });
    emptyButton.addEventListener("click", () => {
      if (items.length === 0) {
        status.textContent = t("recycle.alreadyEmpty");
        return;
      }
      confirmText.textContent = t("recycle.confirmEmpty", {
        count: items.length,
        items: items.length === 1 ? t("recycle.item") : t("recycle.items"),
      });
      confirmPanel.hidden = false;
      confirmYes.focus();
    });
    confirmNo.addEventListener("click", () => {
      hideConfirm();
      status.textContent = t("recycle.cancelled");
    });
    confirmYes.addEventListener("click", () => {
      confirmYes.disabled = true;
      void (async () => {
        const result = await clearRecycleBin(ctx.vfs);
        if (!result.ok) {
          status.textContent = t("recycle.emptyFailed", {
            error: formatVfsError(result.error),
          });
          confirmYes.disabled = false;
          return;
        }
        selectedId = null;
        hideConfirm();
        await refresh();
        status.textContent = t("recycle.emptied");
      })();
    });

    const timer = setInterval(() => {
      void refresh();
    }, 2500);

    void refresh();

    return {
      root,
      onLanguageChange: () => {
        restoreButton.textContent = t("recycle.restore");
        restoreAllButton.textContent = t("recycle.restoreAll");
        emptyButton.textContent = t("recycle.empty");
        refreshButton.textContent = t("common.refresh");
        confirmNo.textContent = t("common.cancel");
        confirmYes.textContent = t("recycle.emptyConfirm");
        emptyMessage.textContent = t("recycle.emptyMessage");
        Array.from(headerRow.querySelectorAll("th")).forEach((cell, index) => {
          const key = columnKeys[index];
          if (key) {
            cell.textContent = t(key);
          }
        });
        status.textContent = t("common.ready");
        void refresh();
      },
      onFocus: () => {
        void refresh();
      },
      dispose: () => {
        clearInterval(timer);
      },
    };
  },
};
