import type { AppRegistry } from "../kernel/apps";
import { notepadApp } from "./notepad";
import { terminalApp } from "./terminal";

/** Register all DeskWeb 0.8 applications before wm.mount(). */
export function registerApps(apps: AppRegistry): void {
  apps.register(terminalApp);
  apps.register(notepadApp);
}
