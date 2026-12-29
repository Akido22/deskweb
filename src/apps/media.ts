import type { AppDefinition } from "../kernel/apps";
import { t } from "../i18n";
import { formatVfsError } from "../shell/format";
import {
  detectAudioKind,
  detectImageKind,
  detectVideoKind,
  encodeDataUrl,
  hasOggTheoraVideo,
  isOggContainer,
  type AudioKind,
  type ImageKind,
  type VideoKind,
} from "../vfs/binary";

const IMAGE_PATTERN = /\.(png|jpe?g|webp|gif)$/i;
const AUDIO_PATTERN = /\.(mp3|wav|ogg)$/i;
const VIDEO_PATTERN = /\.(mp4|webm|ogg|ogv)$/i;
const OGV_PATTERN = /\.ogv$/i;
const IMAGE_MIME: Readonly<Record<ImageKind, string>> = {
  png: "image/png",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};
const AUDIO_MIME: Readonly<Record<AudioKind, string>> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
};
const VIDEO_MIME: Readonly<Record<VideoKind, string>> = {
  mp4: "video/mp4",
  webm: "video/webm",
  ogv: "video/ogg",
};
const ZOOM_STEP = 25;
const ZOOM_MIN = 25;
const ZOOM_MAX = 400;

type MediaMode = "image" | "audio" | "video" | null;

function filePathFromArgs(args: unknown): string | null {
  if (typeof args === "string") {
    return args;
  }
  if (Array.isArray(args)) {
    const first = (args as unknown[]).find(
      (value): value is string => typeof value === "string",
    );
    return first ?? null;
  }
  if (typeof args === "object" && args !== null) {
    const path = (args as { path?: unknown }).path;
    return typeof path === "string" ? path : null;
  }
  return null;
}

function baseName(filePath: string): string {
  const parts = filePath.split(/[\\/]/).filter((part) => part !== "");
  return parts[parts.length - 1] ?? filePath;
}

function directoryName(filePath: string): string {
  const index = Math.max(filePath.lastIndexOf("\\"), filePath.lastIndexOf("/"));
  return index > 0 ? filePath.slice(0, index) : "c:\\";
}

