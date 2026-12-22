import type { AppDefinition, SystemWindow } from "../kernel/apps";
import { WINDOW_CHANGE_EVENT, kernelBus } from "../kernel/bus";

function windowState(windowInfo: SystemWindow): string {
  if (windowInfo.focused) {
    return "Focused";
  }
  if (windowInfo.minimized) {
    return "Minimized";
  }
  if (windowInfo.maximized) {
    return "Maximized";
  }
  return "Normal";
}

/** Task Manager: list open windows and end the selected task. */
export const taskManagerApp: AppDefinition = {
  id: "taskmgr",
  title: "Task Manager",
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
    refreshButton.textContent = "Refresh";

    const endTaskButton = doc.createElement("button");
    endTaskButton.type = "button";
    endTaskButton.className = "app-button taskmgr-end";
    endTaskButton.textContent = "End Task";
    endTaskButton.disabled = true;

    toolbar.append(refreshButton, endTaskButton);

    const summary = doc.createElement("div");
    summary.className = "taskmgr-summary";

    const table = doc.createElement("table");
    table.className = "taskmgr-table";
    const thead = doc.createElement("thead");
    const headerRow = doc.createElement("tr");
    for (const label of ["Window", "Task", "App ID", "State"]) {
      const cell = doc.createElement("th");
      cell.textContent = label;
      headerRow.append(cell);
    }
    thead.append(headerRow);
    const tbody = doc.createElement("tbody");
    table.append(thead, tbody);

    const empty = doc.createElement("div");
    empty.className = "taskmgr-empty";
    empty.textContent = "No open tasks.";

    const appsHeading = doc.createElement("div");
    appsHeading.className = "taskmgr-section-title";
    appsHeading.textContent = "Registered applications";

    const appsList = doc.createElement("ul");
    appsList.className = "taskmgr-apps";
    for (const definition of ctx.apps.list()) {
      const item = doc.createElement("li");
      item.className = "taskmgr-app";
      item.textContent = `${definition.title} (${definition.id})`;
      appsList.append(item);
    }

    const status = doc.createElement("div");
    status.className = "taskmgr-status";
    status.setAttribute("role", "status");
    status.textContent = "Ready.";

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
        entry.row.classList.toggle(
          "taskmgr-row-selected",
          id === selectedId,
        );
      }
      const selected = lastWindows.find(
        (windowInfo) => windowInfo.id === selectedId,
      );
      endTaskButton.disabled = selected === undefined;
      if (selected) {
        status.textContent = `Selected: ${selected.title} (${selected.id})`;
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
      const currentIds = new Set(lastWindows.map((windowInfo) => windowInfo.id));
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
      summary.textContent = `${lastWindows.length} open window${
        lastWindows.length === 1 ? "" : "s"
      } · ${ctx.apps.list().length} registered applications`;
      empty.hidden = lastWindows.length > 0;
      if (!system) {
        status.textContent = "System window API is unavailable.";
      } else if (selectedId === null) {
        status.textContent = "Select a task to end.";
      }
      updateSelection();
    };

    refreshButton.addEventListener("click", () => {
      refresh();
      if (ctx.system) {
        status.textContent = "Task list refreshed.";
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
        ? `Ended task ${target.title} (${targetId}).`
        : `Ended task ${targetId}.`;
    });

    const offWindowChange = kernelBus.on(WINDOW_CHANGE_EVENT, () => {
      refresh();
    });
    const timer = setInterval(refresh, 3000);

    refresh();

    return {
      root,
      dispose: () => {
        offWindowChange();
        clearInterval(timer);
      },
    };
  },
};
