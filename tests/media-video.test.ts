import { describe, expect, it } from "vitest";
import { DEFAULT_FILE_ASSOCIATIONS } from "../src/settings/store";
import {
  detectAudioKind,
  detectVideoKind,
  hasOggTheoraVideo,
  isOggContainer,
} from "../src/vfs/binary";

function writeAscii(bytes: Uint8Array, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    bytes[offset + index] = text.charCodeAt(index);
  }
}

function oggStream(codecPacket: string): Uint8Array {
  const bytes = new Uint8Array(64);
  writeAscii(bytes, 0, "OggS");
  writeAscii(bytes, 32, codecPacket);
  return bytes;
}

describe("video media detection", () => {
  it("recognizes MP4, WebM and Ogg video while keeping Ogg audio audio", () => {
    const mp4 = new Uint8Array(16);
    writeAscii(mp4, 4, "ftypisom");
    expect(detectVideoKind(mp4)).toBe("mp4");

    const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00]);
    expect(detectVideoKind(webm)).toBe("webm");

    const oggVideo = oggStream("theora");
    expect(isOggContainer(oggVideo)).toBe(true);
    expect(hasOggTheoraVideo(oggVideo)).toBe(true);
    expect(detectVideoKind(oggVideo)).toBe("ogv");

    const oggAudio = oggStream("vorbis");
    expect(isOggContainer(oggAudio)).toBe(true);
    expect(hasOggTheoraVideo(oggAudio)).toBe(false);
    expect(detectVideoKind(oggAudio)).toBeNull();
    expect(detectAudioKind(oggAudio)).toBe("ogg");

    expect(detectVideoKind(new Uint8Array([1, 2, 3, 4]))).toBeNull();

    expect(DEFAULT_FILE_ASSOCIATIONS).toMatchObject({
      ogg: "media",
      mp4: "media",
      webm: "media",
      ogv: "media",
    });
  });
});
