import type { CommandHandler, ShellContext } from "../shell";
import { parseLine } from "../parser";
import { writeUsage } from "../format";

const ALIAS_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]*$/;
const RESERVED_ALIASES = new Set(["alias", "unalias"]);

function listAliases(ctx: ShellContext): void {
  const entries = Array.from(ctx.aliases.entries()).sort(([left], [right]) =>
    left.localeCompare(right),
  );
  if (entries.length === 0) {
    ctx.io.writeLine("No aliases defined.");
    return;
  }
  for (const [name, value] of entries) {
    ctx.io.writeLine(`${name}=${value}`);
  }
}

export const aliasCommand: CommandHandler = async (ctx, args) => {
  if (args.length === 0) {
    listAliases(ctx);
    return 0;
  }

  const joined = args.join(" ");
  const equals = joined.indexOf("=");
  if (equals < 0) {
    const name = joined.trim().toLowerCase();
    const value = ctx.aliases.get(name);
    if (value === undefined) {
      ctx.io.writeLine(`Alias not defined: ${name}`);
      return 1;
    }
    ctx.io.writeLine(`${name}=${value}`);
    return 0;
  }

  const name = joined.slice(0, equals).trim().toLowerCase();
  const value = joined.slice(equals + 1).trim();
  if (!ALIAS_NAME_PATTERN.test(name)) {
    ctx.io.writeLine(`Invalid alias name: ${name}`);
    return 1;
  }
  if (RESERVED_ALIASES.has(name)) {
    ctx.io.writeLine(`Cannot alias reserved command: ${name}`);
    return 1;
  }
  if (value.length === 0) {
    writeUsage(ctx, "alias");
    return 1;
  }

  const parsed = parseLine(value);
  if (parsed.errors.length > 0 || parsed.commands.length !== 1) {
    ctx.io.writeLine(`Invalid alias command: ${value}`);
    return 1;
  }

  ctx.aliases.set(name, value);
  return 0;
};
