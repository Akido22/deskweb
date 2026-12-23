/**
 * Static POST/logo text and timing metadata used by the boot layer.
 */

export type VfsPostStatus = "idb" | "memory" | "failed";

export const POST_COLORS = {
  green: "#00AA00",
  yellow: "#AAAA00",
  red: "#AA0000",
  beige: "#C3B091",
} as const;

export interface PostLine {
  text: string;
  /** Pause printed after this line, in milliseconds. */
  delayAfter: number;
  color?: string;
  highlightBeige?: boolean;
}

export const BIOS_TITLE = "DeskWeb BIOS v0.12.0 «Beige»";
export const BIOS_COPYRIGHT = "Copyright (c) 2026 DeskWeb Project";
export const BIOS_VERSION = "0.5.3";
export const BIOS_VERSION_LINE = `BIOS Version : ${BIOS_VERSION}`;
export const VERSION_LINE = "DeskWeb 0.12.0 «Beige» — (c) 2026 DeskWeb Project";
export const READY_PROMPT = "Press ENTER to continue...";

/** Value printed when a browser hardware hint is missing or invalid. */
export const HARDWARE_UNAVAILABLE = "unavailable";

/**
 * Runtime hardware hints exposed by browsers. Both fields are optional and
 * may be missing or unreliable, so every consumer must tolerate null values.
 */
export interface HardwareInfo {
  /** Logical processor count (`navigator.hardwareConcurrency`), or null. */
  logicalProcessors: number | null;
  /** Approximate system memory in GB (`navigator.deviceMemory`), or null. */
  systemMemoryGb: number | null;
}

const UNKNOWN_HARDWARE: HardwareInfo = {
  logicalProcessors: null,
  systemMemoryGb: null,
};

interface NavigatorHardwareLike {
  hardwareConcurrency?: unknown;
  deviceMemory?: unknown;
}

function positiveInteger(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value > 0
    ? value
    : null;
}

function positiveNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

/**
 * Read hardware hints from the given navigator-like object (the runtime
 * `navigator` by default). Invalid, zero, negative, non-numeric, or missing
 * values are reported as null instead of being guessed.
 */
export function readHardwareInfo(navigatorLike?: unknown): HardwareInfo {
  const source: unknown =
    navigatorLike === undefined && typeof navigator !== "undefined"
      ? navigator
      : navigatorLike;
  if (source === null || typeof source !== "object") {
    return { ...UNKNOWN_HARDWARE };
  }
  const hardware = source as NavigatorHardwareLike;
  return {
    logicalProcessors: positiveInteger(hardware.hardwareConcurrency),
    systemMemoryGb: positiveNumber(hardware.deviceMemory),
  };
}

export function cpuPostLine(hardware: HardwareInfo): string {
  const cores =
    hardware.logicalProcessors === null
      ? HARDWARE_UNAVAILABLE
      : String(hardware.logicalProcessors);
  return `Main Processor : Web CPU @ 60 Hz (logical cores: ${cores})`;
}

export function memoryPostLine(hardware: HardwareInfo): string {
  const memory =
    hardware.systemMemoryGb === null
      ? HARDWARE_UNAVAILABLE
      : `${hardware.systemMemoryGb} GB approx.`;
  return `Memory Test : 640K OK (system RAM: ${memory})`;
}

export const BIOS_LOGO = [
  "  ___  ___ ___ _  ____      _____ ___",
  " |   \\| __/ __| |/ /\\ \\    / / __| _ )",
  " | |) | _|\\__ \\ ' <  \\ \\/\\/ /| _|| _ \\",
  " |___/|___|___/_|\\_\\  \\_/\\_/ |___|___/",
];

export function vfsPostLine(status: VfsPostStatus): {
  text: string;
  color?: string;
} {
  if (status === "memory") {
    return {
      text: "Detecting VFS     : Memory OK (IDB unavailable)",
      color: POST_COLORS.yellow,
    };
  }
  if (status === "failed") {
    return {
      text: "Detecting VFS     : FAILED",
      color: POST_COLORS.red,
    };
  }
  return { text: "Detecting VFS : IndexedDB OK" };
}

export function buildBiosLines(
  status: VfsPostStatus,
  hardware: HardwareInfo = readHardwareInfo(),
): PostLine[] {
  const vfsLine = vfsPostLine(status);

  return [
    {
      text: BIOS_TITLE,
      delayAfter: 0,
      highlightBeige: true,
    },
    {
      text: BIOS_COPYRIGHT,
      delayAfter: 0,
    },
    {
      text: "",
      delayAfter: 200,
    },
    {
      text: BIOS_VERSION_LINE,
      delayAfter: 80,
    },
    {
      text: cpuPostLine(hardware),
      delayAfter: 80,
    },
    {
      text: memoryPostLine(hardware),
      delayAfter: 80,
    },
    {
      text: vfsLine.text,
      delayAfter: 80,
      color: vfsLine.color,
    },
    {
      text: "Detecting Shell : Ready",
      delayAfter: 80,
    },
    {
      text: "Detecting Display : 80x25 text mode OK",
      delayAfter: 80,
    },
  ];
}
