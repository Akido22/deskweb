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
