/**
 * Brokered RPC between an opaque-origin .dapp iframe and host services.
 *
 * The iframe never receives host objects. Every request is checked for its
 * source window, opaque ("null") origin, protocol envelope, method whitelist
 * and argument shape before a guarded host service is called.
 */
import { DappPermissionError } from "./permissions";
import type { DappGuardedServices } from "./service-guards";

export const DAPP_RPC_PROTOCOL = "deskweb.dapp.rpc";
export const DAPP_RPC_VERSION = 1;
export const DAPP_RPC_MAX_NETWORK_BODY_BYTES = 1024 * 1024;
export const DAPP_RPC_EVENT_QUEUE_LIMIT = 64;

export const DAPP_RPC_METHODS = [
  "vfs.readFile",
  "vfs.readBinary",
  "vfs.readBlob",
  "vfs.exists",
  "vfs.stat",
  "vfs.ls",
  "vfs.writeFile",
  "vfs.writeBinary",
  "vfs.mkdir",
  "vfs.rm",
  "vfs.copy",
  "vfs.move",
  "vfs.normalize",
  "vfs.exportJson",
  "vfs.importJson",
  "vfs.clear",
  "storage.get",
  "storage.set",
  "storage.remove",
  "storage.clear",
  "storage.getVersion",
  "dialogs.confirm",
  "dialogs.alert",
  "dialogs.prompt",
  "dialogs.openFile",
  "dialogs.saveFile",
  "clipboard.readText",
  "clipboard.writeText",
  "notifications.show",
  "network.fetch",
] as const;

export type DappRpcMethod = (typeof DAPP_RPC_METHODS)[number];

export type DappRpcErrorCode =
  "invalid-request" | "method-not-allowed" | "invalid-params" | "rpc-failed";

export class DappRpcError extends Error {
  readonly code: DappRpcErrorCode;

  constructor(code: DappRpcErrorCode, message: string) {
    super(`[dapp-rpc] ${message}`);
    this.name = "DappRpcError";
    this.code = code;
  }
}

export interface DappRpcDispatcherOptions {
  appId: string;
  /** Guarded services; each call re-checks the permission manager. */
  services: DappGuardedServices;
}

export interface DappRpcDispatcher {
  readonly methods: readonly DappRpcMethod[];
  call(method: unknown, params?: unknown): Promise<unknown>;
}

export interface DappRpcWireError {
  code: string;
  message: string;
}

export type DappRpcResponse =
  | {
      protocol: typeof DAPP_RPC_PROTOCOL;
      version: typeof DAPP_RPC_VERSION;
      kind: "response";
      id: number | string;
      ok: true;
      result: unknown;
    }
  | {
      protocol: typeof DAPP_RPC_PROTOCOL;
      version: typeof DAPP_RPC_VERSION;
      kind: "response";
      id: number | string;
      ok: false;
      error: DappRpcWireError;
    };

const encoder = new TextEncoder();
const NETWORK_METHODS = new Set([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function invalidParams(message: string): never {
  throw new DappRpcError("invalid-params", message);
}

function argRecord(
  params: unknown,
  allowed: readonly string[],
  required: readonly string[] = [],
): Record<string, unknown> {
  const value = params === undefined ? {} : params;
  if (!isRecord(value)) {
    invalidParams("params must be an object");
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      invalidParams(`unknown parameter "${key}"`);
    }
  }
  for (const key of required) {
    if (!hasOwn(value, key)) {
      invalidParams(`missing parameter "${key}"`);
    }
  }
  return value;
}

function stringArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string") {
    invalidParams(`parameter "${key}" must be a string`);
  }
  return value;
}

function optionalStringArg(
  args: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = args[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    invalidParams(`parameter "${key}" must be a string`);
  }
  return value;
}

function dialogOptions(
  params: unknown,
  allowed: readonly string[],
  requireMessage: boolean,
): Record<string, string> {
  const args = argRecord(params, allowed, requireMessage ? ["message"] : []);
  const options: Record<string, string> = {};
  for (const key of allowed) {
    const value = optionalStringArg(args, key);
    if (value !== undefined) {
      options[key] = value;
    }
  }
  return options;
}

