import type { Language } from "../settings/store";

export type { Language };

/** Values interpolated into `{name}` placeholders. */
export type TranslationParams = Readonly<Record<string, string | number>>;

/** One namespace contributes an English and a Russian dictionary. */
export interface TranslationNamespace {
  readonly en: Readonly<Record<string, string>>;
  readonly ru: Readonly<Record<string, string>>;
}
