// jsdom has no canvas backend. Returning null is the same behavior tests saw
// before, but without the "Not implemented" console noise.
Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
  configurable: true,
  writable: true,
  value: () => null,
});