function isSupportedMedia(filePath: string): boolean {
  return (
    IMAGE_PATTERN.test(filePath) ||
    AUDIO_PATTERN.test(filePath) ||
    VIDEO_PATTERN.test(filePath)
  );
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

/** Media Viewer: images and audio from the binary VFS via Blob URLs. */
export const mediaApp: AppDefinition = {
  id: "media",
  get title() {
    return t("app.media.title");
  },
  icon: "🖼️",
  defaultSize: { w: 640, h: 480 },
  minSize: { w: 380, h: 280 },
  resizable: true,
  singleton: true,
  create(ctx) {
    const root = document.createElement("div");
    root.className = "app-root app-media";

    const toolbar = document.createElement("div");
    toolbar.className = "media-toolbar";

    const nameLabel = document.createElement("span");
    nameLabel.className = "media-name";
    nameLabel.textContent = t("media.ready");

    const prevButton = document.createElement("button");
    prevButton.type = "button";
    prevButton.className = "app-button media-prev";
    prevButton.textContent = "<";
    prevButton.setAttribute("aria-label", t("media.previous"));
    prevButton.title = t("media.previous");
    prevButton.disabled = true;

    const nextButton = document.createElement("button");
    nextButton.type = "button";
    nextButton.className = "app-button media-next";
    nextButton.textContent = ">";
    nextButton.setAttribute("aria-label", t("media.next"));
    nextButton.title = t("media.next");
    nextButton.disabled = true;

    const openButton = document.createElement("button");
    openButton.type = "button";
    openButton.className = "app-button media-open";
    openButton.textContent = t("media.open");

    toolbar.append(nameLabel, prevButton, nextButton, openButton);

    const controls = document.createElement("div");
    controls.className = "media-controls";

    const imageControls = document.createElement("div");
    imageControls.className = "media-image-controls";
    imageControls.hidden = true;
    imageControls.setAttribute("role", "group");
    imageControls.setAttribute("aria-label", t("media.imageControls"));

    const zoomOutButton = document.createElement("button");
    zoomOutButton.type = "button";
    zoomOutButton.className = "app-button media-zoom-out";
    zoomOutButton.textContent = "−";
    zoomOutButton.setAttribute("aria-label", t("media.zoomOut"));
    zoomOutButton.title = t("media.zoomOut");

    const zoomLevel = document.createElement("span");
    zoomLevel.className = "media-zoom-level";

    const zoomInButton = document.createElement("button");
    zoomInButton.type = "button";
    zoomInButton.className = "app-button media-zoom-in";
    zoomInButton.textContent = "+";
    zoomInButton.setAttribute("aria-label", t("media.zoomIn"));
    zoomInButton.title = t("media.zoomIn");

    const fitButton = document.createElement("button");
    fitButton.type = "button";
    fitButton.className = "app-button media-fit";
    fitButton.textContent = t("media.fit");
    fitButton.setAttribute("aria-pressed", "true");

    const rotateButton = document.createElement("button");
    rotateButton.type = "button";
    rotateButton.className = "app-button media-rotate";
    rotateButton.textContent = t("media.rotate");

    imageControls.append(
      zoomOutButton,
      zoomLevel,
      zoomInButton,
      fitButton,
      rotateButton,
    );

    const audioControls = document.createElement("div");
    audioControls.className = "media-audio-controls";
    audioControls.hidden = true;
    audioControls.setAttribute("role", "group");
    audioControls.setAttribute("aria-label", t("media.audioControls"));

    const playButton = document.createElement("button");
    playButton.type = "button";
    playButton.className = "app-button media-play";
    playButton.textContent = t("media.play");
    playButton.setAttribute("aria-pressed", "false");

    const seekInput = document.createElement("input");
    seekInput.type = "range";
    seekInput.className = "media-seek";
    seekInput.min = "0";
    seekInput.max = "0";
    seekInput.step = "0.01";
    seekInput.value = "0";
    seekInput.disabled = true;
    seekInput.setAttribute("aria-label", t("media.seek"));

    const timeLabel = document.createElement("span");
    timeLabel.className = "media-time";
    timeLabel.textContent = "0:00 / 0:00";

    const volumeLabel = document.createElement("span");
    volumeLabel.className = "media-label";
    volumeLabel.textContent = t("media.volume");

    const volumeInput = document.createElement("input");
    volumeInput.type = "range";
    volumeInput.className = "media-volume";
    volumeInput.min = "0";
    volumeInput.max = "1";
    volumeInput.step = "0.05";
    volumeInput.value = "0.8";
    volumeInput.setAttribute("aria-label", t("media.volumeAria"));

    audioControls.append(
      playButton,
      seekInput,
      timeLabel,
      volumeLabel,
      volumeInput,
    );

    controls.append(imageControls, audioControls);

    const stage = document.createElement("div");
    stage.className = "media-stage";

    const image = document.createElement("img");
    image.className = "media-image";
    image.alt = "";
    image.hidden = true;

    const audio = document.createElement("audio");
    audio.className = "media-audio";
    audio.preload = "metadata";
    audio.hidden = true;
    audio.setAttribute("aria-label", t("media.audioAria"));

    const video = document.createElement("video");
    video.className = "media-video";
    video.controls = true;
    video.preload = "metadata";
    video.playsInline = true;
    video.hidden = true;
    video.setAttribute("aria-label", t("media.videoAria"));

    const error = document.createElement("div");
    error.className = "media-error";
    error.setAttribute("role", "alert");
    error.hidden = true;

    stage.append(image, audio, video, error);

    const status = document.createElement("div");
    status.className = "media-status";
    status.textContent = t("media.ready");

    root.append(toolbar, controls, stage, status);

    let currentPath: string | null = null;
    let objectUrl: string | null = null;
    let mode: MediaMode = null;
    let siblings: string[] = [];
    let siblingIndex = -1;
    let navGeneration = 0;
    let zoom = 100;
    let fit = true;
    let rotation = 0;

    const setStatus = (text: string): void => {
      status.textContent = text;
    };

    const releaseObjectUrl = (): void => {
      if (
        objectUrl !== null &&
        typeof URL !== "undefined" &&
        typeof URL.revokeObjectURL === "function"
      ) {
        URL.revokeObjectURL(objectUrl);
      }
      objectUrl = null;
    };

    const stopAudio = (): void => {
      try {
        if (!audio.paused) {
          audio.pause();
        }
      } catch {
        // Media methods are optional in test environments.
      }
      audio.removeAttribute("src");
    };

    const stopVideo = (): void => {
      try {
        if (!video.paused) {
          video.pause();
        }
      } catch {
        // Media methods are optional in test environments.
      }
      video.removeAttribute("src");
    };

    const applyImageTransform = (): void => {
      image.style.transform = `rotate(${rotation}deg) scale(${
        fit ? 1 : zoom / 100
      })`;
      image.classList.toggle("media-image-fit", fit);
      zoomLevel.textContent = fit ? t("media.fitValue") : `${zoom}%`;
      fitButton.setAttribute("aria-pressed", fit ? "true" : "false");
    };

    const setMode = (next: MediaMode): void => {
      mode = next;
      imageControls.hidden = next !== "image";
      audioControls.hidden = next !== "audio";
      controls.hidden = next !== "image" && next !== "audio";
    };

    const showError = (key: string, params?: Record<string, string>): void => {
      stopVideo();
      setMode(null);
      image.hidden = true;
      audio.hidden = true;
      video.hidden = true;
      error.textContent = t(key, params);
      error.hidden = false;
    };

    const updateSiblingButtons = (): void => {
      const multiple = siblings.length > 1;
      prevButton.disabled = !multiple;
      nextButton.disabled = !multiple;
    };

    const refreshSiblings = async (
      filePath: string,
      generation: number,
    ): Promise<void> => {
      const listing = await ctx.vfs.ls(directoryName(filePath));
      if (generation !== navGeneration) {
        return;
      }
      if (!listing.ok) {
        siblings = [];
        siblingIndex = -1;
        updateSiblingButtons();
        return;
      }
      const separator = directoryName(filePath).endsWith("\\") ? "" : "\\";
      const folder = directoryName(filePath);
      siblings = listing.value
        .filter(
          (entry) => entry.type === "file" && isSupportedMedia(entry.name),
        )
        .map((entry) => `${folder}${separator}${entry.name}`)
        .sort((left, right) => left.localeCompare(right));
      const lower = filePath.toLowerCase();
      siblingIndex = siblings.findIndex(
        (entry) => entry.toLowerCase() === lower,
      );
      updateSiblingButtons();
    };

    const resetAudioUi = (): void => {
      playButton.textContent = t("media.play");
      playButton.setAttribute("aria-pressed", "false");
      seekInput.value = "0";
      seekInput.disabled = true;
      timeLabel.textContent = "0:00 / 0:00";
    };

    const openPath = async (rawPath?: string): Promise<void> => {
      if (typeof rawPath !== "string" && currentPath === null) {
        return;
      }
      const candidate = rawPath ?? currentPath ?? "";
      const displayName = baseName(candidate);
      const pathResult = ctx.vfs.normalize(candidate, "c:\\");
      if (!pathResult.ok) {
        showError("media.openFailed", { name: displayName });
        setStatus(formatVfsError(pathResult.error));
        return;
      }
      const filePath = pathResult.value;
      navGeneration += 1;
      const generation = navGeneration;

      if (!isSupportedMedia(filePath)) {
        stopAudio();
        stopVideo();
        releaseObjectUrl();
        currentPath = null;
        image.removeAttribute("src");
        image.hidden = true;
        audio.hidden = true;
        video.hidden = true;
        video.removeAttribute("src");
        siblings = [];
        siblingIndex = -1;
        updateSiblingButtons();
        showError("media.unsupported", { name: displayName });
        setStatus(error.textContent ?? "");
        return;
      }

      const blobResult = await ctx.vfs.readBlob(filePath);
      if (generation !== navGeneration) {
        return;
      }
      if (!blobResult.ok) {
        showError("media.openFailed", { name: displayName });
        setStatus(formatVfsError(blobResult.error));
        return;
      }
      const bytes = new Uint8Array(await blobResult.value.arrayBuffer());
      if (generation !== navGeneration) {
        return;
      }

      const imageKind = detectImageKind(bytes);
      const audioKind = detectAudioKind(bytes);
      const videoKind = detectVideoKind(bytes);
      const wantsImage = IMAGE_PATTERN.test(filePath);
      const wantsAudio = AUDIO_PATTERN.test(filePath);
      const wantsVideo = VIDEO_PATTERN.test(filePath);
      const resolvedImage = wantsImage ? imageKind : null;
      let resolvedAudio: AudioKind | null = wantsAudio ? audioKind : null;
      let resolvedVideo: VideoKind | null = wantsVideo ? videoKind : null;
      // A .ogv file with an Ogg container is tried in the video element even
      // when the codec is not Theora, so an unsupported codec yields a clear
      // video error instead of a misleading "wrong extension" message.
      if (
        wantsVideo &&
        resolvedVideo === null &&
        OGV_PATTERN.test(filePath) &&
        isOggContainer(bytes)
      ) {
        resolvedVideo = "ogv";
      }
      // Plain .ogg files stay audio unless they actually carry a Theora stream.
      if (
        resolvedVideo === "ogv" &&
        !OGV_PATTERN.test(filePath) &&
        !hasOggTheoraVideo(bytes)
      ) {
        resolvedVideo = null;
      }
      if (resolvedVideo !== null) {
        resolvedAudio = null;
      }
      if (
        resolvedImage === null &&
        resolvedAudio === null &&
        resolvedVideo === null
      ) {
        stopAudio();
        stopVideo();
        releaseObjectUrl();
        image.removeAttribute("src");
        image.hidden = true;
        audio.hidden = true;
        video.hidden = true;
        video.removeAttribute("src");
        currentPath = filePath;
        showError("media.invalid", { name: displayName });
        setStatus(error.textContent ?? "");
        void refreshSiblings(filePath, generation);
        return;
      }

      const mime =
        resolvedImage !== null
          ? IMAGE_MIME[resolvedImage]
          : resolvedAudio !== null
            ? AUDIO_MIME[resolvedAudio]
            : VIDEO_MIME[resolvedVideo as VideoKind];
      const payload = new Blob([bytes as unknown as BlobPart], {
        type: mime,
      });
      const canUseObjectUrl =
        typeof URL !== "undefined" && typeof URL.createObjectURL === "function";
      stopAudio();
      stopVideo();
      releaseObjectUrl();
      const source = canUseObjectUrl
        ? URL.createObjectURL(payload)
        : encodeDataUrl(bytes, mime);
      if (canUseObjectUrl) {
        objectUrl = source;
      }
      currentPath = filePath;
      nameLabel.textContent = displayName;
      error.hidden = true;
      error.textContent = "";

      if (resolvedImage !== null) {
        audio.hidden = true;
        video.hidden = true;
        video.removeAttribute("src");
        image.hidden = false;
        image.alt = displayName;
        zoom = 100;
        fit = true;
        rotation = 0;
        setMode("image");
        applyImageTransform();
        image.src = source;
        setStatus(t("media.opened", { name: displayName }));
      } else if (resolvedAudio !== null) {
        image.hidden = true;
        image.removeAttribute("src");
        video.hidden = true;
        video.removeAttribute("src");
        audio.hidden = false;
        setMode("audio");
        resetAudioUi();
        audio.volume = Number.parseFloat(volumeInput.value);
        audio.src = source;
        setStatus(t("media.opened", { name: displayName }));
      } else {
        image.hidden = true;
        image.removeAttribute("src");
        audio.hidden = true;
        video.hidden = false;
        setMode("video");
        video.src = source;
        setStatus(t("media.opened", { name: displayName }));
      }
      void refreshSiblings(filePath, generation);
    };

    const stepFile = (direction: 1 | -1): void => {
      if (siblings.length < 2 || siblingIndex < 0) {
        return;
      }
      const nextIndex =
        (siblingIndex + direction + siblings.length) % siblings.length;
      const target = siblings[nextIndex];
      if (target) {
        void openPath(target);
      }
    };

    zoomInButton.addEventListener("click", () => {
      if (mode !== "image") {
        return;
      }
      zoom = Math.min(ZOOM_MAX, (fit ? 100 : zoom) + ZOOM_STEP);
      fit = false;
      applyImageTransform();
      setStatus(t("media.zoomStatus", { percent: String(zoom) }));
    });
    zoomOutButton.addEventListener("click", () => {
      if (mode !== "image") {
        return;
      }
      zoom = Math.max(ZOOM_MIN, (fit ? 100 : zoom) - ZOOM_STEP);
      fit = false;
      applyImageTransform();
      setStatus(t("media.zoomStatus", { percent: String(zoom) }));
    });
    fitButton.addEventListener("click", () => {
      if (mode !== "image") {
        return;
      }
      fit = true;
      zoom = 100;
      applyImageTransform();
      setStatus(t("media.fitStatus"));
    });
    rotateButton.addEventListener("click", () => {
      if (mode !== "image") {
        return;
      }
      rotation = (rotation + 90) % 360;
      applyImageTransform();
      setStatus(t("media.rotateStatus", { degrees: String(rotation) }));
    });

    playButton.addEventListener("click", () => {
      if (mode !== "audio") {
        return;
      }
      if (audio.paused) {
        const result = audio.play();
        if (result && typeof result.catch === "function") {
          result.catch(() => {
            setStatus(t("media.playFailed"));
          });
        }
      } else {
        audio.pause();
      }
    });
    audio.addEventListener("play", () => {
      playButton.textContent = t("media.pause");
      playButton.setAttribute("aria-pressed", "true");
    });
    audio.addEventListener("pause", () => {
      playButton.textContent = t("media.play");
      playButton.setAttribute("aria-pressed", "false");
    });
    audio.addEventListener("ended", () => {
      playButton.textContent = t("media.play");
      playButton.setAttribute("aria-pressed", "false");
    });
    const updateTime = (): void => {
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      seekInput.max = String(duration);
      seekInput.value = String(Math.min(audio.currentTime, duration));
      timeLabel.textContent = `${formatTime(audio.currentTime)} / ${formatTime(duration)}`;
    };
    audio.addEventListener("loadedmetadata", () => {
      seekInput.disabled = !Number.isFinite(audio.duration);
      updateTime();
    });
    audio.addEventListener("timeupdate", updateTime);
    audio.addEventListener("error", () => {
      if (mode === "audio") {
        setStatus(t("media.playFailed"));
      }
    });
    seekInput.addEventListener("input", () => {
      const target = Number.parseFloat(seekInput.value);
      if (Number.isFinite(target)) {
        audio.currentTime = target;
      }
    });
    volumeInput.addEventListener("input", () => {
      audio.volume = Number.parseFloat(volumeInput.value);
    });
    image.addEventListener("error", () => {
      if (mode === "image") {
        showError("media.invalid", {
          name: currentPath ? baseName(currentPath) : "",
        });
        setStatus(error.textContent ?? "");
      }
    });
    video.addEventListener("error", () => {
      if (mode !== "video" || !video.getAttribute("src")) {
        return;
      }
      showError("media.videoError", {
        name: currentPath ? baseName(currentPath) : "",
      });
      setStatus(error.textContent ?? "");
    });

    prevButton.addEventListener("click", () => {
      stepFile(-1);
    });
    nextButton.addEventListener("click", () => {
      stepFile(1);
    });
    openButton.addEventListener("click", () => {
      void (async () => {
        const chosen = await ctx.dialogs.openFile({
          title: t("media.open"),
          startPath: currentPath ?? "c:\\",
          pathAria: t("media.openPathAria"),
          anchor: root,
          classPrefix: "media",
        });
        if (chosen !== null) {
          await openPath(chosen);
        }
      })();
    });

    return {
      root,
      dispose: () => {
        navGeneration += 1;
        stopAudio();
        stopVideo();
        releaseObjectUrl();
      },
      onLanguageChange: () => {
        prevButton.setAttribute("aria-label", t("media.previous"));
        prevButton.title = t("media.previous");
        nextButton.setAttribute("aria-label", t("media.next"));
        nextButton.title = t("media.next");
        openButton.textContent = t("media.open");
        imageControls.setAttribute("aria-label", t("media.imageControls"));
        audioControls.setAttribute("aria-label", t("media.audioControls"));
        zoomOutButton.setAttribute("aria-label", t("media.zoomOut"));
        zoomOutButton.title = t("media.zoomOut");
        zoomInButton.setAttribute("aria-label", t("media.zoomIn"));
        zoomInButton.title = t("media.zoomIn");
        fitButton.textContent = t("media.fit");
        rotateButton.textContent = t("media.rotate");
        volumeLabel.textContent = t("media.volume");
        seekInput.setAttribute("aria-label", t("media.seek"));
        volumeInput.setAttribute("aria-label", t("media.volumeAria"));
        audio.setAttribute("aria-label", t("media.audioAria"));
        video.setAttribute("aria-label", t("media.videoAria"));
        if (mode === "image") {
          applyImageTransform();
        }
        if (mode === "audio") {
          playButton.textContent = audio.paused
            ? t("media.play")
            : t("media.pause");
        }
        if (mode === null && currentPath === null) {
          nameLabel.textContent = t("media.ready");
          status.textContent = t("media.ready");
        }
      },
      onArgs: (args) => {
        const path = filePathFromArgs(args);
        if (path) {
          void openPath(path);
        }
      },
    };
  },
};
