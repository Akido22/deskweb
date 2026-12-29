/**
 * Minimal publish/subscribe bus used to decouple shell commands from the WM.
 */

export type EventHandler = (payload: unknown) => void;

export const APP_OPEN_EVENT = "app:open";
export const FILE_OPEN_EVENT = "file:open";
export const POWER_OFF_EVENT = "system:power-off";
/** Emitted by the WM whenever the open window list or its state changes. */
export const WINDOW_CHANGE_EVENT = "wm:windows-changed";
/** In-app toast request for any app via AppContext.bus. */
export const NOTIFICATION_EVENT = "system:notify";

export interface AppOpenEvent {
  appId: string;
  args: string[];
}

export interface FileOpenEvent {
  path: string;
  /** Explicit handler (e.g. "Open With"); omitted means use the association. */
  appId?: string;
}

export interface NotificationAction {
  label: string;
  onClick: () => void;
}

export interface NotificationMessage {
  message: string;
  action?: NotificationAction;
  durationMs?: number;
}

export class EventBus {
  private readonly listeners = new Map<string, Set<EventHandler>>();

  /** Subscribe and receive an unsubscribe function. */
  on(event: string, handler: EventHandler): () => void {
    let handlers = this.listeners.get(event);
    if (!handlers) {
      handlers = new Set<EventHandler>();
      this.listeners.set(event, handlers);
    }
    handlers.add(handler);
    return () => {
      this.off(event, handler);
    };
  }

  off(event: string, handler: EventHandler): void {
    const handlers = this.listeners.get(event);
    if (!handlers) {
      return;
    }
    handlers.delete(handler);
    if (handlers.size === 0) {
      this.listeners.delete(event);
    }
  }

  emit(event: string, payload?: unknown): void {
    const handlers = this.listeners.get(event);
    if (!handlers) {
      return;
    }
    for (const handler of Array.from(handlers)) {
      try {
        handler(payload);
      } catch (error) {
        console.error(
          `[bus] Handler for ${event} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  dispose(): void {
    this.listeners.clear();
  }
}

/** Process-wide event bus. */
export const kernelBus = new EventBus();
