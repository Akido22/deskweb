import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DAPP_RPC_METHODS,
  DAPP_RPC_PROTOCOL,
  DAPP_RPC_VERSION,
  DAPP_SANDBOX_CSP,
  DappPermissionError,
  DappRuntime,
  DappSandboxBroker,
  buildDappBootstrap,
  buildDappSandboxDocument,
  createDappRpcDispatcher,
  type DappGuardedServices,
  type DappManifest,
  type DappPackage,
  type DappRpcDispatcher,
  type DappRpcResponse,
} from "../src/dapps";
import {
  AppRegistryImpl,
  type AppContext,
  type AppDefinition,
} from "../src/kernel/apps";
import { MemoryVfs } from "../src/vfs";

const encoder = new TextEncoder();
let dbSequence = 0;
let runtimes: DappRuntime[] = [];
let createdDbs = new Set<string>();

function nextDbName(): string {
  dbSequence += 1;
  return `deskweb-dapp-sandbox-test-${dbSequence}`;
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

function makePackage(
  id = "sandbox-note",
  files: Record<string, string> = {
    "app/index.html":
      '<!doctype html><html><head><link rel="stylesheet" href="./app.css"></head><body><h1>Sandbox</h1><script src="./app.js"></script></body></html>',
    "app/app.css": "h1 { color: #804000; }",
    "app/app.js":
      'document.querySelector("h1").textContent = "Ready in sandbox";',
  },
): DappPackage {
  const manifest: DappManifest = {
    id,
    title: "Sandbox Note",
    version: "1.0.0",
    icon: "📦",
    permissions: ["vfs.read", "storage", "notifications"],
    entry: "app/index.html",
  };
  return {
    format: "json",
    manifest,
    files: new Map(
      Object.entries(files).map(([path, content]) => [
        path,
        encoder.encode(content),
      ]),
    ),
  };
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 1000,
): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("Timed out waiting for sandbox state");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  localStorage.clear();
  runtimes = [];
  createdDbs = new Set<string>();
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const runtime of runtimes) {
    runtime.dispose();
  }
  for (const dbName of createdDbs) {
    await deleteDatabase(dbName);
  }
  localStorage.clear();
});