function isUint8Array(value: unknown): value is Uint8Array {
  return (
    value instanceof Uint8Array ||
    (ArrayBuffer.isView(value) &&
      Object.prototype.toString.call(value) === "[object Uint8Array]")
  );
}

function binaryContent(value: unknown): ArrayBuffer | Uint8Array | Blob {
  if (value instanceof ArrayBuffer || isUint8Array(value)) {
    return value;
  }
  if (typeof Blob !== "undefined" && value instanceof Blob) {
    return value;
  }
  invalidParams(
    'parameter "content" must be an ArrayBuffer, Uint8Array or Blob',
  );
}

function headerPairs(value: unknown): [string, string][] {
  const pairs: [string, string][] = [];
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (
        !Array.isArray(entry) ||
        entry.length !== 2 ||
        typeof entry[0] !== "string" ||
        typeof entry[1] !== "string"
      ) {
        invalidParams('parameter "headers" must contain string pairs');
      }
      pairs.push([entry[0], entry[1]]);
    }
    return pairs;
  }
  if (isRecord(value)) {
    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry !== "string") {
        invalidParams('parameter "headers" must contain string values');
      }
      pairs.push([key, entry]);
    }
    return pairs;
  }
  invalidParams('parameter "headers" must be an object or array of pairs');
}

function networkInit(value: unknown): RequestInit {
  if (value === undefined) {
    return {};
  }
  const args = argRecord(value, [
    "method",
    "headers",
    "body",
    "redirect",
    "credentials",
  ]);
  const init: RequestInit = {};
  if (hasOwn(args, "method")) {
    const method = stringArg(args, "method").toUpperCase();
    if (!NETWORK_METHODS.has(method)) {
      invalidParams(`unsupported HTTP method "${method}"`);
    }
    init.method = method;
  }
  if (hasOwn(args, "headers")) {
    init.headers = headerPairs(args["headers"]);
  }
  if (hasOwn(args, "body")) {
    init.body = stringArg(args, "body");
  }
  if (hasOwn(args, "redirect")) {
    const redirect = stringArg(args, "redirect");
    if (
      redirect !== "follow" &&
      redirect !== "error" &&
      redirect !== "manual"
    ) {
      invalidParams(`unsupported redirect mode "${redirect}"`);
    }
    init.redirect = redirect;
  }
  if (hasOwn(args, "credentials")) {
    const credentials = stringArg(args, "credentials");
    if (
      credentials !== "omit" &&
      credentials !== "same-origin" &&
      credentials !== "include"
    ) {
      invalidParams(`unsupported credentials mode "${credentials}"`);
    }
    init.credentials = credentials;
  }
  return init;
}

function networkUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    invalidParams('parameter "url" must be an absolute URL');
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    invalidParams('network.fetch only supports "http:" and "https:" URLs');
  }
  return url.href;
}

/**
 * Build a validated RPC dispatcher over guarded services. The handler table is
 * the whitelist: an unlisted method never reaches a host service.
 */
