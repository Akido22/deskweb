import { AppRegistryImpl, type AppRegistry } from "../kernel/apps";
import { t } from "../i18n";
import { isCommandPermissionGranted } from "../shell/permissions";
import { Shell } from "../shell/shell";
import { DomTerminalIO } from "../shell/terminalio";
import { IndexedDbVfs, MemoryVfs, type Vfs } from "../vfs";
import { profileVfsDbName } from "../profiles/store";
import {
  BIOS_LOGO,
  READY_PROMPT,
  VERSION_LINE,
  buildBiosLines,
  readHardwareInfo,
  vfsPostLine,
  type PostLine,
  type VfsPostStatus,
} from "./post";

export interface BootContext {
  vfs: Vfs;
  vfsBackend: "idb" | "memory";
  shell: Shell;
  apps: AppRegistry;
  mode: "fullscreen" | "windowed";
}

export interface BootOptions {
  /* The element that contains the boot screen. */
  root: HTMLElement;
  /* 0 disables all visual delays (used by tests). */
  skipDelayMs?: number;
  /* Automatic handoff timeout; 30 seconds by default. */
  autoContinueMs?: number;
  onReady: (ctx: BootContext) => void;
  onError?: (err: BootError) => void;
  /** User-visible storage notices raised while initializing the VFS. */
  onNotice?: (notice: BootNotice) => void;
}

export type BootNotice = "vfs-memory" | "vfs-corrupted" | "vfs-persist-error";

export interface BootError {
  code: "E_VFS_INIT" | "E_SHELL_INIT" | "E_UNKNOWN";
  message: string;
  cause?: unknown;
}

type BootStageResult = { ok: true } | { ok: false; error: BootError };

const STAGE_MS = {
  powerOn: 200,
  biosPost: 800,
  logo: 600,
  detect: 400,
} as const;

const DEFAULT_AUTO_CONTINUE_MS = 30_000;
const CODENAME_MARKER = "«Amber»";
const BOOT_SLOW_MS = 5000;

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Single public entry point of the boot layer.
 * Prints the BIOS/POST sequence, initializes VFS/Shell/AppRegistry, waits at
 * "Press ENTER to continue..." and hands control to the fullscreen shell.
 */
export async function runBoot(options: BootOptions): Promise<void> {
  const session = new BootSession(options);
  try {
    const result = await session.run();
    if (!result.ok) {
      session.halt(result.error);
    }
  } catch (error) {
    session.halt({
      code: "E_UNKNOWN",
      message: describeError(error),
      cause: error,
    });
  }
}

class BootSession {
  private readonly options: BootOptions;
  private readonly doc: Document;
  private readonly win: Window;
  private readonly bootEl: HTMLDivElement;
  private readonly screen: HTMLPreElement;
  private readonly delayZero: boolean;
  private readonly startedAt: number;
  private readonly root: HTMLElement;

  private phase: "boot" | "ready" | "handoff" | "error" = "boot";
  private skipped = false;
  private skipWaiters: Array<() => void> = [];
  private cursor: HTMLSpanElement | null = null;
  private readyLine: HTMLSpanElement | null = null;
  private readyResolver: (() => void) | null = null;
  private readyResolved = false;
  private blinkTimer: ReturnType<typeof setInterval> | null = null;
  private autoTimer: ReturnType<typeof setTimeout> | null = null;
  private readyCalled = false;
  private errorShown = false;
  private slowLogged = false;

  private vfs: Vfs | null = null;
  private vfsBackend: "idb" | "memory" | null = null;
  private apps: AppRegistryImpl | null = null;
  private shell: Shell | null = null;
  private shellIO: DomTerminalIO | null = null;
  private shellHost: HTMLDivElement | null = null;
  private vfsStatusSpan: HTMLSpanElement | null = null;

  constructor(options: BootOptions) {
    this.options = options;
    this.root = options.root;
    this.doc = options.root.ownerDocument;
    this.win = this.doc.defaultView ?? window;
    this.delayZero = options.skipDelayMs === 0;
    this.startedAt = Date.now();

    this.root.querySelector("#boot")?.remove();
    this.root.querySelector("#shell-host")?.remove();

    this.bootEl = this.doc.createElement("div");
    this.bootEl.id = "boot";
    this.screen = this.doc.createElement("pre");
    this.screen.id = "boot-screen";
    this.bootEl.append(this.screen);
    this.root.append(this.bootEl);

    this.win.addEventListener("keydown", this.handleKeyDown, true);
  }