describe("sandbox HTML builder", () => {
  it("prepends a strict CSP and bootstrap, and inlines only local scripts, styles and images", () => {
    const files = new Map<string, Uint8Array>([
      [
        "app/index.html",
        encoder.encode(
          [
            "<!doctype html><html><head>",
            '<base href="https://example.test/">',
            '<meta http-equiv="refresh" content="0; url=https://example.test/">',
            '<link rel="stylesheet" href="./app.css">',
            '<link rel="stylesheet" href="https://example.test/remote.css">',
            '<link rel="icon" href="favicon.png">',
            "</head><body>",
            '<img id="local" src="./logo.png">',
            '<img id="remote" src="https://example.test/remote.png" srcset="x 1x">',
            '<iframe src="https://example.test/embed"></iframe>',
            '<object data="https://example.test/x.swf"></object>',
            '<embed src="https://example.test/y.swf">',
            '<script src="./app.js"></script>',
            '<script src="https://example.test/remote.js"></script>',
            "</body></html>",
          ].join(""),
        ),
      ],
      ["app/app.css", encoder.encode("h1 { color: #804000; }")],
      [
        "app/app.js",
        encoder.encode('window.answer = "</script><script>alert(1)</script>";'),
      ],
      ["app/logo.png", new Uint8Array([137, 80, 78, 71])],
    ]);
    const bootstrap = "window.__deskwebBoot = true;";
    const html = buildDappSandboxDocument({
      appId: "sandbox-note",
      entryPath: "app/index.html",
      entryHtml: new TextDecoder().decode(files.get("app/index.html")),
      files,
      bootstrap,
    });
    const doc = new DOMParser().parseFromString(html, "text/html");
    const head = doc.head;
    expect(head.firstElementChild?.tagName).toBe("META");
    expect(head.firstElementChild?.getAttribute("http-equiv")).toBe(
      "Content-Security-Policy",
    );
    expect(head.firstElementChild?.getAttribute("content")).toBe(
      DAPP_SANDBOX_CSP,
    );
    expect(
      head.firstElementChild?.nextElementSibling?.getAttribute(
        "data-deskweb-bootstrap",
      ),
    ).toBe("");
    expect(head.firstElementChild?.nextElementSibling?.textContent).toBe(
      bootstrap,
    );
    expect(DAPP_SANDBOX_CSP).toContain("default-src 'none'");
    expect(DAPP_SANDBOX_CSP).toContain("connect-src 'none'");
    expect(DAPP_SANDBOX_CSP).not.toContain("unsafe-eval");
    expect(DAPP_SANDBOX_CSP).not.toContain("https:");

    expect(doc.querySelector("base")).toBeNull();
    expect(doc.querySelector('meta[http-equiv="refresh"]')).toBeNull();
    expect(doc.querySelector("iframe, object, embed")).toBeNull();
    expect(doc.querySelector('link[rel="icon"]')).toBeNull();
    expect(doc.querySelector('link[rel="stylesheet"]')).toBeNull();
    const style = doc.querySelector("style");
    expect(style?.textContent).toBe("h1 { color: #804000; }");

    const scripts = Array.from(doc.querySelectorAll("script"));
    expect(scripts).toHaveLength(2);
    expect(scripts[1]?.hasAttribute("src")).toBe(false);
    expect(scripts[1]?.textContent).toContain("<\\/script>");
    expect(scripts[1]?.textContent).toContain("<script>alert(1)");
    expect(html.match(/<\/script>/g)).toHaveLength(2);

    const localImage = doc.querySelector<HTMLImageElement>("#local");
    expect(localImage?.getAttribute("src")).toBe(
      "data:image/png;base64,iVBORw==",
    );
    const remoteImage = doc.querySelector<HTMLImageElement>("#remote");
    expect(remoteImage?.hasAttribute("src")).toBe(false);
    expect(remoteImage?.hasAttribute("srcset")).toBe(false);
  });

  it("resolves relative assets inside the package and drops missing or escaping references", () => {
    const files = new Map<string, Uint8Array>([
      [
        "app/index.html",
        encoder.encode(
          '<script src="../shared/helper.js"></script><script src="../../outside.js"></script><script src="./missing.js"></script>',
        ),
      ],
      ["shared/helper.js", encoder.encode("window.helper = true;")],
      ["outside.js", encoder.encode("window.outside = true;")],
    ]);
    const html = buildDappSandboxDocument({
      appId: "sandbox-note",
      entryPath: "app/index.html",
      entryHtml: new TextDecoder().decode(files.get("app/index.html")),
      files,
      bootstrap: "/* bridge */",
    });
    const doc = new DOMParser().parseFromString(html, "text/html");
    const scripts = Array.from(doc.querySelectorAll("script")).filter(
      (script) => !script.hasAttribute("data-deskweb-bootstrap"),
    );
    expect(scripts).toHaveLength(1);
    expect(scripts[0]?.textContent).toBe("window.helper = true;");
    expect(html).not.toContain("window.outside");
    expect(doc.querySelector("script[src]")).toBeNull();
  });
});