export function createDappRpcDispatcher(
  options: DappRpcDispatcherOptions,
): DappRpcDispatcher {
  const { services } = options;
  const handlers: Record<
    DappRpcMethod,
    (params: unknown) => Promise<unknown> | unknown
  > = {
    "vfs.readFile": async (params) => {
      const args = argRecord(params, ["path"], ["path"]);
      return services.vfs.readFile(stringArg(args, "path"));
    },
    "vfs.readBinary": async (params) => {
      const args = argRecord(params, ["path"], ["path"]);
      return services.vfs.readBinary(stringArg(args, "path"));
    },
    "vfs.readBlob": async (params) => {
      const args = argRecord(params, ["path"], ["path"]);
      return services.vfs.readBlob(stringArg(args, "path"));
    },
    "vfs.exists": async (params) => {
      const args = argRecord(params, ["path"], ["path"]);
      return services.vfs.exists(stringArg(args, "path"));
    },
    "vfs.stat": async (params) => {
      const args = argRecord(params, ["path"], ["path"]);
      return services.vfs.stat(stringArg(args, "path"));
    },
    "vfs.ls": async (params) => {
      const args = argRecord(params, ["path"], ["path"]);
      return services.vfs.ls(stringArg(args, "path"));
    },
    "vfs.writeFile": async (params) => {
      const args = argRecord(params, ["path", "content"], ["path", "content"]);
      return services.vfs.writeFile(
        stringArg(args, "path"),
        stringArg(args, "content"),
      );
    },
    "vfs.writeBinary": async (params) => {
      const args = argRecord(
        params,
        ["path", "content", "options"],
        ["path", "content"],
      );
      let writeOptions: { mime?: string } | undefined;
      if (args["options"] !== undefined) {
        const optionsArgs = argRecord(args["options"], ["mime"]);
        const mime = optionalStringArg(optionsArgs, "mime");
        writeOptions = mime === undefined ? {} : { mime };
      }
      return services.vfs.writeBinary(
        stringArg(args, "path"),
        binaryContent(args["content"]),
        writeOptions,
      );
    },
    "vfs.mkdir": async (params) => {
      const args = argRecord(params, ["path"], ["path"]);
      return services.vfs.mkdir(stringArg(args, "path"));
    },
    "vfs.rm": async (params) => {
      const args = argRecord(params, ["path", "recursive"], ["path"]);
      if (
        args["recursive"] !== undefined &&
        typeof args["recursive"] !== "boolean"
      ) {
        invalidParams('parameter "recursive" must be a boolean');
      }
      return services.vfs.rm(stringArg(args, "path"), {
        recursive: args["recursive"] === true,
      });
    },
    "vfs.copy": async (params) => {
      const args = argRecord(params, ["src", "dst"], ["src", "dst"]);
      return services.vfs.copy(stringArg(args, "src"), stringArg(args, "dst"));
    },
    "vfs.move": async (params) => {
      const args = argRecord(params, ["src", "dst"], ["src", "dst"]);
      return services.vfs.move(stringArg(args, "src"), stringArg(args, "dst"));
    },
    "vfs.normalize": (params) => {
      const args = argRecord(params, ["input", "cwd"], ["input", "cwd"]);
      return services.vfs.normalize(
        stringArg(args, "input"),
        stringArg(args, "cwd"),
      );
    },
    "vfs.exportJson": async (params) => {
      argRecord(params, []);
      return services.vfs.exportJson();
    },
    "vfs.importJson": async (params) => {
      const args = argRecord(params, ["json"], ["json"]);
      return services.vfs.importJson(stringArg(args, "json"));
    },
    "vfs.clear": async (params) => {
      argRecord(params, []);
      return services.vfs.clear();
    },
    "storage.get": async (params) => {
      const args = argRecord(params, ["key", "fallback"], ["key"]);
      return services.storage.get(
        stringArg(args, "key"),
        hasOwn(args, "fallback") ? args["fallback"] : null,
      );
    },
    "storage.set": async (params) => {
      const args = argRecord(params, ["key", "value"], ["key", "value"]);
      await services.storage.set(stringArg(args, "key"), args["value"]);
      return null;
    },
    "storage.remove": async (params) => {
      const args = argRecord(params, ["key"], ["key"]);
      await services.storage.remove(stringArg(args, "key"));
      return null;
    },
    "storage.clear": async (params) => {
      argRecord(params, []);
      await services.storage.clear();
      return null;
    },
    "storage.getVersion": async (params) => {
      argRecord(params, []);
      return services.storage.getVersion();
    },
    "dialogs.confirm": async (params) => {
      return services.dialogs.confirm(
        dialogOptions(
          params,
          ["title", "message", "okLabel", "cancelLabel"],
          true,
        ) as unknown as Parameters<typeof services.dialogs.confirm>[0],
      );
    },
    "dialogs.alert": async (params) => {
      return services.dialogs.alert(
        dialogOptions(
          params,
          ["title", "message", "okLabel"],
          true,
        ) as unknown as Parameters<typeof services.dialogs.alert>[0],
      );
    },
    "dialogs.prompt": async (params) => {
      return services.dialogs.prompt(
        dialogOptions(
          params,
          ["title", "message", "defaultValue", "okLabel", "cancelLabel"],
          true,
        ) as unknown as Parameters<typeof services.dialogs.prompt>[0],
      );
    },
    "dialogs.openFile": async (params) => {
      return services.dialogs.openFile(
        dialogOptions(
          params,
          ["title", "message", "startPath", "pathAria"],
          false,
        ) as unknown as Parameters<typeof services.dialogs.openFile>[0],
      );
    },
    "dialogs.saveFile": async (params) => {
      return services.dialogs.saveFile(
        dialogOptions(
          params,
          ["title", "message", "startPath", "pathAria"],
          false,
        ) as unknown as Parameters<typeof services.dialogs.saveFile>[0],
      );
    },
    "clipboard.readText": async (params) => {
      argRecord(params, []);
      return services.clipboard.readText();
    },
    "clipboard.writeText": async (params) => {
      const args = argRecord(params, ["text"], ["text"]);
      await services.clipboard.writeText(stringArg(args, "text"));
      return null;
    },
    "notifications.show": (params) => {
      const args = argRecord(params, ["message"], ["message"]);
      services.notifications.show(stringArg(args, "message"));
      return null;
    },
    "network.fetch": async (params) => {
      const args = argRecord(params, ["url", "init"], ["url"]);
      const url = networkUrl(stringArg(args, "url"));
      const response = await services.network.fetch(
        url,
        networkInit(args["init"]),
      );
      const text = await response.text();
      if (encoder.encode(text).byteLength > DAPP_RPC_MAX_NETWORK_BODY_BYTES) {
        throw new DappRpcError(
          "rpc-failed",
          "network response body exceeds the sandbox limit",
        );
      }
      const headers: [string, string][] = [];
      response.headers.forEach((value, key) => {
        headers.push([key, value]);
      });
      return {
        status: response.status,
        statusText: response.statusText,
        ok: response.ok,
        url: response.url,
        headers,
        body: text,
      };
    },
  };

  return {
    methods: DAPP_RPC_METHODS,
    call(method: unknown, params?: unknown): Promise<unknown> {
      return Promise.resolve().then(() => {
        if (typeof method !== "string" || !hasOwn(handlers, method)) {
          throw new DappRpcError(
            "method-not-allowed",
            `RPC method "${String(method)}" is not allowed`,
          );
        }
        return handlers[method as DappRpcMethod](params);
      });
    },
  };
}

