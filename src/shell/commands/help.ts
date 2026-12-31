import type { CommandHandler, ShellContext } from "../shell";
import { COMMAND_CATEGORY_TITLES, type CommandDefinition } from "./registry";

const TITLE = "DeskWeb 1.5.0 «Amber» shell commands:";

function writeCommandDetails(
  ctx: ShellContext,
  requested: string,
  definition: CommandDefinition,
): void {
  ctx.io.writeLine(definition.usage);
  ctx.io.writeLine(`  ${definition.summary}`);
  ctx.io.writeLine("");
  if (ctx.registry.isAlias(requested)) {
    ctx.io.writeLine(`Alias:       ${requested} -> ${definition.name}`);
  }
  ctx.io.writeLine(
    `Category:    ${COMMAND_CATEGORY_TITLES[definition.category]}`,
  );
  ctx.io.writeLine(`Aliases:     ${definition.aliases?.join(", ") || "none"}`);
  ctx.io.writeLine(
    `Permissions: ${definition.permissions?.join(", ") || "none"}`,
  );
}

export const help: CommandHandler = async (ctx, args) => {
  const requested = args[0];
  if (requested !== undefined) {
    const name = requested.toLowerCase();
    const definition = ctx.registry.get(name);
    if (definition === undefined) {
      ctx.io.writeLine(`Unknown command: ${requested}`);
      return 1;
    }
    writeCommandDetails(ctx, name, definition);
    return 0;
  }

  ctx.io.writeLine(TITLE);
  for (const group of ctx.registry.groups()) {
    const width = Math.max(
      ...group.commands.map((command) => command.usage.length),
    );
    ctx.io.writeLine("");
    ctx.io.writeLine(`${COMMAND_CATEGORY_TITLES[group.category]}:`);
    for (const command of group.commands) {
      ctx.io.writeLine(`  ${command.usage.padEnd(width)}  ${command.summary}`);
    }
  }
  ctx.io.writeLine("");
  ctx.io.writeLine(
    "Type 'help <command>' for usage, category, aliases and permissions.",
  );
  ctx.io.writeLine(
    "Operators: ; (next), && (if previous succeeded), | (pipe), > (redirect)",
  );
  ctx.io.writeLine(
    "Variables and aliases are saved for future sessions; CD follows the current directory.",
  );
  return 0;
};
