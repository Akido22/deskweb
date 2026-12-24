/**
 * Build the sandboxed iframe document from a validated .dapp entry.
 *
 * Local classic scripts and stylesheets are inlined, local images become data
 * URLs, and a strict meta CSP is prepended before any app code. Remote or
 * missing resources are dropped: the only network path available to a .dapp
 * is the permission-checked broker call.
 */
import { encodeBase64, inferMimeType } from "../vfs/binary";

export const DAPP_SANDBOX_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data:",
  "font-src data:",
  "media-src data:",
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const strictDecoder = new TextDecoder("utf-8", { fatal: true });

export interface DappSandboxDocumentOptions {
  appId: string;
  entryPath: string;
  /** Decoded UTF-8 HTML of the manifest entry. */
  entryHtml: string;
  files: ReadonlyMap<string, Uint8Array>;
  /** Generated bridge installed before the first app script. */
  bootstrap: string;
}

function escapeClosingTag(code: string, tag: "script" | "style"): string {
  return code.replace(new RegExp(`</${tag}`, "gi"), `<\\/${tag}`);
}

function resolveLocalReference(
  entryPath: string,
  reference: string,
  files: ReadonlyMap<string, Uint8Array>,
): string | null {
  const value = reference.trim();
  if (
    value === "" ||
    value.startsWith("#") ||
    value.startsWith("//") ||
    /^[a-z][a-z0-9+.-]*:/i.test(value)
  ) {
    return null;
  }
  const withoutSuffix = value.split(/[?#]/, 1)[0] ?? "";
  let decoded: string;
  try {
    decoded = decodeURIComponent(withoutSuffix);
  } catch {
    return null;
  }
  if (decoded.includes("\\") || decoded.includes("\u0000")) {
    return null;
  }
  const segments = decoded.startsWith("/")
    ? decoded.slice(1).split("/")
    : [...entryPath.split("/").slice(0, -1), ...decoded.split("/")];
  const normalized: string[] = [];
  for (const segment of segments) {
    if (segment === "" || segment === ".") {
      continue;
    }
    if (segment === "..") {
      if (normalized.length === 0) {
        return null;
      }
      normalized.pop();
      continue;
    }
    normalized.push(segment);
  }
  const path = normalized.join("/");
  return files.has(path) ? path : null;
}

function decodeLocalText(
  files: ReadonlyMap<string, Uint8Array>,
  path: string,
): string {
  const bytes = files.get(path);
  if (!bytes) {
    throw new Error(`Sandbox resource "${path}" is missing`);
  }
  try {
    return strictDecoder.decode(bytes);
  } catch {
    throw new Error(`Sandbox resource "${path}" is not valid UTF-8`);
  }
}

/**
 * Return a complete HTML document for `iframe.srcdoc`. The document must still
 * be placed in an iframe with only `allow-scripts` (never allow-same-origin).
 */
export function buildDappSandboxDocument(
  options: DappSandboxDocumentOptions,
): string {
  const doc = new DOMParser().parseFromString(options.entryHtml, "text/html");
  const head = doc.head;
  if (!head) {
    throw new Error("Sandbox entry HTML has no document head");
  }

  for (const meta of Array.from(doc.querySelectorAll("meta[http-equiv]"))) {
    if (meta.getAttribute("http-equiv")?.toLowerCase() === "refresh") {
      meta.remove();
    }
  }
  for (const base of Array.from(doc.querySelectorAll("base"))) {
    base.remove();
  }

  for (const script of Array.from(doc.querySelectorAll("script[src]"))) {
    const src = script.getAttribute("src") ?? "";
    const localPath = resolveLocalReference(
      options.entryPath,
      src,
      options.files,
    );
    if (!localPath) {
      script.remove();
      continue;
    }
    const code = escapeClosingTag(
      decodeLocalText(options.files, localPath),
      "script",
    );
    script.removeAttribute("src");
    script.removeAttribute("integrity");
    script.removeAttribute("crossorigin");
    script.removeAttribute("referrerpolicy");
    script.textContent = code;
  }

  for (const link of Array.from(doc.querySelectorAll("link"))) {
    const rel = (link.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
    if (!rel.includes("stylesheet")) {
      link.remove();
      continue;
    }
    const localPath = resolveLocalReference(
      options.entryPath,
      link.getAttribute("href") ?? "",
      options.files,
    );
    if (!localPath) {
      link.remove();
      continue;
    }
    const style = doc.createElement("style");
    const media = link.getAttribute("media");
    if (media !== null) {
      style.setAttribute("media", media);
    }
    style.textContent = escapeClosingTag(
      decodeLocalText(options.files, localPath),
      "style",
    );
    link.replaceWith(style);
  }

  for (const element of Array.from(doc.querySelectorAll("[srcset]"))) {
    element.removeAttribute("srcset");
  }
  for (const image of Array.from(doc.querySelectorAll("img"))) {
    const localPath = resolveLocalReference(
      options.entryPath,
      image.getAttribute("src") ?? "",
      options.files,
    );
    if (!localPath) {
      image.removeAttribute("src");
      continue;
    }
    const bytes = options.files.get(localPath) ?? new Uint8Array();
    const mime = inferMimeType(localPath);
    image.setAttribute("src", `data:${mime};base64,${encodeBase64(bytes)}`);
  }
  for (const nested of Array.from(
    doc.querySelectorAll("iframe, object, embed"),
  )) {
    nested.remove();
  }

  const csp = doc.createElement("meta");
  csp.setAttribute("http-equiv", "Content-Security-Policy");
  csp.setAttribute("content", DAPP_SANDBOX_CSP);
  head.prepend(csp);
  const bootstrap = doc.createElement("script");
  bootstrap.setAttribute("data-deskweb-bootstrap", "");
  bootstrap.textContent = escapeClosingTag(options.bootstrap, "script");
  head.insertBefore(bootstrap, csp.nextSibling);

  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}
