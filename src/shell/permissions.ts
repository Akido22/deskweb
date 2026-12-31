import { loadSettings } from "../settings/store";
import type { CommandPermission } from "./commands/registry";

/**
 * User-facing reason printed when a command declares a permission the user
 * has not granted. Output stays English like the rest of the shell.
 */
export function permissionDeniedMessage(
  command: string,
  permission: CommandPermission,
): string {
  switch (permission) {
    case "network":
      return `Access denied: ${command} requires network access. Enable "Allow terminal network access" in Settings.`;
  }
}

/**
 * Default permission gate for real shells: it reads the current settings on
 * every check, so toggling the option in Settings takes effect immediately.
 * The `network` permission is the only one so far and is opt-in.
 */
export function isCommandPermissionGranted(
  permission: CommandPermission,
): boolean {
  switch (permission) {
    case "network":
      return loadSettings().allowTerminalNetwork === true;
  }
}
