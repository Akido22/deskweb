import type { CommandHandler } from "../shell";

const VARIABLE_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const setCommand: CommandHandler = async (ctx, args) => {
  if (args.length === 0) {
    const entries = Array.from(ctx.variables.entries()).sort(
      ([left], [right]) => left.localeCompare(right),
    );
    for (const [name, value] of entries) {
      ctx.io.writeLine(`${name}=${value}`);
    }
    return 0;
  }

  const joined = args.join(" ");
  const equals = joined.indexOf("=");
  if (equals < 0) {
    const name = joined.trim().toUpperCase();
    if (!VARIABLE_NAME_PATTERN.test(name)) {
      ctx.io.writeLine(`Invalid variable name: ${joined}`);
      return 1;
    }
    const value = ctx.variables.get(name);
    if (value === undefined) {
      ctx.io.writeLine(`${name} is not defined`);
    } else {
      ctx.io.writeLine(`${name}=${value}`);
    }
    return 0;
  }

  const rawName = joined.slice(0, equals).trim();
  const name = rawName.toUpperCase();
  if (!VARIABLE_NAME_PATTERN.test(name)) {
    ctx.io.writeLine(`Invalid variable name: ${rawName}`);
    return 1;
  }
  const value = joined.slice(equals + 1);
  if (value.length === 0) {
    ctx.variables.delete(name);
  } else {
    ctx.variables.set(name, value);
  }
  return 0;
};