describe("sandbox bootstrap", () => {
  it("exposes a frozen bridge, posts RPC requests with the parent origin and resolves responses/events", async () => {
    const hostOrigin = "https://host.example";
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const win = frame.contentWindow as (Window & typeof globalThis) | null;
    if (!win) {
      throw new Error("jsdom did not create an iframe window");
    }
    const parent = win.parent;
    const postMessage = vi.fn();
    const originalPostMessage = parent.postMessage;
    Object.defineProperty(parent, "postMessage", {
      value: postMessage,
      configurable: true,
      writable: true,
    });
    try {
      win.eval(buildDappBootstrap({ appId: "sandbox-note", hostOrigin }));
      const api = (
        win as unknown as {
          deskweb: {
            appId: string;
            protocolVersion: number;
            methods: readonly string[];
            request(method: string, params?: unknown): Promise<unknown>;
            on(listener: (event: unknown) => void): () => void;
          };
        }
      ).deskweb;
      expect(Object.isFrozen(api)).toBe(true);
      expect(api.appId).toBe("sandbox-note");
      expect(api.protocolVersion).toBe(DAPP_RPC_VERSION);
      expect(api.methods).toEqual(DAPP_RPC_METHODS);
      expect(postMessage).toHaveBeenCalledWith(
        {
          protocol: DAPP_RPC_PROTOCOL,
          version: DAPP_RPC_VERSION,
          kind: "ready",
          appId: "sandbox-note",
        },
        hostOrigin,
      );
      postMessage.mockClear();

      const pending = api.request("vfs.readFile", { path: "C:\\A.TXT" });
      const request = postMessage.mock.calls[0]?.[0] as {
        kind: string;
        id: number;
        method: string;
        params: unknown;
      };
      expect(postMessage.mock.calls[0]?.[1]).toBe(hostOrigin);
      expect(request).toMatchObject({
        protocol: DAPP_RPC_PROTOCOL,
        version: DAPP_RPC_VERSION,
        kind: "request",
        id: 1,
        method: "vfs.readFile",
        params: { path: "C:\\A.TXT" },
      });
      win.dispatchEvent(
        new win.MessageEvent("message", {
          source: win.parent,
          origin: hostOrigin,
          data: {
            protocol: DAPP_RPC_PROTOCOL,
            version: DAPP_RPC_VERSION,
            kind: "response",
            id: request.id,
            ok: true,
            result: { ok: true, value: "hello" },
          },
        }),
      );
      await expect(pending).resolves.toEqual({ ok: true, value: "hello" });

      const failed = api.request("vfs.writeFile", { path: "C:\\A.TXT" });
      const failure = postMessage.mock.calls[1]?.[0] as { id: number };
      win.dispatchEvent(
        new win.MessageEvent("message", {
          source: win.parent,
          origin: hostOrigin,
          data: {
            protocol: DAPP_RPC_PROTOCOL,
            version: DAPP_RPC_VERSION,
            kind: "response",
            id: failure.id,
            ok: false,
            error: {
              code: "permission-denied",
              message: "No write permission",
            },
          },
        }),
      );
      await expect(failed).rejects.toMatchObject({
        code: "permission-denied",
        message: "No write permission",
      });

      const events: unknown[] = [];
      const unsubscribe = api.on((event) => events.push(event));
      win.dispatchEvent(
        new win.MessageEvent("message", {
          source: win.parent,
          origin: hostOrigin,
          data: {
            protocol: DAPP_RPC_PROTOCOL,
            version: DAPP_RPC_VERSION,
            kind: "event",
            name: "args",
            payload: { path: "C:\\DOC.TXT" },
          },
        }),
      );
      win.dispatchEvent(
        new win.MessageEvent("message", {
          source: win,
          origin: hostOrigin,
          data: {
            protocol: DAPP_RPC_PROTOCOL,
            version: DAPP_RPC_VERSION,
            kind: "event",
            name: "ignored",
            payload: null,
          },
        }),
      );
      expect(events).toEqual([
        { name: "args", payload: { path: "C:\\DOC.TXT" } },
      ]);
      unsubscribe();
      win.dispatchEvent(
        new win.MessageEvent("message", {
          source: win.parent,
          origin: hostOrigin,
          data: {
            protocol: DAPP_RPC_PROTOCOL,
            version: DAPP_RPC_VERSION,
            kind: "event",
            name: "after-unsubscribe",
            payload: null,
          },
        }),
      );
      expect(events).toHaveLength(1);
    } finally {
      Object.defineProperty(parent, "postMessage", {
        value: originalPostMessage,
        configurable: true,
        writable: true,
      });
      frame.remove();
    }
  });
});