  async run(): Promise<BootStageResult> {
    const stages: Array<() => Promise<BootStageResult>> = [
      () => this.powerOn(),
      () => this.biosPost(),
      () => this.logo(),
      () => this.detect(),
    ];

    for (const stage of stages) {
      const result = await stage();
      if (!result.ok) {
        return result;
      }
    }

    const readyResult = await this.ready();
    if (!readyResult.ok) {
      return readyResult;
    }
    return this.handoff();
  }

  /** Display "Boot halted" for a failed stage and notify the caller. */
  halt(error: BootError): void {
    if (this.errorShown) {
      return;
    }
    this.errorShown = true;
    this.phase = "error";
    this.cleanupReady();
    this.showHalted(error);
    console.error(`[boot] ${error.code}: ${error.message}`, error.cause);
    try {
      this.options.onError?.(error);
    } catch (callbackError) {
      console.error(
        `[boot] onError callback failed: ${describeError(callbackError)}`,
      );
    }
  }

  private async powerOn(): Promise<BootStageResult> {
    this.cursor = this.doc.createElement("span");
    this.cursor.className = "boot-cursor";
    this.screen.append(this.cursor);
    await this.wait(STAGE_MS.powerOn);
    this.cursor.remove();
    this.cursor = null;
    return { ok: true };
  }

  private async biosPost(): Promise<BootStageResult> {
    if (this.skipped) {
      return { ok: true };
    }

    const started = Date.now();
    const status: VfsPostStatus =
      typeof indexedDB === "undefined" ? "memory" : "idb";
    const lines = buildBiosLines(status, readHardwareInfo());

    for (const line of lines) {
      if (this.skipped) {
        break;
      }
      this.printPostLine(line);
      if (line.delayAfter > 0) {
        await this.wait(line.delayAfter);
      }
    }

    if (!this.skipped) {
      const elapsed = Date.now() - started;
      await this.wait(Math.max(0, STAGE_MS.biosPost - elapsed));
    }
    return { ok: true };
  }

  private async logo(): Promise<BootStageResult> {
    if (this.skipped) {
      return { ok: true };
    }

    const started = Date.now();
    const centered = this.canCenter();
    for (const line of BIOS_LOGO) {
      if (this.skipped) {
        break;
      }
      this.appendText(this.centerLine(line, centered), false);
      this.screen.append("\n");
      await this.wait(40);
    }

    if (!this.skipped) {
      this.appendText(this.centerLine(VERSION_LINE, centered), true);
      this.screen.append("\n");
      const elapsed = Date.now() - started;
      await this.wait(Math.max(0, STAGE_MS.logo - elapsed));
    }
    return { ok: true };
  }

  private async detect(): Promise<BootStageResult> {
    const started = Date.now();

    try {
      const vfsResult = await this.createVfs();
      this.vfs = vfsResult.vfs;
      this.vfsBackend = vfsResult.backend;
      this.updateVfsPostLine(vfsResult.backend);
    } catch (error) {
      this.updateVfsPostLine("failed");
      return {
        ok: false,
        error: {
          code: "E_VFS_INIT",
          message: "Failed to initialize the virtual filesystem",
          cause: error,
        },
      };
    }

    try {
      this.apps = new AppRegistryImpl();
      this.shell = this.createShell();
    } catch (error) {
      this.shellHost?.remove();
      this.shellHost = null;
      this.shellIO = null;
      this.shell = null;
      return {
        ok: false,
        error: {
          code: "E_SHELL_INIT",
          message: "Failed to initialize the shell",
          cause: error,
        },
      };
    }

    const elapsed = Date.now() - started;
    await this.wait(Math.max(0, STAGE_MS.detect - elapsed));

    if (!this.slowLogged) {
      const total = Date.now() - this.startedAt;
      if (total > BOOT_SLOW_MS) {
        this.slowLogged = true;
        console.warn(`Boot slow: ${total}`);
      }
    }

    return { ok: true };
  }

