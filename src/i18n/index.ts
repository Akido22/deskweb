/**
 * Interface translations for DeskWeb.
 *
 * Dictionaries are split into namespaces (one per application plus shared
 * core and shell words) and merged at module load. The flat key space and the
 * `t()` API are unchanged, so live language switching keeps working.
 */
import { loadSettings, updateSettings } from "../settings/store";
import type {
  Language,
  TranslationNamespace,
  TranslationParams,
} from "./types";
import { coreNamespace } from "./namespaces/core";
import { aboutNamespace } from "./namespaces/about";
import { calcNamespace } from "./namespaces/calc";
import { clockNamespace } from "./namespaces/clock";
import { fmNamespace } from "./namespaces/fm";
import { mediaNamespace } from "./namespaces/media";
import { notepadNamespace } from "./namespaces/notepad";
import { paintNamespace } from "./namespaces/paint";
import { recycleNamespace } from "./namespaces/recycle";
import { settingsNamespace } from "./namespaces/settings";
import { shellNamespace } from "./namespaces/shell";
import { taskmgrNamespace } from "./namespaces/taskmgr";
import { terminalNamespace } from "./namespaces/terminal";
import { searchNamespace } from "./namespaces/search";

export type { Language, TranslationNamespace, TranslationParams };

export const DEFAULT_LANGUAGE: Language = "en";
export const SUPPORTED_LANGUAGES: readonly Language[] = ["en", "ru"];

/** All dictionaries in display order. */
export const TRANSLATION_NAMESPACES: readonly TranslationNamespace[] = [
  coreNamespace,
  aboutNamespace,
  calcNamespace,
  clockNamespace,
  fmNamespace,
  mediaNamespace,
  notepadNamespace,
  paintNamespace,
  recycleNamespace,
  settingsNamespace,
  shellNamespace,
  taskmgrNamespace,
  terminalNamespace,
  searchNamespace,
];

function merge(language: Language): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const namespace of TRANSLATION_NAMESPACES) {
    Object.assign(merged, namespace[language]);
  }
  return merged;
}

/** English source strings. These are also the fallback for every language. */
export const ENGLISH_TRANSLATIONS: Readonly<Record<string, string>> =
  merge("en");

/** Russian translations, merged from the same namespaces. */
export const RUSSIAN_TRANSLATIONS: Readonly<Record<string, string>> =
  merge("ru");

/** Read the persisted interface language. Defaults to English. */
export function getLanguage(storage?: Storage): Language {
  return loadSettings(storage).language;
}

/**
 * Persist the interface language without notifying listeners. Use
 * `changeSettings({ language })` when the UI should switch immediately.
 */
export function setLanguage(language: Language, storage?: Storage): Language {
  const normalized: Language = language === "ru" ? "ru" : "en";
  updateSettings({ language: normalized }, storage);
  return normalized;
}

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * Translate a key for an explicit language (or the current persisted one).
 * Missing Russian entries fall back to English, then to the key itself.
 */
export function translate(
  key: string,
  params?: TranslationParams,
  language: Language = getLanguage(),
): string {
  const primary =
    language === "ru" ? RUSSIAN_TRANSLATIONS : ENGLISH_TRANSLATIONS;
  const template = primary[key] ?? ENGLISH_TRANSLATIONS[key] ?? key;
  return interpolate(template, params);
}

/** Translate a key using the current persisted language. */
export function t(key: string, params?: TranslationParams): string {
  return translate(key, params);
}
