import type { CommandHandler } from "../shell";
import { writeUsage, writeVfsError } from "../format";
import { importArchiveToVfs } from "../../vfs/archive";

/**
 * Extract a ZIP (or TAR) archive into a VFS directory. Extraction reuses the
 * File Manager archive importer, including its preflight and rollback rules.
 */
export const unzip: CommandHandler = async (ctx, args) => {
  const archiveArg = args[0];
  if (archiveArg === undefined) {
    writeUsage(ctx, "unzip");
    return 1;
  }
  const archivePath = ctx.vfs.normalize(archiveArg, ctx.cwd);
  if (!archivePath.ok) {
    writeVfsError(ctx, archivePath.error);
    return 1;
  }
  const destination = ctx.vfs.normalize(args[1] ?? ".", ctx.cwd);
  if (!destination.ok) {
    writeVfsError(ctx, destination.error);
    return 1;
  }

  const stat = await ctx.vfs.stat(archivePath.value);
  if (!stat.ok) {
    writeVfsError(ctx, stat.error);
    return 1;
  }
  if (stat.value.type === "dir") {
    writeVfsError(ctx, {
      code: "E_IS_A_DIR",
      message: "Is a directory",
      path: archivePath.value,
    });
    return 1;
  }
  const archive = await ctx.vfs.readBinary(archivePath.value);
  if (!archive.ok) {
    writeVfsError(ctx, archive.error);
    return 1;
  }

  const result = await importArchiveToVfs(
    ctx.vfs,
    destination.value,
    new Uint8Array(archive.value),
    stat.value.name,
  );
  if (!result.ok) {
    if (result.error.path === undefined) {
      ctx.io.writeLine(`unzip: ${result.error.message}`);
    } else {
      writeVfsError(ctx, result.error);
    }
    return 1;
  }
  ctx.io.writeLine(
    `Extracted ${result.value.files} file(s) to ${destination.value.toUpperCase()}`,
  );
  return 0;
};
