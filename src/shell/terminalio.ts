/**
 * TerminalIO abstraction and DOM-backed implementations (SHELL_SPEC §8).
 * Shell code never touches the DOM; only these classes do.
 */

export interface KeyEvent {
  key: "Tab" | "ArrowUp" | "ArrowDown" | "Enter" | string;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  preventDefault(): void;
}

export interface TerminalIO {
  write(text: string): void;
  writeLine(text: string): void;
  clear(): void;
  onLine(handler: (line: string) => void): void;
  onKey?(handler: (ev: KeyEvent) => void): void;

  // Optional input-editing hooks used by Shell for history and Tab completion.
  getInputLine?(): string;
  setInputLine?(text: string): void;
  refreshPrompt?(): void;
  offLine?(handler: (line: string) => void): void;
  offKey?(handler: (ev: KeyEvent) => void): void;

  // Optional clipboard hooks used by Shell for Ctrl+Shift+C / Ctrl+Shift+V.
  copySelection?(): void;
  pasteClipboard?(): void | Promise<void>;
}

export interface TerminalOptions {
  /** Supplies the prompt shown in the input line. */
  prompt?: () => string;
  /** Extra class name applied to the terminal root element. */
  className?: string;
}

/**
 * DOM terminal used by the fullscreen shell. It renders a scrollback <pre>
 * plus an always-focused input line.
 */
export class DomTerminalIO implements TerminalIO {
  private readonly wrapper: HTMLDivElement;
  private readonly outputEl: HTMLPreElement;
  private readonly inputEl: HTMLInputElement;
  private readonly promptEl: HTMLSpanElement;
  private readonly promptProvider: () => string;
  private readonly lineHandlers: Array<(line: string) => void> = [];
  private readonly keyHandlers: Array<(ev: KeyEvent) => void> = [];

  constructor(container: HTMLElement, options: TerminalOptions = {}) {
    this.promptProvider = options.prompt ?? (() => "C:\\> ");

    this.wrapper = document.createElement("div");
    this.wrapper.className = options.className ?? "terminal-io";

    this.outputEl = document.createElement("pre");
    this.outputEl.className = "terminal-output";

    const inputLine = document.createElement("div");
    inputLine.className = "terminal-input-line";

    this.promptEl = document.createElement("span");
    this.promptEl.className = "terminal-prompt";

    this.inputEl = document.createElement("input");
    this.inputEl.className = "terminal-input";
    this.inputEl.type = "text";
    this.inputEl.autocomplete = "off";
    this.inputEl.spellcheck = false;
    this.inputEl.setAttribute("aria-label", "Shell input");

    inputLine.append(this.promptEl, this.inputEl);
    this.wrapper.append(this.outputEl, inputLine);
    container.append(this.wrapper);

    this.refreshPrompt();
    this.inputEl.addEventListener("keydown", this.handleKeyDown);
    this.wrapper.addEventListener("click", () => {
      this.inputEl.focus();
    });
  }

  write(text: string): void {
    this.appendOutput(text.endsWith("\n") ? text : `${text}\n`);
  }

  writeLine(text: string): void {
    this.appendOutput(`${text}\n`);
  }

  clear(): void {
    this.outputEl.replaceChildren();
  }

  onLine(handler: (line: string) => void): void {
    this.lineHandlers.push(handler);
  }

  offLine(handler: (line: string) => void): void {
    const index = this.lineHandlers.indexOf(handler);
    if (index >= 0) {
      this.lineHandlers.splice(index, 1);
    }
  }

  onKey(handler: (ev: KeyEvent) => void): void {
    this.keyHandlers.push(handler);
  }

  offKey(handler: (ev: KeyEvent) => void): void {
    const index = this.keyHandlers.indexOf(handler);
    if (index >= 0) {
      this.keyHandlers.splice(index, 1);
    }
  }

  getInputLine(): string {
    return this.inputEl.value;
  }

  setInputLine(text: string): void {
    this.inputEl.value = text;
    this.inputEl.focus();
    const end = text.length;
    this.inputEl.setSelectionRange(end, end);
  }

