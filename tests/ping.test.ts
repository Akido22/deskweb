import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRegistryImpl } from "../src/kernel/apps";
import {
  loadSettings,
  normalizeSettings,
  updateSettings,
} from "../src/settings/store";
import { commands } from "../src/shell/commands";
import { isCommandPermissionGranted } from "../src/shell/permissions";
import { Shell } from "../src/shell/shell";
import type { TerminalIO } from "../src/shell/terminalio";
import { MemoryVfs } from "../src/vfs";

class TestIO implements TerminalIO {
  output = "";

  write(text: string): void {
    this.output += text;
  }

  writeLine(text: string): void {
    this.output += `${text}\n`;
  }

  clear(): void {
    this.output = "";
  }

  onLine(): void {
    // Input is driven through executeLine in these tests.
  }

  onKey(): void {
    // Keyboard handling is covered by shell.test.ts.
  }
}

function makeShell(useSettingsGate: boolean) {
  const io = new TestIO();
  const shell = new Shell({
    vfs: new MemoryVfs(),
    io,
    apps: new AppRegistryImpl(),
    permissionCheck: useSettingsGate ? isCommandPermissionGranted : undefined,
  });
  return { shell, io };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("network permission and HTTP ping", () => {
  it("denies ping until terminal network access is enabled, then measures HTTP RTT", async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        ({ status: 200 }) as Response,
    );
    vi.stubGlobal("fetch", fetchMock);
    expect("ping" in commands).toBe(true);

    // The setting defaults to off and the gate reads it on every check.
    expect(normalizeSettings({}).allowTerminalNetwork).toBe(false);
    expect(
      normalizeSettings({ allowTerminalNetwork: true }).allowTerminalNetwork,
    ).toBe(true);
    expect(loadSettings().allowTerminalNetwork).toBe(false);

    const { shell, io } = makeShell(true);
    await shell.executeLine("ping -c 1 example.com");
    expect(io.output).toContain("Access denied: ping requires network access");
    expect(io.output).toContain(
      'Enable "Allow terminal network access" in Settings',
    );
    expect(fetchMock).not.toHaveBeenCalled();

    updateSettings({ allowTerminalNetwork: true });
    io.output = "";
    await shell.executeLine("ping -c 2 -w 2000 example.test");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://example.test/");
    expect(io.output).toContain("HTTP ping, not ICMP: https://example.test/");
    expect(io.output).toContain(
      "Reply from https://example.test/: HTTP 200, time=",
    );
    expect(io.output).toContain("Sent = 2, received = 2, lost = 0 (0% loss)");
    expect(io.output).toContain("Round trip times: min =");

    // A shell without the settings-backed gate keeps the deny-by-default rule.
    const strict = makeShell(false);
    await strict.shell.executeLine("ping -c 1 example.test");
    expect(strict.io.output).toContain(
      "Access denied: ping requires network access",
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reports timeouts, CORS/network failures and rejects non-HTTP targets", async () => {
    updateSettings({ allowTerminalNetwork: true });
    const { shell, io } = makeShell(true);

    // A request that never settles until its timeout aborts it.
    const hangingFetch = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () =>
              reject(
                new DOMException("The operation was aborted", "AbortError"),
              ),
            { once: true },
          );
        }),
    );
    vi.stubGlobal("fetch", hangingFetch);
    await shell.executeLine("ping -c 1 -w 100 https://slow.test/");
    expect(io.output).toContain("HTTP ping, not ICMP: https://slow.test/");
    expect(io.output).toContain("Request timed out after 100 ms");
    expect(io.output).toContain("Sent = 1, received = 0, lost = 1 (100% loss)");
    expect(io.output).toContain("No replies received.");

    // Browsers report CORS rejections and network failures as the same TypeError.
    const failingFetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    vi.stubGlobal("fetch", failingFetch);
    io.output = "";
    await shell.executeLine("ping -c 1 slow.test");
    expect(io.output).toContain(
      "Request failed: network error or CORS blocked (Failed to fetch)",
    );
    expect(io.output).toContain("Sent = 1, received = 0, lost = 1 (100% loss)");

    io.output = "";
    await shell.executeLine("ping ftp://example.com");
    expect(io.output).toContain("only http:// and https:// URLs are supported");
    expect(failingFetch).toHaveBeenCalledTimes(1);
    io.output = "";
    await shell.executeLine("ping");
    expect(io.output).toContain(
      "Usage: ping [-c count] [-w timeout_ms] <host|url>",
    );
    io.output = "";
    await shell.executeLine("ping -c 20 example.com");
    expect(io.output).toContain("ping: count must be between 1 and 10");
  });
});
