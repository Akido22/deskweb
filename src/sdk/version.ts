/**
 * Semantic version of the public DeskWeb App SDK contract.
 *
 * The SDK version is independent from the DeskWeb product version: it only
 * changes when the public surface in `src/sdk/index.ts` changes. Version 1.x
 * guarantees backwards compatibility; a breaking change requires a new major.
 */
export const SDK_VERSION = "1.1.0";

/** Major version of `SDK_VERSION`; 1 means the frozen v1 contract. */
export const SDK_MAJOR_VERSION = Number.parseInt(SDK_VERSION.split(".")[0], 10);
