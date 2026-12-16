import type { AppRegistry } from "../kernel/apps";
import { calcApp } from "./calc";
import { fileManagerApp } from "./filemanager";
import { notepadApp } from "./notepad";
import { paintApp } from "./paint";
import { terminalApp } from "./terminal";

/** Register all DeskWeb 0.8 applications before wm.mount(). */
export function registerApps(apps: AppRegistry): void {
  apps.register(terminalApp);
  apps.register(notepadApp);
  apps.register(calcApp);
  apps.register(fileManagerApp);
  apps.register(paintApp);
}
