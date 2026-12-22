import type { AppDefinition, SystemWindow } from "../kernel/apps";
import { WINDOW_CHANGE_EVENT, kernelBus } from "../kernel/bus";
import { t } from "../i18n";

function windowState(windowInfo: SystemWindow): string {
  if (windowInfo.focused) {
    return t("taskmgr.state.focused");
  }
  if (windowInfo.minimized) {
    return t("taskmgr.state.minimized");
  }
  if (windowInfo.maximized) {
    return t("taskmgr.state.maximized");
  }
  return t("taskmgr.state.normal");
}

/** Task Manager: list open windows and end the selected task. */
export const taskManagerApp: AppDefinition = {
  id: "taskmgr",
  get title() {
    return t("app.taskmgr.title");
  },
  icon: "📊",
  defaultSize: { w: 540, h: 420 },
  minSize: { w: 420, h: 300 },
  resizable: true,
  singleton: true,
  create(ctx) {
    const doc = document;
    const root = doc.createElement("div");
    root.className = "app-root app-taskmgr";

    const toolbar = doc.createElement("div");
    toolbar.className = "taskmgr-toolbar";

    const refreshButton = doc.createElement("button");
    refreshButton.type = "button";
    refreshButton.className = "app-button taskmgr-refresh";
    refreshButton.textContent = t("taskmgr.refresh");

    const endTaskButton = doc.createElement("button");
    endTaskButton.type = "button";
    endTaskButton.className = "app-button taskmgr-end";
    endTaskButton.textContent = t("taskmgr.endTask");
    endTaskButton.disabled = true;

    toolbar.append(refreshButton, endTaskButton);

    const summary = doc.createElement("div");
    summary.className = "taskmgr-summary";

    const table = doc.createElement("table");
    table.className = "taskmgr-table";
    const thead = doc.createElement("thead");
    const headerRow = doc.createElement("tr");
    const columnKeys = [
      "taskmgr.column.window",
      "taskmgr.column.task",
      "taskmgr.column.appId",
      "taskmgr.column.state",
    ];
    for (const key of columnKeys) {
      const cell = doc.createElement("th");
      cell.textContent = t(key);
      headerRow.append(cell);
    }
    thead.append(headerRow);
    const tbody = doc.createElement("tbody");
    table.append(thead, tbody);

    const empty = doc.createElement("div");
    empty.className = "taskmgr-empty";
    empty.textContent = t("taskmgr.empty");

    const appsHeading = doc.createElement("div");
    appsHeading.className = "taskmgr-section-title";
    appsHeading.textContent = t("taskmgr.registeredApps");

    const appsList = doc.createElement("ul");
    appsList.className = "taskmgr-apps";
    const renderAppsList = (): void => {
      appsList.replaceChildren();
      for (const definition of ctx.apps.list()) {
        const item = doc.createElement("li");
        item.className = "taskmgr-app";
        item.textContent = `${definition.title} (${definition.id})`;
        appsList.append(item);
      }
    };
    renderAppsList();

    const status = doc.createElement("div");
    status.className = "taskmgr-status";
    status.setAttribute("role", "status");
    status.textContent = t("common.ready");

    root.append(toolbar, summary, table, empty, status, appsHeading, appsList);

    let selectedId: string | null = null;
    let lastWindows: SystemWindow[] = [];
    const rowsById = new Map<
      string,
      {
        row: HTMLTableRowElement;
        idCell: HTMLTableCellElement;
        titleCell: HTMLTableCellElement;
        appCell: HTMLTableCellElement;
        stateCell: HTMLTableCellElement;
      }
    >();

    const updateSelection = (): void => {
      for (const [id, entry] of rowsById) {
        entry.row.classList.toggle("taskmgr-row-selected", id === selectedId);
      }
      const selected = lastWindows.find(
        (windowInfo) => windowInfo.id === selectedId,
      );
      endTaskButton.disabled = selected === undefined;
      if (selected) {
        status.textContent = t("taskmgr.selected", {
          title: selected.title,
          id: selected.id,
        });
      }
    };

    const refresh = (): void => {
      const system = ctx.system;
      lastWindows = system ? system.listWindows() : [];
      if (
        selectedId !== null &&
        !lastWindows.some((windowInfo) => windowInfo.id === selectedId)
      ) {
        selectedId = null;
      }
      const currentIds = new Set(
        lastWindows.map((windowInfo) => windowInfo.id),
      );
      for (const [id, entry] of rowsById) {
        if (!currentIds.has(id)) {
          entry.row.remove();
          rowsById.delete(id);
        }
      }
      for (const windowInfo of lastWindows) {
        let entry = rowsById.get(windowInfo.id);
        if (!entry) {
          const row = doc.createElement("tr");
          row.className = "taskmgr-row";
          row.dataset["windowId"] = windowInfo.id;

          const idCell = doc.createElement("td");
          idCell.className = "taskmgr-id";
          const titleCell = doc.createElement("td");
          titleCell.className = "taskmgr-title";
          const appCell = doc.createElement("td");
          appCell.className = "taskmgr-app-id";
          const stateCell = doc.createElement("td");
          stateCell.className = "taskmgr-state";
          row.append(idCell, titleCell, appCell, stateCell);

          const windowId = windowInfo.id;
          row.addEventListener("click", () => {
            selectedId = windowId;
            updateSelection();
          });
          entry = { row, idCell, titleCell, appCell, stateCell };
          rowsById.set(windowId, entry);
          tbody.append(row);
        }
        entry.row.dataset["appId"] = windowInfo.appId;
        entry.idCell.textContent = windowInfo.id;
        const icon = ctx.apps.get(windowInfo.appId)?.icon;
        entry.titleCell.textContent = icon
          ? `${icon} ${windowInfo.title}`
          : windowInfo.title;
        entry.appCell.textContent = windowInfo.appId;
        entry.stateCell.textContent = windowState(windowInfo);
      }
      summary.textContent = t("taskmgr.summary", {
        windows:
          lastWindows.length === 1
            ? t("taskmgr.summary.windows", { count: lastWindows.length })
            : t("taskmgr.summary.windowsPlural", {
                count: lastWindows.length,
              }),
        apps: ctx.apps.list().length,
      });
      empty.hidden = lastWindows.length > 0;
      if (!system) {
        status.textContent = t("taskmgr.systemUnavailable");
      } else if (selectedId === null) {
        status.textContent = t("taskmgr.selectTask");
      }
      updateSelection();
    };

    refreshButton.addEventListener("click", () => {
      refresh();
      if (ctx.system) {
        status.textContent = t("taskmgr.refreshed");
      }
    });

    endTaskButton.addEventListener("click", () => {
      if (selectedId === null || !ctx.system) {
        return;
      }
      const targetId = selectedId;
      const target = lastWindows.find(
        (windowInfo) => windowInfo.id === targetId,
      );
      selectedId = null;
      ctx.system.closeWindow(targetId);
      refresh();
      status.textContent = target
        ? t("taskmgr.ended", { title: target.title, id: targetId })
        : t("taskmgr.endedUntitled", { id: targetId });
    });

    const offWindowChange = kernelBus.on(WINDOW_CHANGE_EVENT, () => {
      refresh();
    });
    const timer = setInterval(refresh, 3000);

    refresh();

    return {
      root,
      onLanguageChange: () => {
        refreshButton.textContent = t("taskmgr.refresh");
        endTaskButton.textContent = t("taskmgr.endTask");
        empty.textContent = t("taskmgr.empty");
        appsHeading.textContent = t("taskmgr.registeredApps");
        Array.from(headerRow.querySelectorAll("th")).forEach((cell, index) => {
          const key = columnKeys[index];
          if (key) {
            cell.textContent = t(key);
          }
        });
        renderAppsList();
        refresh();
      },
      dispose: () => {
        offWindowChange();
        clearInterval(timer);
      },
    };
  },
};