describe("sandbox RPC broker", () => {
  function setup() {
    const postMessage = vi.fn();
    const source = { postMessage } as unknown as Window;
    const call = vi.fn(async (method: unknown, params: unknown) => ({
      method,
      params,
    }));
    const dispatcher: DappRpcDispatcher = {
      methods: DAPP_RPC_METHODS,
      call,
    };
    const broker = new DappSandboxBroker({
      appId: "sandbox-note",
      dispatcher,
      target: () => source,
    });
    const message = (
      data: unknown,
      options: { source?: unknown; origin?: string } = {},
    ): MessageEvent =>
      ({
        source: options.source ?? source,
        origin: options.origin ?? "null",
        data,
      }) as MessageEvent;
    return { source, postMessage, call, broker, message };
  }

  it("answers a valid opaque-origin request from the iframe window only", async () => {
    const { postMessage, call, broker, message } = setup();
    broker.handleMessage(
      message({
        protocol: DAPP_RPC_PROTOCOL,
        version: DAPP_RPC_VERSION,
        kind: "request",
        id: 7,
        method: "vfs.readFile",
        params: { path: "C:\\A.TXT" },
      }),
    );
    await flushPromises();
    expect(call).toHaveBeenCalledWith("vfs.readFile", { path: "C:\\A.TXT" });
    expect(postMessage).toHaveBeenCalledWith(
      {
        protocol: DAPP_RPC_PROTOCOL,
        version: DAPP_RPC_VERSION,
        kind: "response",
        id: 7,
        ok: true,
        result: { method: "vfs.readFile", params: { path: "C:\\A.TXT" } },
      },
      "*",
    );
  });

  it("ignores requests from another source/origin, unknown envelopes and duplicate pending ids", async () => {
    const { postMessage, call, broker, message } = setup();
    const otherSource = { postMessage: vi.fn() } as unknown as Window;
    const request = {
      protocol: DAPP_RPC_PROTOCOL,
      version: DAPP_RPC_VERSION,
      kind: "request",
      id: 1,
      method: "vfs.readFile",
      params: { path: "C:\\A.TXT" },
    };
    broker.handleMessage(message(request, { source: otherSource }));
    broker.handleMessage(message(request, { origin: "https://host.example" }));
    broker.handleMessage(message({ ...request, protocol: "other" }));
    broker.handleMessage(message({ ...request, version: 99 }));
    broker.handleMessage(message({ ...request, kind: "event" }));
    broker.handleMessage(message({ ...request, id: null }));
    await flushPromises();
    expect(call).not.toHaveBeenCalled();
    expect(postMessage).not.toHaveBeenCalled();
    expect(otherSource.postMessage).not.toHaveBeenCalled();

    call.mockImplementationOnce(() => new Promise(() => undefined));
    broker.handleMessage(message(request));
    broker.handleMessage(message(request));
    expect(call).toHaveBeenCalledTimes(1);
    await flushPromises();
    expect(postMessage).not.toHaveBeenCalled();
  });

  it("maps dispatcher/permission errors to a wire error without exposing stacks", async () => {
    const { postMessage, call, broker, message } = setup();
    call.mockRejectedValueOnce(
      new DappPermissionError(
        "permission-denied",
        'application "sandbox-note" has no granted "vfs.write" permission',
        { appId: "sandbox-note", permission: "vfs.write" },
      ),
    );
    broker.handleMessage(
      message({
        protocol: DAPP_RPC_PROTOCOL,
        version: DAPP_RPC_VERSION,
        kind: "request",
        id: 2,
        method: "vfs.writeFile",
        params: { path: "C:\\A.TXT", content: "x" },
      }),
    );
    await flushPromises();
    const response = postMessage.mock.calls[0]?.[0] as DappRpcResponse;
    expect(response).toMatchObject({
      kind: "response",
      id: 2,
      ok: false,
      error: { code: "permission-denied" },
    });
    expect(JSON.stringify(response)).not.toContain("stack");
  });

  it("queues host events until the matching bootstrap is ready and stops after dispose", async () => {
    const { postMessage, broker, message } = setup();
    broker.sendEvent("args", { path: "C:\\DOC.TXT" });
    expect(postMessage).not.toHaveBeenCalled();
    broker.handleMessage(
      message({
        protocol: DAPP_RPC_PROTOCOL,
        version: DAPP_RPC_VERSION,
        kind: "ready",
        appId: "other-app",
      }),
    );
    expect(postMessage).not.toHaveBeenCalled();
    broker.handleMessage(
      message({
        protocol: DAPP_RPC_PROTOCOL,
        version: DAPP_RPC_VERSION,
        kind: "ready",
        appId: "sandbox-note",
      }),
    );
    expect(postMessage).toHaveBeenCalledWith(
      {
        protocol: DAPP_RPC_PROTOCOL,
        version: DAPP_RPC_VERSION,
        kind: "event",
        name: "args",
        payload: { path: "C:\\DOC.TXT" },
      },
      "*",
    );
    broker.sendEvent("focus");
    expect(postMessage).toHaveBeenCalledTimes(2);
    broker.dispose();
    postMessage.mockClear();
    broker.sendEvent("after-dispose");
    broker.handleMessage(message({ protocol: DAPP_RPC_PROTOCOL }));
    expect(postMessage).not.toHaveBeenCalled();
  });
});

