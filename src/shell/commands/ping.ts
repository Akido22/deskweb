/**
 * HTTP ping: measures round-trip time with fetch() against an http(s) URL.
 * It is explicitly not ICMP and never opens raw sockets; requests are only
 * possible when the user enabled terminal network access in Settings (the
 * shell checks the `network` permission before this handler runs).
 */
import { abortableDelay } from "../abort";
import { writeUsage } from "../format";
import type { CommandHandler } from "../shell";

export const PING_DEFAULT_COUNT = 4;
export const PING_MAX_COUNT = 10;
export const PING_DEFAULT_TIMEOUT_MS = 5000;
export const PING_MIN_TIMEOUT_MS = 100;
export const PING_MAX_TIMEOUT_MS = 30000;
export const PING_INTERVAL_MS = 1000;

type ProbeResult =
  | { kind: "reply"; rtt: number; status: number }
  | { kind: "timeout" }
  | { kind: "failed"; message: string }
  | { kind: "aborted" };

/** Add https:// to a bare host and accept only http(s) URLs. */
export function normalizePingUrl(target: string): string | null {
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(target)
    ? target
    : `https://${target}`;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

async function probe(
  url: string,
  timeoutMs: number,
  cancel?: AbortSignal,
): Promise<ProbeResult> {
  if (cancel?.aborted) {
    return { kind: "aborted" };
  }
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onCancel = (): void => controller.abort();
  cancel?.addEventListener("abort", onCancel, { once: true });
  const started = performance.now();
  try {
    const response = await fetch(url, {
      method: "GET",
      cache: "no-store",
      mode: "cors",
      redirect: "follow",
      signal: controller.signal,
    });
    const rtt = Math.max(0, Math.round(performance.now() - started));
    return { kind: "reply", rtt, status: response.status };
  } catch (error) {
    if (timedOut) {
      return { kind: "timeout" };
    }
    if (cancel?.aborted) {
      return { kind: "aborted" };
    }
    return {
      kind: "failed",
      message: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
    cancel?.removeEventListener("abort", onCancel);
  }
}

export const ping: CommandHandler = async (ctx, args) => {
  let count = PING_DEFAULT_COUNT;
  let timeoutMs = PING_DEFAULT_TIMEOUT_MS;
  let target: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (arg === "-c" || arg === "-w") {
      const raw = args[index + 1];
      const value = raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : NaN;
      if (arg === "-c") {
        if (
          !Number.isSafeInteger(value) ||
          value < 1 ||
          value > PING_MAX_COUNT
        ) {
          ctx.io.writeLine(
            `ping: count must be between 1 and ${PING_MAX_COUNT}`,
          );
          return 1;
        }
        count = value;
      } else {
        if (
          !Number.isSafeInteger(value) ||
          value < PING_MIN_TIMEOUT_MS ||
          value > PING_MAX_TIMEOUT_MS
        ) {
          ctx.io.writeLine(
            `ping: timeout must be between ${PING_MIN_TIMEOUT_MS} and ${PING_MAX_TIMEOUT_MS} ms`,
          );
          return 1;
        }
        timeoutMs = value;
      }
      index += 1;
    } else if (arg.startsWith("-") && arg.length > 1) {
      ctx.io.writeLine(`ping: unknown option: ${arg}`);
      return 1;
    } else if (target === undefined) {
      target = arg;
    }
  }
  if (target === undefined) {
    writeUsage(ctx, "ping");
    return 1;
  }
  const url = normalizePingUrl(target);
  if (url === null) {
    ctx.io.writeLine(
      `ping: only http:// and https:// URLs are supported: ${target}`,
    );
    return 1;
  }
  if (typeof fetch !== "function") {
    ctx.io.writeLine(
      "ping: HTTP requests are not available in this environment",
    );
    return 1;
  }

  ctx.io.writeLine(`HTTP ping, not ICMP: ${url}`);
  const rtts: number[] = [];
  let sent = 0;
  for (let attempt = 0; attempt < count; attempt += 1) {
    if (ctx.signal?.aborted) {
      break;
    }
    if (attempt > 0) {
      const waited = await abortableDelay(PING_INTERVAL_MS, ctx.signal);
      if (!waited) {
        break;
      }
    }
    sent += 1;
    const result = await probe(url, timeoutMs, ctx.signal);
    if (result.kind === "reply") {
      rtts.push(result.rtt);
      ctx.io.writeLine(
        `Reply from ${url}: HTTP ${result.status}, time=${result.rtt} ms`,
      );
    } else if (result.kind === "timeout") {
      ctx.io.writeLine(`Request timed out after ${timeoutMs} ms`);
    } else if (result.kind === "failed") {
      ctx.io.writeLine(
        `Request failed: network error or CORS blocked (${result.message})`,
      );
    } else {
      break;
    }
  }

  const received = rtts.length;
  const lost = sent - received;
  const lossPercent = sent === 0 ? 0 : Math.round((lost / sent) * 100);
  ctx.io.writeLine("");
  ctx.io.writeLine(`Ping statistics for ${url}:`);
  ctx.io.writeLine(
    `    Sent = ${sent}, received = ${received}, lost = ${lost} (${lossPercent}% loss)`,
  );
  if (received > 0) {
    const min = Math.min(...rtts);
    const max = Math.max(...rtts);
    const avg = Math.round(
      rtts.reduce((sum, value) => sum + value, 0) / received,
    );
    ctx.io.writeLine(
      `    Round trip times: min = ${min} ms, max = ${max} ms, avg = ${avg} ms`,
    );
  } else {
    ctx.io.writeLine("    No replies received.");
  }
  return received > 0 ? 0 : 1;
};
