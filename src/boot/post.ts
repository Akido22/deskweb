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

export const BIOS_TITLE = "DeskWeb BIOS v0.8.0 «Beige»";
export const BIOS_COPYRIGHT = "Copyright (c) 2026 DeskWeb Project";
export const VERSION_LINE =
  "DeskWeb 0.8.0 «Beige» — (c) 2026 DeskWeb Project";
export const READY_PROMPT = "Press ENTER to continue...";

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

export function buildBiosLines(status: VfsPostStatus): PostLine[] {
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
      text: "Main Processor : Web CPU @ 60 Hz",
      delayAfter: 80,
    },
    {
      text: "Memory Test : 640K OK",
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
