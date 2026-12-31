import type { CommandHandler } from "../shell";
import { writeUsage, writeVfsError } from "../format";
import {
  ARCHIVE_LIMITS,
  collectVfsArchive,
  createZip,
} from "../../vfs/archive";

/**
 * Create a stored ZIP archive from VFS files/folders. Packing reuses the
 * archive code from File Manager (`collectVfsArchive` + `createZip`).
 */
export const zip: CommandHandler = async (ctx, args) => {
  const first = args[0];
  if (first === undefined || args.length < 2) {
    writeUsage(ctx, "zip");
    return 1;
  }
  const archiveName = /\.zip$/i.test(first) ? first : `${first}.zip`;
  const archivePath = ctx.vfs.normalize(archiveName, ctx.cwd);
  if (!archivePath.ok) {
    writeVfsError(ctx, archivePath.error);
    return 1;
  }

  const entries = new Map<string, Uint8Array>();
  for (const rawSource of args.slice(1)) {
    const source = ctx.vfs.normalize(rawSource, ctx.cwd);
    if (!source.ok) {
      writeVfsError(ctx, source.error);
      return 1;
    }
    const collected = await collectVfsArchive(ctx.vfs, source.value);
    if (!collected.ok) {
      if (collected.error.path === undefined) {
        ctx.io.writeLine(`zip: ${collected.error.message}`);
      } else {
        writeVfsError(ctx, collected.error);
      }
      return 1;
    }
    for (const [name, data] of collected.value) {
      if (entries.has(name)) {
        ctx.io.writeLine(`zip: duplicate archive entry: ${name}`);
        return 1;
      }
      if (entries.size >= ARCHIVE_LIMITS.files) {
        ctx.io.writeLine(
          `zip: archive would contain more than ${ARCHIVE_LIMITS.files} files`,
        );
        return 1;
      }
      entries.set(name, data);
    }
  }

  let bytes: Uint8Array;
  try {
    bytes = createZip(entries);
  } catch (error) {
    ctx.io.writeLine(
      `zip: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  }
  const written = await ctx.vfs.writeBinary(archivePath.value, bytes, {
    mime: "application/zip",
  });
  if (!written.ok) {
    writeVfsError(ctx, written.error);
    return 1;
  }

  for (const name of entries.keys()) {
    ctx.io.writeLine(`  adding: ${name}`);
  }
  ctx.io.writeLine(
    `Archive created: ${archivePath.value.toUpperCase()} (${entries.size} file(s), ${bytes.byteLength} bytes)`,
  );
  return 0;
};
