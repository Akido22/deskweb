import type { SystemWindow } from "../../kernel/apps";
import type { CommandHandler, ShellContext } from "../shell";

function windowState(windowInfo: SystemWindow): string {
  if (windowInfo.focused) {
    return "focused";
  }
  if (windowInfo.minimized) {
    return "minimized";
  }
  if (windowInfo.maximized) {
    return "maximized";
  }
  return "normal";
}

/** Print open windows as an aligned table; shared with the background-task listing. */
export function writeWindowList(
  ctx: ShellContext,
  windows: readonly SystemWindow[],
): void {
  if (windows.length === 0) {
    ctx.io.writeLine("No open windows.");
    return;
  }
  const rows = windows.map((windowInfo) => ({
    id: windowInfo.id,
    app: windowInfo.appId,
    state: windowState(windowInfo),
    title: windowInfo.title,
  }));
  const idWidth = Math.max(2, ...rows.map((row) => row.id.length));
  const appWidth = Math.max(3, ...rows.map((row) => row.app.length));
  const stateWidth = Math.max(5, ...rows.map((row) => row.state.length));
  ctx.io.writeLine(`Open windows (${rows.length}):`);
  ctx.io.writeLine(
    `  ${"ID".padEnd(idWidth)}  ${"APP".padEnd(appWidth)}  ${"STATE".padEnd(stateWidth)}  TITLE`,
  );
  for (const row of rows) {
    ctx.io.writeLine(
      `  ${row.id.padEnd(idWidth)}  ${row.app.padEnd(appWidth)}  ${row.state.padEnd(stateWidth)}  ${row.title}`,
    );
  }
}

/** List open windows (and, in later milestones, background tasks). */
export const tasklist: CommandHandler = async (ctx) => {
  const system = ctx.system;
  if (system === undefined) {
    ctx.io.writeLine("System services are unavailable.");
    return 1;
  }
  writeWindowList(ctx, system.listWindows());
  return 0;
};