function wireError(error: unknown): DappRpcWireError {
  if (error instanceof DappRpcError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof DappPermissionError) {
    return { code: error.code, message: error.message };
  }
  if (isRecord(error)) {
    const code = error["code"];
    const message = error["message"];
    if (typeof code === "string" && typeof message === "string") {
      return { code, message };
    }
  }
  return { code: "rpc-failed", message: "Sandbox service call failed" };
}

export interface DappSandboxBrokerOptions {
  appId: string;
  dispatcher: DappRpcDispatcher;
  /** Current iframe window. Must be the same object as MessageEvent.source. */
  target: () => Window | null;
}

/**
 * Validated postMessage endpoint for one sandboxed iframe. Attach its
 * `handleMessage` to the host window's message event and dispose it with the
 * app window.
 */
export class DappSandboxBroker {
  private ready = false;
  private disposed = false;
  private readonly pending = new Set<number | string>();
  private readonly queuedEvents: Array<Record<string, unknown>> = [];

  constructor(private readonly options: DappSandboxBrokerOptions) {}

  readonly handleMessage = (event: MessageEvent): void => {
    if (this.disposed) {
      return;
    }
    const target = this.options.target();
    if (!target || event.source !== target || event.origin !== "null") {
      return;
    }
    const data: unknown = event.data;
    if (
      !isRecord(data) ||
      data["protocol"] !== DAPP_RPC_PROTOCOL ||
      data["version"] !== DAPP_RPC_VERSION
    ) {
      return;
    }
    if (data["kind"] === "ready") {
      if (data["appId"] === this.options.appId) {
        this.ready = true;
        this.flushEvents();
      }
      return;
    }
    if (data["kind"] !== "request") {
      return;
    }
    const id = data["id"];
    if (
      !(
        (typeof id === "number" && Number.isFinite(id)) ||
        (typeof id === "string" && id.length > 0 && id.length <= 128)
      ) ||
      this.pending.has(id)
    ) {
      return;
    }
    this.pending.add(id);
    void this.options.dispatcher.call(data["method"], data["params"]).then(
      (result) => {
        this.pending.delete(id);
        this.respond({
          protocol: DAPP_RPC_PROTOCOL,
          version: DAPP_RPC_VERSION,
          kind: "response",
          id,
          ok: true,
          result: result === undefined ? null : result,
        });
      },
      (error: unknown) => {
        this.pending.delete(id);
        this.respond({
          protocol: DAPP_RPC_PROTOCOL,
          version: DAPP_RPC_VERSION,
          kind: "response",
          id,
          ok: false,
          error: wireError(error),
        });
      },
    );
  };

