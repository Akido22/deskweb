import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createProfile, setActiveProfileId } from "../src/profiles/store";
import {
  DESKTOP_SHORTCUTS_STORAGE_KEY,
  loadDesktopShortcuts,
  normalizeDesktopShortcuts,
  saveDesktopShortcuts,
} from "../src/wm/shortcuts";

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

describe("desktop shortcuts persistence", () => {
  it("isolates shortcuts between profiles and survives a fresh read", () => {
    const saved = saveDesktopShortcuts([
      {
        id: "shortcut-1",
        kind: "app",
        target: "notepad",
        label: "Notes",
        column: 1,
        row: 0,
      },
    ]);
    expect(saved).toHaveLength(1);
    expect(loadDesktopShortcuts()).toEqual(saved);

    const work = createProfile("Work");
    expect(setActiveProfileId(work.id)).toBe(true);
    expect(loadDesktopShortcuts()).toEqual([]);
    saveDesktopShortcuts([
      {
        id: "shortcut-9",
        kind: "file",
        target: "C:\\WORK\\PLAN.TXT",
        label: "Plan",
        column: 2,
        row: 1,
      },
    ]);
    expect(loadDesktopShortcuts().map((entry) => entry.id)).toEqual([
      "shortcut-9",
    ]);

    expect(setActiveProfileId("default")).toBe(true);
    expect(loadDesktopShortcuts().map((entry) => entry.label)).toEqual([
      "Notes",
    ]);
    expect(
      localStorage.getItem(
        `deskweb.profile.${work.id}.${DESKTOP_SHORTCUTS_STORAGE_KEY}`,
      ),
    ).toContain("shortcut-9");
  });

  it("drops malformed records and normalises labels and grid coordinates", () => {
    const normalized = normalizeDesktopShortcuts({
      version: 1,
      shortcuts: [
        {
          id: "keep",
          kind: "app",
          target: " notepad ",
          label: "  My   Notes ",
          column: 2,
          row: 1,
        },
        { id: "keep", kind: "app", target: "calc", label: "Duplicate" },
        { id: "bad id", kind: "app", target: "calc" },
        { id: "bad-kind", kind: "folder", target: "calc" },
        { id: "empty", kind: "file", target: "   " },
        {
          id: "file",
          kind: "file",
          target: "C:\\DOCS\\README.TXT",
          label: "",
          column: -3,
          row: 1.5,
        },
        null,
        "oops",
      ],
    });
    expect(normalized).toEqual([
      {
        id: "keep",
        kind: "app",
        target: "notepad",
        label: "My Notes",
        column: 2,
        row: 1,
      },
      {
        id: "file",
        kind: "file",
        target: "C:\\DOCS\\README.TXT",
        label: "README.TXT",
        column: 0,
        row: 0,
      },
    ]);
    localStorage.setItem(DESKTOP_SHORTCUTS_STORAGE_KEY, "{not-json");
    expect(loadDesktopShortcuts()).toEqual([]);
  });
});