  private async createVfs(): Promise<{
    vfs: Vfs;
    backend: "idb" | "memory";
  }> {
    try {
      const vfs = await IndexedDbVfs.create({
        dbName: profileVfsDbName(),
        onWarning: (warning) => {
          this.notify(
            warning.kind === "corrupted"
              ? "vfs-corrupted"
              : "vfs-persist-error",
          );
        },
      });
      return { vfs, backend: "idb" };
    } catch (error) {
      console.warn(
        `[boot] IndexedDB unavailable; falling back to MemoryVfs: ${describeError(error)}`,
      );
      this.notify("vfs-memory");
      const vfs = new MemoryVfs();
      return { vfs, backend: "memory" };
    }
  }

  private notify(notice: BootNotice): void {
    try {
      this.options.onNotice?.(notice);
    } catch (error) {
      console.error(`[boot] onNotice callback failed: ${describeError(error)}`);
    }
  }

  private createShell(): Shell {
    const vfs = this.vfs;
    const apps = this.apps;
    if (!vfs || !apps) {
      throw new Error("VFS or AppRegistry is not initialized");
    }

    const host = this.doc.createElement("div");
    host.id = "shell-host";
    host.className = "shell-screen";
    host.hidden = true;

    let shell: Shell | undefined;
    const io = new DomTerminalIO(host, {
      prompt: () => shell?.getPrompt() ?? "C:\\> ",
    });
    const createdShell = new Shell({
      vfs,
      io,
      apps,
      mode: "fullscreen",
      permissionCheck: isCommandPermissionGranted,
    });
    shell = createdShell;
    io.refreshPrompt();

    this.root.append(host);
    this.shellHost = host;
    this.shellIO = io;
    return createdShell;
  }

  private async ready(): Promise<BootStageResult> {
    this.phase = "ready";
    this.screen.append("\n");
    this.readyLine = this.doc.createElement("span");
    this.readyLine.className = "boot-ready";
    this.readyLine.textContent = READY_PROMPT;
    this.screen.append(this.readyLine, "\n");

    let visible = true;
    this.blinkTimer = setInterval(() => {
      visible = !visible;
      if (this.readyLine) {
        this.readyLine.style.visibility = visible ? "visible" : "hidden";
      }
    }, 500);

    const autoContinueMs =
      this.options.autoContinueMs ?? DEFAULT_AUTO_CONTINUE_MS;
    this.autoTimer = setTimeout(() => {
      this.resolveReady();
    }, autoContinueMs);

    await new Promise<void>((resolve) => {
      this.readyResolver = () => {
        if (this.readyResolved) {
          return;
        }
        this.readyResolved = true;
        resolve();
      };
    });

    this.cleanupReady();
    return { ok: true };
  }

  private async handoff(): Promise<BootStageResult> {
    this.phase = "handoff";
    this.cleanupReady();
    this.win.removeEventListener("keydown", this.handleKeyDown, true);

    if (
      !this.shell ||
      !this.shellIO ||
      !this.shellHost ||
      !this.vfs ||
      !this.apps ||
      !this.vfsBackend
    ) {
      return {
        ok: false,
        error: {
          code: "E_SHELL_INIT",
          message: "Shell was not initialized before handoff",
        },
      };
    }

    try {
      this.shell.start({ mode: "fullscreen" });
    } catch (error) {
      return {
        ok: false,
        error: {
          code: "E_SHELL_INIT",
          message: "Failed to start the shell",
          cause: error,
        },
      };
    }

    this.shellHost.hidden = false;
    this.bootEl.remove();
    this.shellIO.focus();

    if (!this.readyCalled) {
      this.readyCalled = true;
      const context: BootContext = {
        vfs: this.vfs,
        vfsBackend: this.vfsBackend,
        shell: this.shell,
        apps: this.apps,
        mode: "fullscreen",
      };
      try {
        this.options.onReady(context);
      } catch (error) {
        console.error(
          `[boot] onReady callback failed: ${describeError(error)}`,
        );
      }
    }

    return { ok: true };
  }

  private resolveReady(): void {
    this.readyResolver?.();
  }

  private cleanupReady(): void {
    if (this.blinkTimer !== null) {
      clearInterval(this.blinkTimer);
      this.blinkTimer = null;
    }
    if (this.autoTimer !== null) {
      clearTimeout(this.autoTimer);
      this.autoTimer = null;
    }
    if (this.readyLine) {
      this.readyLine.style.visibility = "visible";
    }
  }

