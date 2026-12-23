/**
 * Validation helpers for the public App SDK. External applications may be
 * written in plain JavaScript, so bad definitions are rejected with a clear
 * message instead of failing later when a window is opened.
 */
import type { AppDefinition, AppSize } from "../kernel/apps";

const APP_ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

function isPositiveSize(value: unknown): value is AppSize {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const size = value as { w?: unknown; h?: unknown };
  return (
    typeof size.w === "number" &&
    Number.isFinite(size.w) &&
    size.w > 0 &&
    typeof size.h === "number" &&
    Number.isFinite(size.h) &&
    size.h > 0
  );
}

/** Identity helper that validates an application definition. */
export function defineApp(definition: AppDefinition): AppDefinition {
  if (typeof definition !== "object" || definition === null) {
    throw new TypeError("[sdk] App definition must be an object");
  }
  const { id, title, icon, defaultSize, minSize } = definition;
  if (typeof id !== "string" || !APP_ID_PATTERN.test(id)) {
    throw new TypeError(
      `[sdk] Invalid app id "${String(id)}": use lowercase letters, digits, dots, dashes or underscores`,
    );
  }
  if (typeof title !== "string" || title.trim() === "") {
    throw new TypeError(`[sdk] App "${id}" must have a non-empty title`);
  }
  if (typeof icon !== "string" || icon.trim() === "") {
    throw new TypeError(`[sdk] App "${id}" must have an icon`);
  }
  if (!isPositiveSize(defaultSize)) {
    throw new TypeError(
      `[sdk] App "${id}" must define a positive defaultSize { w, h }`,
    );
  }
  if (minSize !== undefined && !isPositiveSize(minSize)) {
    throw new TypeError(
      `[sdk] App "${id}" has an invalid minSize; expected positive { w, h }`,
    );
  }
  if (typeof definition.create !== "function") {
    throw new TypeError(`[sdk] App "${id}" must implement create(ctx)`);
  }
  if (
    definition.storageNamespace !== undefined &&
    (definition.storageNamespace === "" ||
      !definition.storageNamespace.endsWith("."))
  ) {
    throw new TypeError(
      `[sdk] App "${id}" storageNamespace must be a non-empty key prefix ending with "."`,
    );
  }
  return definition;
}
