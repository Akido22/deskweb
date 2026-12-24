import {
  getDappPermissionBridge,
  loadSandboxApp,
  parseDappPackage,
} from "../src/sdk";

/**
 * Load examples/sandbox-hello.dapp.json after the host has booted. The bridge
 * only reads pending/granted permissions; granting still requires an explicit
 * user action in Settings or through bridge.grant() after confirmation.
 */
export async function installSandboxHello(packageJson: string) {
  const pkg = await parseDappPackage(packageJson);
  const installed = await loadSandboxApp(pkg);
  const permissions = getDappPermissionBridge(installed.id);
  return { installed, permissions };
}