  private stopBlink(): void {
    if (this.blinkTimer !== null) {
      clearInterval(this.blinkTimer);
      this.blinkTimer = null;
    }
    if (this.readyLine) {
      this.readyLine.style.visibility = "visible";
    }
  }

  private printPostLine(line: PostLine): void {
    const referencesVfs = line.text.startsWith("Detecting VFS");
    if (line.color || referencesVfs) {
      const span = this.doc.createElement("span");
      if (line.color) {
        span.style.color = line.color;
      }
      this.appendTextTo(span, line.text, line.highlightBeige === true);
      if (referencesVfs) {
        this.vfsStatusSpan = span;
      }
      this.screen.append(span, "\n");
      return;
    }
    this.appendText(line.text, line.highlightBeige === true);
    this.screen.append("\n");
  }

  private updateVfsPostLine(status: VfsPostStatus): void {
    if (!this.vfsStatusSpan) {
      return;
    }
    const line = vfsPostLine(status);
    this.vfsStatusSpan.textContent = line.text;
    this.vfsStatusSpan.style.color = line.color ?? "";
  }

  private appendText(text: string, highlightBeige: boolean): void {
    this.appendTextTo(this.screen, text, highlightBeige);
  }

  private appendTextTo(
    target: HTMLElement,
    text: string,
    highlightBeige: boolean,
  ): void {
    if (!highlightBeige) {
      target.append(text);
      return;
    }
    const markerIndex = text.indexOf(CODENAME_MARKER);
    if (markerIndex < 0) {
      target.append(text);
      return;
    }
    target.append(text.slice(0, markerIndex));
    const span = this.doc.createElement("span");
    span.className = "boot-beige";
    span.textContent = CODENAME_MARKER;
    target.append(span);
    target.append(text.slice(markerIndex + CODENAME_MARKER.length));
  }

  private centerLine(text: string, center: boolean): string {
    if (!center) {
      return text;
    }
    const padding = Math.max(0, Math.floor((80 - text.length) / 2));
    return `${" ".repeat(padding)}${text}`;
  }

  private canCenter(): boolean {
    const width = this.root.clientWidth;
    if (width <= 0) {
      return true;
    }
    const columns = Math.floor((width - 32) / 9.6);
    return columns >= 80;
  }

  private wait(ms: number): Promise<void> {
    if (this.delayZero || this.skipped || ms <= 0) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
        }
        const index = this.skipWaiters.indexOf(finish);
        if (index >= 0) {
          this.skipWaiters.splice(index, 1);
        }
        resolve();
      };
      timer = setTimeout(finish, ms);
      this.skipWaiters.push(finish);
    });
  }

  private triggerSkip(): void {
    if (this.phase !== "boot") {
      return;
    }
    this.skipped = true;
    const waiters = this.skipWaiters.splice(0, this.skipWaiters.length);
    for (const wake of waiters) {
      wake();
    }
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (this.phase === "boot") {
      this.triggerSkip();
      return;
    }
    if (this.phase === "ready") {
      this.stopBlink();
      if (event.key === "Enter") {
        event.preventDefault();
        this.resolveReady();
      }
      return;
    }
    if (this.phase === "error" && event.key === "F5") {
      event.preventDefault();
      this.reload();
    }
  };

  private showHalted(error: BootError): void {
    this.screen.append("\n");
    const lines = ["Boot halted.", `Reason: ${error.code}`];
    for (const line of lines) {
      const span = this.doc.createElement("span");
      span.className = "boot-halted-line";
      span.textContent = line;
      this.screen.append(span, "\n");
    }

    const retryLine = this.doc.createElement("span");
    retryLine.className = "boot-halted-line boot-retry-link";
    retryLine.textContent = t("boot.pressF5");
    retryLine.addEventListener("click", () => {
      this.reload();
    });
    this.screen.append(retryLine, "\n");

    const retryButton = this.doc.createElement("button");
    retryButton.type = "button";
    retryButton.className = "boot-retry";
    retryButton.textContent = t("boot.retry");
    retryButton.addEventListener("click", () => {
      this.reload();
    });
    this.bootEl.append(retryButton);
  }

  private reload(): void {
    try {
      this.win.location.reload();
    } catch (error) {
      console.error(`[boot] Reload failed: ${describeError(error)}`);
    }
  }
}
