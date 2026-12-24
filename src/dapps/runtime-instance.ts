/**
 * Shared handle to the active sandbox runtime for host UI (Settings) and SDK.
 *
 * main.ts publishes the runtime after it opens; the Settings view subscribes
 * to this tiny state hub so it can render loading/unavailable states before
 * the asynchronous IndexedDB open completes.
 */
import type { DappRuntime } from "./sandbox";

export type DappRuntimeState = "loading" | "ready" | "unavailable";

let activeRuntime: DappRuntime | null = null;
let state: DappRuntimeState = "loading";
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch (error) {
      console.error(
        `[dapp-runtime] Listener failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

export function setActiveDappRuntime(runtime: DappRuntime): void {
  activeRuntime = runtime;
  state = "ready";
  notify();
}

export function clearActiveDappRuntime(runtime?: DappRuntime): void {
  if (runtime !== undefined && activeRuntime !== runtime) {
    return;
  }
  activeRuntime = null;
  state = "loading";
  notify();
}

export function setDappRuntimeUnavailable(): void {
  activeRuntime = null;
  state = "unavailable";
  notify();
}

export function getActiveDappRuntime(): DappRuntime | null {
  return activeRuntime;
}

export function getDappRuntimeState(): DappRuntimeState {
  return state;
}

export function subscribeDappRuntime(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
