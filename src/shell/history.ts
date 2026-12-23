/**
 * Shell command history: a 100-entry ring buffer persisted in localStorage.
 */

import { profileKey } from "../profiles/store";

export const HISTORY_STORAGE_KEY = "deskweb.shell.history";
export const MAX_HISTORY_ENTRIES = 100;

export class CommandHistory {
  private items: string[] = [];
  /** Cursor for ArrowUp/ArrowDown; equal to length means "new empty line". */
  private cursor = 0;
  private readonly storageKey: string;

  constructor(storageKey = profileKey(HISTORY_STORAGE_KEY)) {
    this.storageKey = storageKey;
    this.items = this.load();
    this.cursor = this.items.length;
  }

  /** Add a command, collapsing consecutive duplicates and trimming to 100. */
  add(line: string): void {
    if (line.trim().length === 0) {
      return;
    }
    const last = this.items[this.items.length - 1];
    if (last === line) {
      this.cursor = this.items.length;
      return;
    }
    this.items.push(line);
    if (this.items.length > MAX_HISTORY_ENTRIES) {
      this.items.splice(0, this.items.length - MAX_HISTORY_ENTRIES);
    }
    this.cursor = this.items.length;
    this.save();
  }

  /** Move backwards. At the oldest entry the oldest entry is returned. */
  up(): string {
    if (this.items.length === 0) {
      return "";
    }
    if (this.cursor > 0) {
      this.cursor -= 1;
    }
    return this.items[this.cursor] ?? "";
  }

  /** Move forwards; past the newest entry an empty line is returned. */
  down(): string {
    if (this.cursor < this.items.length) {
      this.cursor += 1;
    }
    if (this.cursor >= this.items.length) {
      this.cursor = this.items.length;
      return "";
    }
    return this.items[this.cursor] ?? "";
  }

  /** Reset navigation to the "new empty line" position. */
  resetNavigation(): void {
    this.cursor = this.items.length;
  }

  /** Read-only view of stored entries. */
  entries(): readonly string[] {
    return this.items;
  }

  /** Current number of stored entries. */
  size(): number {
    return this.items.length;
  }

  clear(): void {
    this.items = [];
    this.cursor = 0;
    this.save();
  }

  private load(): string[] {
    try {
      if (typeof localStorage === "undefined") {
        return [];
      }
      const raw = localStorage.getItem(this.storageKey);
      if (raw === null) {
        return [];
      }
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return [];
      }
      const items = parsed.filter(
        (entry): entry is string => typeof entry === "string",
      );
      return items.slice(-MAX_HISTORY_ENTRIES);
    } catch (error) {
      console.warn(
        `[shell] Failed to load history: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
  }

  private save(): void {
    try {
      if (typeof localStorage === "undefined") {
        return;
      }
      localStorage.setItem(this.storageKey, JSON.stringify(this.items));
    } catch (error) {
      console.warn(
        `[shell] Failed to persist history: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