  /** Queue a host → app event until the sandbox bootstrap sends "ready". */
  sendEvent(name: string, payload?: unknown): void {
    if (this.disposed || typeof name !== "string" || name.length === 0) {
      return;
    }
    const message: Record<string, unknown> = {
      protocol: DAPP_RPC_PROTOCOL,
      version: DAPP_RPC_VERSION,
      kind: "event",
      name,
      payload: payload === undefined ? null : payload,
    };
    if (!this.ready) {
      this.queuedEvents.push(message);
      while (this.queuedEvents.length > DAPP_RPC_EVENT_QUEUE_LIMIT) {
        this.queuedEvents.shift();
      }
      return;
    }
    this.post(message);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.ready = false;
    this.queuedEvents.length = 0;
    this.pending.clear();
  }

  private flushEvents(): void {
    for (const message of this.queuedEvents.splice(0)) {
      this.post(message);
    }
  }

  private respond(response: DappRpcResponse): void {
    this.post(response as unknown as Record<string, unknown>);
  }

  private post(message: Record<string, unknown>): void {
    if (this.disposed) {
      return;
    }
    const target = this.options.target();
    if (!target) {
      return;
    }
    try {
      // The sandbox document has an opaque origin, so "*" is the only
      // targetOrigin accepted by postMessage; it is sent directly to the
      // already verified iframe window only.
      target.postMessage(message, "*");
    } catch (error) {
      console.warn(
        `[dapp-rpc] Could not deliver message to sandbox: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

export interface DappBootstrapOptions {
  appId: string;
  /** Parent origin used as the iframe→host targetOrigin; "*" for null origin. */
  hostOrigin: string;
}

/**
 * Inline bridge installed at the top of every sandbox document. It exposes a
 * frozen API and never receives host objects or host storage references.
 */
export function buildDappBootstrap(options: DappBootstrapOptions): string {
  const config = JSON.stringify({
    appId: options.appId,
    hostOrigin: options.hostOrigin,
    protocol: DAPP_RPC_PROTOCOL,
    version: DAPP_RPC_VERSION,
    methods: DAPP_RPC_METHODS,
  });
  return `(function(){var cfg=${config};var pending=new Map();var nextId=1;var listeners=new Set();function fail(code,message){var e=new Error(message||"Sandbox request failed");e.code=code||"rpc-failed";return e;}function request(method,params){return new Promise(function(resolve,reject){var id=nextId++;pending.set(id,{resolve:resolve,reject:reject});try{parent.postMessage({protocol:cfg.protocol,version:cfg.version,kind:"request",id:id,method:method,params:params===undefined?null:params},cfg.hostOrigin);}catch(error){pending.delete(id);reject(fail("bridge-failed","Could not reach the host bridge"));}});}window.addEventListener("message",function(event){if(event.source!==parent)return;var data=event.data;if(!data||data.protocol!==cfg.protocol||data.version!==cfg.version)return;if(data.kind==="response"){var entry=pending.get(data.id);if(!entry)return;pending.delete(data.id);if(data.ok){entry.resolve(data.result===undefined?null:data.result);}else{entry.reject(fail(data.error&&data.error.code,data.error&&data.error.message));}}else if(data.kind==="event"){listeners.forEach(function(listener){try{listener({name:data.name,payload:data.payload});}catch(error){}});}});var api=Object.freeze({appId:cfg.appId,protocolVersion:cfg.version,methods:Object.freeze(cfg.methods.slice()),request:request,on:function(listener){if(typeof listener!=="function")throw new TypeError("listener must be a function");listeners.add(listener);return function(){listeners.delete(listener);};}});Object.defineProperty(window,"deskweb",{value:api,writable:false,configurable:false});try{parent.postMessage({protocol:cfg.protocol,version:cfg.version,kind:"ready",appId:cfg.appId},cfg.hostOrigin);}catch(error){}})();`;
}
