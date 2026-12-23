import { beforeEach, describe, expect, it } from "vitest";
import {
  ACTIVE_PROFILE_STORAGE_KEY,
  DEFAULT_PROFILE_ID,
  PROFILES_STORAGE_KEY,
  createProfile,
  deleteProfile,
  getActiveProfileId,
  loadProfiles,
  profileKey,
  profileVfsDbName,
  renameProfile,
  setActiveProfileId,
} from "../src/profiles/store";
import { createAppServices } from "../src/kernel/services";
import {
  SETTINGS_STORAGE_KEY,
  SETTINGS_STORAGE_KEY_V2,
  changeSettings,
  loadSettings,
} from "../src/settings/store";

describe("profiles", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("creates the default profile record as a migration and keeps legacy data", () => {
    localStorage.setItem(
      SETTINGS_STORAGE_KEY_V2,
      JSON.stringify({ theme: "classic" }),
    );

    const profiles = loadProfiles();
    expect(profiles).toHaveLength(1);
    expect(profiles[0]?.id).toBe(DEFAULT_PROFILE_ID);
    expect(localStorage.getItem(PROFILES_STORAGE_KEY)).not.toBeNull();
    expect(getActiveProfileId()).toBe(DEFAULT_PROFILE_ID);

    // Legacy settings still load (and are migrated to the v3 key) for the
    // default profile.
    expect(loadSettings().theme).toBe("classic");
    expect(localStorage.getItem(SETTINGS_STORAGE_KEY)).toContain("classic");
  });

  it("creates, renames and deletes non-default profiles", () => {
    const work = createProfile("Work");
    expect(work.id).toBe("p-work");
    expect(loadProfiles().map((profile) => profile.id)).toEqual([
      "default",
      "p-work",
    ]);

    expect(renameProfile(work.id, "Project")).toBe(true);
    expect(loadProfiles()[1]?.name).toBe("Project");
    expect(deleteProfile(DEFAULT_PROFILE_ID)).toBe(false);
    expect(deleteProfile(work.id)).toBe(true);
    expect(loadProfiles()).toHaveLength(1);
  });

  it("scopes keys and settings per active profile", () => {
    const work = createProfile("Work");
    expect(setActiveProfileId(work.id)).toBe(true);
    expect(getActiveProfileId()).toBe(work.id);
    expect(localStorage.getItem(ACTIVE_PROFILE_STORAGE_KEY)).toBe(work.id);
    expect(profileKey("deskweb.wm.layout")).toBe(
      "deskweb.profile.p-work.deskweb.wm.layout",
    );
    expect(profileVfsDbName()).toBe("deskweb-profile-p-work");

    // A new profile starts with defaults, not the default profile's settings.
    changeSettings({ theme: "classic", restoreSession: false });
    expect(loadSettings().theme).toBe("classic");
    expect(loadSettings().restoreSession).toBe(false);
    expect(
      localStorage.getItem("deskweb.profile.p-work.deskweb.settings.v3"),
    ).toContain("classic");

    expect(setActiveProfileId(DEFAULT_PROFILE_ID)).toBe(true);
    expect(loadSettings().theme).toBe("beige");
    expect(loadSettings().restoreSession).toBe(true);
  });

  it("scopes application storage to the active profile", () => {
    const defaultServices = createAppServices("demo", {
      storage: localStorage,
    });
    defaultServices.storage.set("value", "default");
    expect(localStorage.getItem("deskweb.app.demo.value")).toBe(
      JSON.stringify("default"),
    );

    const work = createProfile("Work");
    setActiveProfileId(work.id);
    const workServices = createAppServices("demo", { storage: localStorage });
    expect(workServices.storage.get("value", "missing")).toBe("missing");
    workServices.storage.set("value", "work");
    expect(
      localStorage.getItem("deskweb.profile.p-work.deskweb.app.demo.value"),
    ).toBe(JSON.stringify("work"));
  });

  it("removes scoped keys when a profile is deleted", () => {
    const work = createProfile("Work");
    setActiveProfileId(work.id);
    createAppServices("demo", { storage: localStorage }).storage.set(
      "value",
      1,
    );
    expect(deleteProfile(work.id)).toBe(true);
    expect(getActiveProfileId()).toBe(DEFAULT_PROFILE_ID);
    expect(
      localStorage.getItem("deskweb.profile.p-work.deskweb.app.demo.value"),
    ).toBeNull();
  });
});