  refreshPrompt(): void {
    this.promptEl.textContent = this.promptProvider();
  }

  /**
   * Copy selected output text (or the input line) to the clipboard.
   * Falls back to a hidden textarea when navigator.clipboard is unavailable.
   */
  copySelection(): void {
    let text = "";
    if (typeof window !== "undefined") {
      const selection = window.getSelection();
      const selected = selection?.toString() ?? "";
      const anchor = selection?.anchorNode;
      if (selected.length > 0 && anchor && this.wrapper.contains(anchor)) {
        text = selected;
      }
    }
    if (text.length === 0) {
      const start = this.inputEl.selectionStart ?? 0;
      const end = this.inputEl.selectionEnd ?? 0;
      text =
        end > start
          ? this.inputEl.value.slice(start, end)
          : this.inputEl.value;
    }
    if (text.length === 0) {
      return;
    }
    this.writeClipboard(text);
  }

  /**
   * Insert clipboard text at the current input cursor. When the async
   * Clipboard API is unavailable or denied, try the legacy paste command.
   */
  async pasteClipboard(): Promise<void> {
    try {
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard?.readText
      ) {
        const text = await navigator.clipboard.readText();
        this.insertInputText(text);
        return;
      }
    } catch {
      // Permission denied or insecure context: fall through to the fallback.
    }
    try {
      if (
        typeof document.execCommand === "function" &&
        document.execCommand("paste")
      ) {
        return;
      }
    } catch {
      // Ignore: the legacy command may be disabled by the browser.
    }
    console.warn(
      "[shell] Clipboard paste is unavailable; use Ctrl+V or the context menu.",
    );
  }

  focus(): void {
    this.inputEl.focus();
  }

  dispose(): void {
    this.inputEl.removeEventListener("keydown", this.handleKeyDown);
    this.lineHandlers.length = 0;
    this.keyHandlers.length = 0;
    this.wrapper.remove();
  }

  private promptText(): string {
    return this.promptProvider();
  }

  private appendOutput(text: string): void {
    if (text.length === 0) {
      return;
    }
    this.outputEl.append(text);
    this.outputEl.scrollTop = this.outputEl.scrollHeight;
  }

  private insertInputText(text: string): void {
    const start = this.inputEl.selectionStart ?? this.inputEl.value.length;
    const end = this.inputEl.selectionEnd ?? start;
    this.inputEl.setRangeText(text, start, end, "end");
    this.inputEl.focus();
  }

  private writeClipboard(text: string): void {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard?.writeText
    ) {
      void navigator.clipboard.writeText(text).catch(() => {
        this.writeClipboardFallback(text);
      });
      return;
    }
    this.writeClipboardFallback(text);
  }

  private writeClipboardFallback(text: string): void {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      const copied =
        typeof document.execCommand === "function" &&
        document.execCommand("copy");
      area.remove();
      if (!copied) {
        console.warn("[shell] Clipboard copy is unavailable.");
      }
    } catch {
      console.warn("[shell] Clipboard copy is unavailable.");
    }
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const keyEvent: KeyEvent = {
      key: event.key,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
      preventDefault: () => {
        event.preventDefault();
      },
    };
    for (const handler of Array.from(this.keyHandlers)) {
      handler(keyEvent);
    }

    if (event.key === "Enter") {
      if (event.defaultPrevented) {
        return;
      }
      event.preventDefault();
      const line = this.inputEl.value;
      this.inputEl.value = "";
      this.appendOutput(`${this.promptText()}${line}\n`);
      for (const handler of Array.from(this.lineHandlers)) {
        handler(line);
      }
      return;
    }

    if (event.key === "Tab") {
      event.preventDefault();
    }
  };
}

/** DOM terminal used inside the GUI Terminal application window. */
export class WindowTerminalIO extends DomTerminalIO {
  constructor(container: HTMLElement, options: TerminalOptions = {}) {
    super(container, {
      ...options,
      className: options.className ?? "terminal-io terminal-io-window",
    });
  }
}