describe("sandbox RPC dispatcher", () => {
  function setup() {
    const calls = {
      readFile: vi.fn(async () => ({ ok: true, value: "hello" })),
      normalize: vi.fn(() => ({ ok: true, value: "c:\\a.txt" })),
      storageGet: vi.fn(async (_key: string, fallback: unknown) => fallback),
      storageSet: vi.fn(async () => undefined),
      confirm: vi.fn(async () => true),
      notify: vi.fn(),
      fetch: vi.fn(async () => ({
        status: 200,
        statusText: "OK",
        ok: true,
        url: "https://example.test/data",
        headers: {
          forEach(callback: (value: string, key: string) => void) {
            callback("application/json", "content-type");
          },
        },
        text: async () => '{"ok":true}',
      })),
    };
    const services = {
      vfs: {
        readFile: calls.readFile,
        normalize: calls.normalize,
      },
      storage: {
        get: calls.storageGet,
        set: calls.storageSet,
      },
      dialogs: {
        confirm: calls.confirm,
      },
      clipboard: { readText: vi.fn(), writeText: vi.fn() },
      notifications: { show: calls.notify },
      network: { fetch: calls.fetch },
    } as unknown as DappGuardedServices;
    const dispatcher = createDappRpcDispatcher({
      appId: "sandbox-note",
      services,
    });
    return { dispatcher, calls };
  }

  it("allows only whitelisted methods and validates argument shapes", async () => {
    const { dispatcher, calls } = setup();
    expect(new Set(dispatcher.methods)).toEqual(new Set(DAPP_RPC_METHODS));
    expect(dispatcher.methods).toHaveLength(30);
    await expect(dispatcher.call("shell.exec", {})).rejects.toMatchObject({
      name: "DappRpcError",
      code: "method-not-allowed",
    });
    await expect(dispatcher.call("toString", {})).rejects.toMatchObject({
      code: "method-not-allowed",
    });
    await expect(
      dispatcher.call("vfs.readFile", { path: 42 }),
    ).rejects.toMatchObject({ code: "invalid-params" });
    await expect(
      dispatcher.call("vfs.readFile", { path: "C:\\A.TXT", extra: true }),
    ).rejects.toMatchObject({ code: "invalid-params" });
    await expect(
      dispatcher.call("dialogs.confirm", {
        message: "Continue?",
        anchor: { tagName: "DIV" },
      }),
    ).rejects.toMatchObject({ code: "invalid-params" });
    await expect(dispatcher.call("dialogs.confirm", {})).rejects.toMatchObject({
      code: "invalid-params",
    });
    expect(calls.readFile).not.toHaveBeenCalled();
    expect(calls.confirm).not.toHaveBeenCalled();
  });

  it("forwards valid VFS, storage, dialog and notification calls", async () => {
    const { dispatcher, calls } = setup();
    await expect(
      dispatcher.call("vfs.readFile", { path: "C:\\A.TXT" }),
    ).resolves.toEqual({ ok: true, value: "hello" });
    await expect(
      dispatcher.call("vfs.normalize", { input: "a.txt", cwd: "C:\\" }),
    ).resolves.toEqual({ ok: true, value: "c:\\a.txt" });
    await expect(
      dispatcher.call("storage.get", {
        key: "draft",
        fallback: { text: "fallback" },
      }),
    ).resolves.toEqual({ text: "fallback" });
    await expect(
      dispatcher.call("storage.set", {
        key: "draft",
        value: { text: "saved" },
      }),
    ).resolves.toBeNull();
    await expect(
      dispatcher.call("dialogs.confirm", {
        title: "Confirm",
        message: "Continue?",
        okLabel: "Yes",
        cancelLabel: "No",
      }),
    ).resolves.toBe(true);
    await expect(
      dispatcher.call("notifications.show", { message: "Saved" }),
    ).resolves.toBeNull();
    expect(calls.readFile).toHaveBeenCalledWith("C:\\A.TXT");
    expect(calls.normalize).toHaveBeenCalledWith("a.txt", "C:\\");
    expect(calls.storageGet).toHaveBeenCalledWith("draft", {
      text: "fallback",
    });
    expect(calls.storageSet).toHaveBeenCalledWith("draft", { text: "saved" });
    expect(calls.confirm).toHaveBeenCalledWith({
      title: "Confirm",
      message: "Continue?",
      okLabel: "Yes",
      cancelLabel: "No",
    });
    expect(calls.notify).toHaveBeenCalledWith("Saved");
  });

  it("serializes an explicitly called network.fetch and rejects unsafe URLs", async () => {
    const { dispatcher, calls } = setup();
    await expect(
      dispatcher.call("network.fetch", {
        url: "https://example.test/data",
        init: { method: "get", headers: { "x-test": "1" }, body: "q" },
      }),
    ).resolves.toEqual({
      status: 200,
      statusText: "OK",
      ok: true,
      url: "https://example.test/data",
      headers: [["content-type", "application/json"]],
      body: '{"ok":true}',
    });
    expect(calls.fetch).toHaveBeenCalledWith("https://example.test/data", {
      method: "GET",
      headers: [["x-test", "1"]],
      body: "q",
    });
    await expect(
      dispatcher.call("network.fetch", { url: "javascript:alert(1)" }),
    ).rejects.toMatchObject({ code: "invalid-params" });
    await expect(
      dispatcher.call("network.fetch", { url: "file:///C:/secret.txt" }),
    ).rejects.toMatchObject({ code: "invalid-params" });
    expect(calls.fetch).toHaveBeenCalledTimes(1);
  });
});

