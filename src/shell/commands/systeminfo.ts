import type { CommandHandler } from "../shell";

function timeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/** Print DeskWeb release and browser/platform details available locally. */
export const systeminfo: CommandHandler = async (ctx) => {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  const rows: Array<[string, string]> = [
    ["Platform", nav?.platform || "unknown"],
    ["Browser", nav?.userAgent || "unknown"],
    ["Language", nav?.language || "unknown"],
  ];
  if (nav?.hardwareConcurrency !== undefined) {
    rows.push(["CPU cores", String(nav.hardwareConcurrency)]);
  }
  if (typeof window !== "undefined" && window.screen !== undefined) {
    rows.push(["Screen", `${window.screen.width} x ${window.screen.height}`]);
  }
  const zone = timeZone();
  if (zone !== undefined) {
    rows.push(["Time zone", zone]);
  }

  ctx.io.writeLine("DeskWeb 1.5.0 «Amber» — system information");
  const width = Math.max(...rows.map(([label]) => label.length));
  for (const [label, value] of rows) {
    ctx.io.writeLine(`  ${`${label}:`.padEnd(width + 1)} ${value}`);
  }
  return 0;
};
