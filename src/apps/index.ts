import type { AppRegistry } from "../kernel/apps";
import { aboutApp } from "./about";
import { calcApp } from "./calc";
import { clockApp } from "./clock";
import { fileManagerApp } from "./filemanager";
import { mediaApp } from "./media";
import { notepadApp } from "./notepad";
import { paintApp } from "./paint";
import { recycleApp } from "./recycle";
import { settingsApp } from "./settings";
import { taskManagerApp } from "./taskmgr";
import { terminalApp } from "./terminal";
import { searchApp } from "./search";

/** Register the applications shipped with DeskWeb before wm.mount(). */
export function registerBuiltinApps(apps: AppRegistry): void {
  apps.register(aboutApp);
  apps.register(terminalApp);
  apps.register(notepadApp);
  apps.register(calcApp);
  apps.register(fileManagerApp);
  apps.register(paintApp);
  apps.register(mediaApp);
  apps.register(settingsApp);
  apps.register(taskManagerApp);
  apps.register(clockApp);
  apps.register(recycleApp);
  apps.register(searchApp);
}

/**
 * Legacy name kept for existing imports and tests. External applications use
 * the SDK (`registerExternalApp` / `installExternalApps`) instead.
 */
export const registerApps = registerBuiltinApps;