describe("DappRuntime sandbox registration", () => {
  async function openRuntime(): Promise<{
    runtime: DappRuntime;
    apps: AppRegistryImpl;
    vfs: MemoryVfs;
    notify: ReturnType<typeof vi.fn>;
    onAppsChanged: ReturnType<typeof vi.fn>;
  }> {
    const dbName = nextDbName();
    createdDbs.add(dbName);
    const apps = new AppRegistryImpl();
    const vfs = new MemoryVfs();
    const notify = vi.fn();
    const onAppsChanged = vi.fn();
    const runtime = await DappRuntime.open({
      apps,
      vfs,
      dbName,
      document,
      window,
      notify,
      onAppsChanged,
    });
    runtimes.push(runtime);
    return { runtime, apps, vfs, notify, onAppsChanged };
  }

  it("registers enabled installed apps as sandboxed AppDefinitions and mounts an opaque iframe", async () => {
    const { runtime, apps, onAppsChanged } = await openRuntime();
    expect(onAppsChanged).toHaveBeenCalledTimes(1);
    await runtime.registry.install(makePackage());
    expect(onAppsChanged.mock.calls.length).toBeGreaterThan(1);
    const definition: AppDefinition | undefined = apps.get("sandbox-note");
    expect(definition).toBeDefined();
    expect(definition?.title).toBe("Sandbox Note");
    expect(definition?.icon).toBe("📦");
    expect(definition?.singleton).toBe(true);
    expect(definition?.resizable).toBe(true);

    const instance = definition!.create({} as AppContext);
    expect(instance.root.classList.contains("app-dapp-sandbox")).toBe(true);
    await waitFor(() => instance.root.querySelector("iframe") !== null);
    const iframe = instance.root.querySelector("iframe");
    expect(iframe?.className).toBe("dapp-sandbox-frame");
    expect(iframe?.getAttribute("sandbox")).toBe("allow-scripts");
    expect(iframe?.getAttribute("sandbox")).not.toContain("allow-same-origin");
    expect(iframe?.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(iframe?.getAttribute("srcdoc")).toContain("Content-Security-Policy");
    expect(iframe?.getAttribute("srcdoc")).toContain(
      'defineProperty(window,"deskweb"',
    );
    expect(iframe?.getAttribute("srcdoc")).toContain("Ready in sandbox");
    expect(iframe?.title).toContain("Sandbox Note");

    instance.dispose?.();
    expect(instance.root.querySelector("iframe")).toBeNull();
    expect(instance.root.childElementCount).toBe(0);
  });

  it("keeps the public window.DeskWeb and registerExternalApp path unchanged alongside the sandbox registry", async () => {
    const { runtime, apps } = await openRuntime();
    const hostDefinition: AppDefinition = {
      id: "host-helper",
      title: "Host Helper",
      icon: "★",
      defaultSize: { w: 280, h: 160 },
      create: () => ({ root: document.createElement("div") }),
    };
    apps.register(hostDefinition);
    await runtime.registry.install(makePackage());
    expect(apps.get("host-helper")).toBe(hostDefinition);
    expect(apps.get("sandbox-note")).not.toBe(hostDefinition);
  });

  it("refuses to create a sandbox instance after the app is disabled or uninstalled", async () => {
    const { runtime, apps } = await openRuntime();
    await runtime.registry.install(makePackage());
    const definition = apps.get("sandbox-note")!;
    await runtime.registry.disable("sandbox-note");
    const disabled = definition.create({} as AppContext);
    expect(disabled.root.textContent).toContain("disabled");
    expect(disabled.root.querySelector("iframe")).toBeNull();

    await runtime.registry.uninstall("sandbox-note");
    const removed = definition.create({} as AppContext);
    expect(removed.root.textContent).toContain("no longer installed");
    expect(removed.root.querySelector("iframe")).toBeNull();
  });
});
