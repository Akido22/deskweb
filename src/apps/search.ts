import type { AppDefinition } from "../kernel/apps";
import { APP_OPEN_EVENT, FILE_OPEN_EVENT } from "../kernel/bus";
import { t } from "../i18n";
import { getCommandNames } from "../shell/commands";
import { RECYCLE_DIR_NAME } from "../vfs";

const MAX_RESULTS = 60;
const MAX_VISITED = 800;
const MAX_DEPTH = 8;
const SEARCH_DEBOUNCE_MS = 100;

type ResultKind = "app" | "command" | "file" | "folder";

interface SearchResult {
  kind: ResultKind;
  label: string;
  detail: string;
  activate(): void;
}

interface ScanState {
  visited: number;
  cancelled: boolean;
}

function childPath(parent: string, name: string): string {
  return parent.endsWith("\\") ? `${parent}${name}` : `${parent}\\${name}`;
}

/** Global search: VFS files, shell commands and applications in one window. */
export const searchApp: AppDefinition = {
  id: "search",
  get title() {
    return t("app.search.title");
  },
  icon: "🔎",
  defaultSize: { w: 540, h: 380 },
  minSize: { w: 360, h: 240 },
  resizable: true,
  singleton: true,
  create(ctx) {
    const root = document.createElement("div");
    root.className = "app-root app-search";

    const input = document.createElement("input");
    input.type = "search";
    input.className = "search-input";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.placeholder = t("search.placeholder");
    input.setAttribute("aria-label", t("search.inputAria"));
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", "search-results");

    const status = document.createElement("div");
    status.className = "search-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.textContent = t("search.hint");

    const results = document.createElement("div");
    results.className = "search-results";
    results.id = "search-results";
    results.setAttribute("role", "listbox");
    results.setAttribute("aria-label", t("search.resultsAria"));

    root.append(input, status, results);

    let rendered: SearchResult[] = [];
    let activeIndex = -1;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let generation = 0;

    const setActive = (index: number): void => {
      activeIndex = index;
      const buttons = Array.from(
        results.querySelectorAll<HTMLButtonElement>(".search-result"),
      );
      buttons.forEach((button, buttonIndex) => {
        const active = buttonIndex === index;
        button.classList.toggle("search-result-active", active);
        button.setAttribute("aria-selected", String(active));
        button.tabIndex = active ? 0 : -1;
        if (active) {
          button.scrollIntoView?.({ block: "nearest" });
          input.setAttribute("aria-activedescendant", button.id);
        }
      });
      if (index < 0) {
        input.removeAttribute("aria-activedescendant");
      }
    };

    const activate = (result: SearchResult | undefined): void => {
      if (!result) {
        return;
      }
      result.activate();
      const key =
        result.kind === "command"
          ? "search.activated.command"
          : result.kind === "app"
            ? "search.activated.app"
            : "search.activated.file";
      status.textContent = t(key, { name: result.label });
    };

    const renderResults = (items: SearchResult[], query: string): void => {
      rendered = items;
      results.replaceChildren();
      items.forEach((result, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "search-result";
        button.id = `search-result-${index}`;
        button.dataset["kind"] = result.kind;
        button.setAttribute("role", "option");
        button.setAttribute("aria-selected", "false");
        button.tabIndex = -1;

        const label = document.createElement("span");
        label.className = "search-result-label";
        label.textContent = result.label;
        const detail = document.createElement("span");
        detail.className = "search-result-detail";
        detail.textContent = result.detail;
        button.append(label, detail);
        button.addEventListener("click", () => {
          setActive(index);
          activate(result);
        });
        results.append(button);
      });
      setActive(items.length > 0 ? 0 : -1);
      status.textContent =
        query === ""
          ? t("search.hint")
          : items.length === 0
            ? t("search.empty")
            : t("search.status", { count: items.length, query });
    };

    const scanDirectory = async (
      path: string,
      depth: number,
      query: string,
      state: ScanState,
      output: SearchResult[],
    ): Promise<void> => {
      if (state.cancelled || output.length >= MAX_RESULTS) {
        return;
      }
      const listed = await ctx.vfs.ls(path);
      if (!listed.ok || state.cancelled) {
        return;
      }
      const entries = [...listed.value].sort((left, right) => {
        if (left.type !== right.type) {
          return left.type === "dir" ? -1 : 1;
        }
        return left.name.localeCompare(right.name);
      });
      for (const entry of entries) {
        if (state.cancelled || state.visited >= MAX_VISITED) {
          return;
        }
        if (
          entry.type === "dir" &&
          entry.name.toLowerCase() === RECYCLE_DIR_NAME
        ) {
          continue;
        }
        state.visited += 1;
        const entryPath = childPath(path, entry.name);
        if (entry.name.toLowerCase().includes(query)) {
          const kind: ResultKind = entry.type === "dir" ? "folder" : "file";
          output.push({
            kind,
            label: entry.name,
            detail: entryPath.toUpperCase(),
            activate: () => {
              ctx.bus.emit(FILE_OPEN_EVENT, { path: entryPath });
            },
          });
        }
        if (entry.type === "dir" && depth < MAX_DEPTH) {
          await scanDirectory(entryPath, depth + 1, query, state, output);
        }
        if (output.length >= MAX_RESULTS) {
          return;
        }
      }
    };

    const runSearch = async (rawQuery: string): Promise<void> => {
      const query = rawQuery.trim().toLowerCase();
      const token = (generation += 1);
      if (query === "") {
        renderResults([], "");
        return;
      }
      status.textContent = t("search.searching");
      const output: SearchResult[] = [];
      for (const definition of ctx.apps.list()) {
        if (
          definition.title.toLowerCase().includes(query) ||
          definition.id.toLowerCase().includes(query)
        ) {
          output.push({
            kind: "app",
            label: definition.title,
            detail: t("search.kind.app"),
            activate: () => {
              ctx.bus.emit(APP_OPEN_EVENT, {
                appId: definition.id,
                args: [],
              });
            },
          });
        }
      }
      for (const name of getCommandNames()) {
        if (name.toLowerCase().includes(query)) {
          output.push({
            kind: "command",
            label: name,
            detail: t("search.kind.command"),
            activate: () => {
              ctx.bus.emit(APP_OPEN_EVENT, {
                appId: "terminal",
                args: [name],
              });
            },
          });
        }
      }
      const state: ScanState = { visited: 0, cancelled: false };
      await scanDirectory("c:\\", 0, query, state, output);
      if (token !== generation || state.cancelled) {
        return;
      }
      renderResults(output.slice(0, MAX_RESULTS), rawQuery.trim());
    };

    const scheduleSearch = (): void => {
      if (timer !== null) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        timer = null;
        void runSearch(input.value);
      }, SEARCH_DEBOUNCE_MS);
    };

    input.addEventListener("input", scheduleSearch);
    input.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (rendered.length > 0) {
          setActive((activeIndex + 1) % rendered.length);
        }
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        if (rendered.length > 0) {
          setActive((activeIndex - 1 + rendered.length) % rendered.length);
        }
      } else if (event.key === "Enter") {
        event.preventDefault();
        activate(rendered[activeIndex] ?? rendered[0]);
      } else if (event.key === "Escape") {
        input.value = "";
        renderResults([], "");
      }
    });

    return {
      root,
      onFocus: () => {
        input.focus();
      },
      onLanguageChange: () => {
        input.placeholder = t("search.placeholder");
        input.setAttribute("aria-label", t("search.inputAria"));
        results.setAttribute("aria-label", t("search.resultsAria"));
        void runSearch(input.value);
      },
      dispose: () => {
        generation += 1;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
      },
    };
  },
};
