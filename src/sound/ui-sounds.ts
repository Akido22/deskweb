/**
 * Small synthesized UI sounds (no external audio files, no network).
 *
 * The service only creates an AudioContext after the user has interacted with
 * the page and the `sounds` preference is enabled. Everything is best-effort:
 * missing WebAudio, a suspended context or a thrown audio error never break
 * the UI (the sound is simply skipped).
 */

export type UiSoundName = "open" | "close" | "minimize" | "restore" | "notify";

interface UiSoundSpec {
  startFrequency: number;
  endFrequency: number;
  durationMs: number;
  type: OscillatorType;
  /** Peak gain, kept low so the cues stay discreet. */
  gain: number;
}

const SOUND_SPECS: Readonly<Record<UiSoundName, UiSoundSpec>> = {
  open: {
    startFrequency: 520,
    endFrequency: 780,
    durationMs: 90,
    type: "square",
    gain: 0.035,
  },
  close: {
    startFrequency: 460,
    endFrequency: 240,
    durationMs: 80,
    type: "square",
    gain: 0.03,
  },
  minimize: {
    startFrequency: 420,
    endFrequency: 280,
    durationMs: 70,
    type: "triangle",
    gain: 0.035,
  },
  restore: {
    startFrequency: 360,
    endFrequency: 620,
    durationMs: 80,
    type: "triangle",
    gain: 0.035,
  },
  notify: {
    startFrequency: 880,
    endFrequency: 880,
    durationMs: 120,
    type: "sine",
    gain: 0.045,
  },
};

type AudioWindow = Window & {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
};

export class UiSoundService {
  private context: AudioContext | null = null;
  private enabled = false;
  private unlocked = false;
  private disposed = false;

  constructor(private readonly win: Window = window) {
    this.win.addEventListener("pointerdown", this.handleGesture, {
      capture: true,
      passive: true,
    });
    this.win.addEventListener("keydown", this.handleGesture, {
      capture: true,
    });
  }

  /** Mirror the persisted `sounds` preference. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  /** Play a cue, or silently do nothing while disabled/locked/unsupported. */
  play(name: UiSoundName): void {
    if (this.disposed || !this.enabled || !this.unlocked) {
      return;
    }
    const context = this.ensureContext();
    if (!context) {
      return;
    }
    if (context.state !== "running") {
      // Autoplay policies keep the context suspended until a real gesture.
      // Never queue sounds: just try to resume for the next interaction.
      try {
        void context.resume().catch(() => undefined);
      } catch {
        // Missing resume() or a rejected promise: stay silent.
      }
      return;
    }
    this.emit(context, SOUND_SPECS[name]);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.win.removeEventListener("pointerdown", this.handleGesture, {
      capture: true,
    });
    this.win.removeEventListener("keydown", this.handleGesture, {
      capture: true,
    });
    const context = this.context;
    this.context = null;
    if (context) {
      try {
        void context.close().catch(() => undefined);
      } catch {
        // Closing is best-effort in environments with partial WebAudio.
      }
    }
  }

  private readonly handleGesture = (): void => {
    this.unlocked = true;
    if (this.disposed || !this.enabled) {
      return;
    }
    const context = this.ensureContext();
    if (context && context.state === "suspended") {
      try {
        void context.resume().catch(() => undefined);
      } catch {
        // Ignore resume failures; the next gesture can retry.
      }
    }
  };

  private ensureContext(): AudioContext | null {
    if (this.context) {
      return this.context;
    }
    const audioWindow = this.win as AudioWindow;
    const Ctor = audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
    if (typeof Ctor !== "function") {
      return null;
    }
    try {
      this.context = new Ctor();
    } catch {
      this.context = null;
    }
    return this.context;
  }

  private emit(context: AudioContext, spec: UiSoundSpec): void {
    try {
      const now = context.currentTime;
      const duration = spec.durationMs / 1000;
      const oscillator = context.createOscillator();
      const gain = context.createGain();

      oscillator.type = spec.type;
      oscillator.frequency.setValueAtTime(spec.startFrequency, now);
      if (spec.endFrequency !== spec.startFrequency) {
        oscillator.frequency.exponentialRampToValueAtTime(
          Math.max(1, spec.endFrequency),
          now + duration,
        );
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(
        spec.gain,
        now + Math.min(0.012, duration / 3),
      );
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(now);
      oscillator.stop(now + duration + 0.02);
      oscillator.onended = () => {
        try {
          oscillator.disconnect();
          gain.disconnect();
        } catch {
          // The nodes may already be collected; nothing to clean up.
        }
      };
    } catch {
      // Audio is decorative: a failure must never affect the UI.
    }
  }
}
