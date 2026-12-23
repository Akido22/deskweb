/**
 * Persisted shell environment (custom variables and command aliases).
 *
 * The payload is versioned and validated on read; malformed or unavailable
 * localStorage never prevents the shell from starting. `CD` is deliberately
 * not persisted because it is derived from the shell's current directory.
 */

import { parseLine } from "./parser";
import { profileKey } from "../profiles/store";

export const SHELL_STATE_STORAGE_KEY = "deskweb.shell.state";
export const SHELL_STATE_VERSION = 1;
export const MAX_SHELL_STATE_VARIABLES = 64;
export const MAX_SHELL_STATE_ALIASES = 64;
export const MAX_SHELL_STATE_NAME_LENGTH = 64;
export const MAX_SHELL_STATE_VALUE_LENGTH = 512;

const VARIABLE_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ALIAS_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]*$/;
const RESERVED_ALIASES = new Set(["alias", "unalias"]);

export interface ShellState {
  variables: Map<string, string>;
  aliases: Map<string, string>;
}

export function createEmptyShellState(): ShellState {
  return { variables: new Map(), aliases: new Map() };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidVariable(name: string, value: string): boolean {
  return (
    name.length > 0 &&
    name.length <= MAX_SHELL_STATE_NAME_LENGTH &&
    VARIABLE_NAME_PATTERN.test(name) &&
    value.length > 0 &&
    value.length <= MAX_SHELL_STATE_VALUE_LENGTH
  );
}

function isValidAlias(name: string, value: string): boolean {
  if (
    name.length === 0 ||
    name.length > MAX_SHELL_STATE_NAME_LENGTH ||
    value.length === 0 ||
    value.length > MAX_SHELL_STATE_VALUE_LENGTH ||
    !ALIAS_NAME_PATTERN.test(name) ||
    RESERVED_ALIASES.has(name)
  ) {
    return false;
  }
  const parsed = parseLine(value);
  return parsed.errors.length === 0 && parsed.commands.length === 1;
}

/** Read validated persisted shell state. Missing or corrupt data yields empty. */
export function loadShellState(): ShellState {
  const state = createEmptyShellState();
  let raw: string | null;
  try {
    if (typeof localStorage === "undefined") {
      return state;
    }
    raw = localStorage.getItem(profileKey(SHELL_STATE_STORAGE_KEY));
  } catch (error) {
    console.warn(
      `[shell] Failed to load saved state: ${error instanceof Error ? error.message : String(error)}`,
    );
    return state;
  }
  if (raw === null) {
    return state;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return state;
  }
  if (!isRecord(parsed) || parsed["version"] !== SHELL_STATE_VERSION) {
    return state;
  }

  const rawVariables = parsed["variables"];
  if (isRecord(rawVariables)) {
    for (const [rawName, rawValue] of Object.entries(rawVariables)) {
      if (state.variables.size >= MAX_SHELL_STATE_VARIABLES) {
        break;
      }
      if (typeof rawValue !== "string") {
        continue;
      }
      const name = rawName.toUpperCase();
      if (name === "CD" || !isValidVariable(name, rawValue)) {
        continue;
      }
      state.variables.set(name, rawValue);
    }
  }

  const rawAliases = parsed["aliases"];
  if (isRecord(rawAliases)) {
    for (const [rawName, rawValue] of Object.entries(rawAliases)) {
      if (state.aliases.size >= MAX_SHELL_STATE_ALIASES) {
        break;
      }
      if (typeof rawValue !== "string") {
        continue;
      }
      const name = rawName.toLowerCase();
      if (!isValidAlias(name, rawValue)) {
        continue;
      }
      state.aliases.set(name, rawValue);
    }
  }

  return state;
}

/** Persist validated shell state. `CD` is never written and failures are ignored. */
export function saveShellState(state: ShellState): void {
  const variableEntries: Array<[string, string]> = [];
  for (const [rawName, value] of state.variables) {
    if (variableEntries.length >= MAX_SHELL_STATE_VARIABLES) {
      break;
    }
    const name = rawName.toUpperCase();
    if (name === "CD" || !isValidVariable(name, value)) {
      continue;
    }
    variableEntries.push([name, value]);
  }

  const aliasEntries: Array<[string, string]> = [];
  for (const [rawName, value] of state.aliases) {
    if (aliasEntries.length >= MAX_SHELL_STATE_ALIASES) {
      break;
    }
    const name = rawName.toLowerCase();
    if (!isValidAlias(name, value)) {
      continue;
    }
    aliasEntries.push([name, value]);
  }

  try {
    if (typeof localStorage === "undefined") {
      return;
    }
    localStorage.setItem(
      profileKey(SHELL_STATE_STORAGE_KEY),
      JSON.stringify({
        version: SHELL_STATE_VERSION,
        variables: Object.fromEntries(variableEntries),
        aliases: Object.fromEntries(aliasEntries),
      }),
    );
  } catch (error) {
    console.warn(
      `[shell] Failed to save shell state: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
