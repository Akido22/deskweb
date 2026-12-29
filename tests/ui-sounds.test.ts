import { afterEach, describe, expect, it, vi } from "vitest";
import { UiSoundService } from "../src/sound/ui-sounds";

function createFakeAudioContext() {
  const frequency = {
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  };
  const gainParam = {
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  };
  const oscillator = {
    type: "sine",
    frequency,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    onended: null as (() => void) | null,
  };
  const gain = {
    gain: gainParam,
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  const context = {
    state: "running" as AudioContextState,
    currentTime: 1,
    destination: {},
    createOscillator: vi.fn(() => oscillator),
    createGain: vi.fn(() => gain),
    resume: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
  };
  // A function expression keeps `new Ctor()` working like a real constructor.
  const ctor = vi.fn(function FakeAudioContext() {
    return context;
  });
  return { ctor, context, oscillator, gain };
}

describe("UI sounds", () => {
  const originalAudioContext = Object.getOwnPropertyDescriptor(
    window,
    "AudioContext",
  );

  afterEach(() => {
    if (originalAudioContext) {
      Object.defineProperty(window, "AudioContext", originalAudioContext);
    } else {
      Reflect.deleteProperty(window, "AudioContext");
    }
    vi.restoreAllMocks();
  });

  it("stays silent until enabled and gestured, synthesizes a short tone, and tolerates missing WebAudio", () => {
    const fake = createFakeAudioContext();
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: fake.ctor,
    });
    const service = new UiSoundService(window);
    service.setEnabled(true);
    service.play("open");
    expect(fake.ctor).not.toHaveBeenCalled();

    service.setEnabled(false);
    window.dispatchEvent(new Event("pointerdown"));
    expect(fake.ctor).not.toHaveBeenCalled();

    service.setEnabled(true);
    window.dispatchEvent(new Event("keydown"));
    expect(fake.ctor).toHaveBeenCalledTimes(1);
    service.play("notify");
    service.play("open");
    expect(fake.context.createOscillator).toHaveBeenCalledTimes(2);
    expect(fake.oscillator.start).toHaveBeenCalledTimes(2);
    expect(fake.oscillator.stop).toHaveBeenCalledTimes(2);
    expect(fake.oscillator.type).toBe("square");
    expect(
      fake.oscillator.frequency.exponentialRampToValueAtTime,
    ).toHaveBeenCalled();
    expect(fake.gain.gain.exponentialRampToValueAtTime).toHaveBeenCalled();
    service.dispose();
    expect(fake.context.close).toHaveBeenCalledTimes(1);

    Reflect.deleteProperty(window, "AudioContext");
    const silent = new UiSoundService(window);
    silent.setEnabled(true);
    window.dispatchEvent(new Event("pointerdown"));
    expect(() => silent.play("open")).not.toThrow();
    silent.dispose();
  });
});
