import type { AppContext, AppDefinition, AppInstance } from "../kernel/apps";
import { t } from "../i18n";
import {
  ACCENT_PRESETS,
  THEMES,
  THEME_ORDER,
  WALLPAPER_PRESETS,
  isThemeName,
  type ColorPreset,
  type DeskwebSettings,
  type Language,
  type StartMode,
  type ThemeName,
} from "../settings/store";
import { resetVfsToFactorySeed } from "../settings/resets";
import {
  BACKUP_FILENAME,
  downloadVfsBackup,
  readBackupFile,
  restoreVfsFromBackup,
} from "../settings/backup";
import { SHORTCUTS } from "../settings/shortcuts";
import { formatSettingsDateTime } from "../settings/time";
import { installPrompt, type InstallSnapshot } from "../pwa/install";
import { APP_OPEN_EVENT, kernelBus } from "../kernel/bus";
import {
  getActiveDappRuntime,
  getDappRuntimeState,
  parseDappPackage,
  subscribeDappRuntime,
  type DappPackage,
  type DappPermission,
  type DappRuntime,
  type InstalledDapp,
} from "../dapps";
import {
  DEFAULT_PROFILE_ID,
  PROFILE_SWITCH_EVENT,
  createProfile,
  deleteProfile,
  getActiveProfileId,
  loadProfiles,
  renameProfile,
} from "../profiles/store";
import { DESKTOPS_CHANGED_EVENT, type DesktopRecord } from "../wm/desktops";

function themeLabel(theme: ThemeName): string {
  return t(`settings.theme.${theme}`);
}

function wallpaperLabel(preset: ColorPreset): string {
  switch (preset.color) {
    case "auto":
      return t("settings.wallpaper.theme");
    case "#c3b091":
      return t("settings.wallpaper.beige");
    case "#808080":
      return t("settings.wallpaper.gray");
    case "#008080":
      return t("settings.wallpaper.teal");
    case "#000080":
      return t("settings.wallpaper.navy");
    case "#000000":
      return t("settings.wallpaper.black");
    default:
      return preset.label;
  }
}

function accentLabel(preset: ColorPreset): string {
  switch (preset.color) {
    case "#000080":
      return t("settings.accent.blue");
    case "#008080":
      return t("settings.accent.teal");
    case "#008000":
      return t("settings.accent.green");
    case "#ff0000":
      return t("settings.accent.red");
    case "#800080":
      return t("settings.accent.magenta");
    default:
      return preset.label;
  }
}

function dappPermissionLabel(permission: DappPermission): string {
  return t(`settings.dapps.permission.${permission}`);
}

function dappErrorText(error: unknown): string {
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : "";
  if (code === "already-installed") {
    return t("settings.dapps.error.alreadyInstalled");
  }
  if (code === "not-newer") {
    return t("settings.dapps.error.notNewer");
  }
  if (
    code === "invalid-package" ||
    (error instanceof Error && error.name === "DappPackageError")
  ) {
    return t("settings.dapps.error.invalidPackage");
  }
  if (code === "storage-failed" || code === "storage-unavailable") {
    return t("settings.dapps.error.storage");
  }
  return t("settings.dapps.error.generic");
}

/** Build one full Settings control panel for the current language. */
function createSettingsView(ctx: AppContext): AppInstance {
  const doc = document;
  const root = doc.createElement("div");
  root.className = "app-root app-settings";

  const make = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
  ): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    if (className !== undefined) {
      node.className = className;
    }
    return node;
  };

  let settings: DeskwebSettings = ctx.settings.get();

  // --- header -----------------------------------------------------------
  const header = make("div", "settings-header");
  const title = make("h1", "settings-title");
  title.textContent = t("settings.title");
  const subtitle = make("p", "settings-subtitle");
  subtitle.textContent = t("settings.subtitle");
  header.append(title, subtitle);

  const sectionsEl = make("div", "settings-sections");
  const statusEl = make("div", "settings-status");
  statusEl.setAttribute("role", "status");
  statusEl.setAttribute("aria-live", "polite");
  statusEl.textContent = t("common.ready");

  const setStatus = (message: string): void => {
    statusEl.textContent = message;
  };

  const createSection = (
    id: string,
    headingText: string,
  ): { section: HTMLElement; body: HTMLDivElement } => {
    const section = make("section", "settings-section");
    section.dataset["settingsSection"] = id;
    const heading = make("h2", "settings-heading");
    heading.textContent = headingText;
    const body = make("div", "settings-section-body");
    section.append(heading, body);
    sectionsEl.append(section);
    return { section, body };
  };

  const createRow = (
    labelText: string,
    control: HTMLElement,
    className = "",
  ): HTMLDivElement => {
    const row = make("div", `settings-row${className ? ` ${className}` : ""}`);
    const label = make("span", "settings-label");
    label.textContent = labelText;
    row.append(label, control);
    return row;
  };

  const createHelp = (text: string): HTMLParagraphElement => {
    const help = make("p", "settings-help");
    help.textContent = text;
    return help;
  };

  const createButton = (className: string, text: string): HTMLButtonElement => {
    const button = make("button", className);
    button.type = "button";
    button.textContent = text;
    return button;
  };

  let refreshed = (): void => undefined;
  const applyChange = (
    patch: Partial<DeskwebSettings>,
    message: string,
  ): void => {
    settings = ctx.settings.update(patch);
    setStatus(message);
    refreshed();
  };

  // --- Appearance -------------------------------------------------------
  const { body: appearance } = createSection(
    "appearance",
    t("settings.section.appearance"),
  );

  const themeSelect = make("select", "settings-select settings-theme-select");
  themeSelect.setAttribute("aria-label", t("settings.theme"));
  for (const themeId of THEME_ORDER) {
    const option = doc.createElement("option");
    option.value = themeId;
    option.textContent = themeLabel(themeId);
    themeSelect.append(option);
  }
  themeSelect.value = settings.theme;
  themeSelect.addEventListener("change", () => {
    const theme: ThemeName = isThemeName(themeSelect.value)
      ? themeSelect.value
      : settings.theme;
    applyChange(
      { theme },
      t("settings.status.theme", { theme: themeLabel(theme) }),
    );
  });
  appearance.append(createRow(t("settings.theme"), themeSelect));

  interface SwatchButton {
    button: HTMLButtonElement;
    preset: ColorPreset;
    chip: HTMLSpanElement;
  }

  const createSwatch = (
    className: string,
    dataKey: "wallpaper" | "accent",
    preset: ColorPreset,
    chipColor: string,
    onClick: () => void,
  ): SwatchButton => {
    const button = make("button", `settings-swatch ${className}`);
    button.type = "button";
    button.dataset[dataKey] = preset.color;
    const labelText =
      dataKey === "wallpaper" ? wallpaperLabel(preset) : accentLabel(preset);
    button.title = labelText;
    button.setAttribute("aria-label", labelText);
    const chip = make("span", "settings-swatch-chip");
    chip.style.backgroundColor = chipColor;
    const label = make("span", "settings-swatch-label");
    label.textContent = labelText;
    button.append(chip, label);
    button.addEventListener("click", onClick);
    return { button, preset, chip };
  };

  const wallpaperButtons: SwatchButton[] = [];
  const wallpaperControls = make("div", "settings-swatches");
  for (const preset of WALLPAPER_PRESETS) {
    const swatch = createSwatch(
      "settings-wallpaper",
      "wallpaper",
      preset,
      preset.color === "auto" ? THEMES[settings.theme].desktop : preset.color,
      () => {
        applyChange(
          { wallpaper: preset.color },
          t("settings.status.wallpaper", {
            label: wallpaperLabel(preset),
          }),
        );
      },
    );
    wallpaperButtons.push(swatch);
    wallpaperControls.append(swatch.button);
  }
  const wallpaperCustom = make(
    "input",
    "settings-color settings-wallpaper-custom",
  );
  wallpaperCustom.type = "color";
  wallpaperCustom.setAttribute(
    "aria-label",
    t("settings.customWallpaper.aria"),
  );
  wallpaperCustom.value =
    settings.wallpaper === "auto"
      ? THEMES[settings.theme].desktop
      : settings.wallpaper;
  wallpaperCustom.addEventListener("input", () => {
    applyChange(
      { wallpaper: wallpaperCustom.value },
      t("settings.status.wallpaperSaved"),
    );
  });
  const customWallpaperLabel = make("label", "settings-inline-label");
  customWallpaperLabel.append(t("settings.custom"), wallpaperCustom);
  wallpaperControls.append(customWallpaperLabel);
  appearance.append(createRow(t("settings.wallpaper"), wallpaperControls));

  const accentButtons: SwatchButton[] = [];
  const accentControls = make("div", "settings-swatches");
  for (const preset of ACCENT_PRESETS) {
    const swatch = createSwatch(
      "settings-accent",
      "accent",
      preset,
      preset.color,
      () => {
        applyChange(
          { accent: preset.color },
          t("settings.status.accent", { label: accentLabel(preset) }),
        );
      },
    );
    accentButtons.push(swatch);
    accentControls.append(swatch.button);
  }
  const accentCustom = make("input", "settings-color settings-accent-custom");
  accentCustom.type = "color";
  accentCustom.setAttribute("aria-label", t("settings.customAccent.aria"));
  accentCustom.value = settings.accent;
  accentCustom.addEventListener("input", () => {
    applyChange(
      { accent: accentCustom.value },
      t("settings.status.accentSaved"),
    );
  });
  const customAccentLabel = make("label", "settings-inline-label");
  customAccentLabel.append(t("settings.custom"), accentCustom);
  accentControls.append(customAccentLabel);
  appearance.append(createRow(t("settings.accentColor"), accentControls));
  appearance.append(createHelp(t("settings.accentHelp")));

  const compactTaskbarToggle = make(
    "input",
    "settings-compact-taskbar-toggle",
  ) as HTMLInputElement;
  compactTaskbarToggle.type = "checkbox";
  compactTaskbarToggle.checked = settings.compactTaskbar;
  compactTaskbarToggle.addEventListener("change", () => {
    applyChange(
      { compactTaskbar: compactTaskbarToggle.checked },
      compactTaskbarToggle.checked
        ? t("settings.status.compactTaskbarOn")
        : t("settings.status.compactTaskbarOff"),
    );
  });
  const compactTaskbarLabel = make("label", "settings-check-label");
  compactTaskbarLabel.append(
    compactTaskbarToggle,
    t("settings.compactTaskbar"),
  );
  appearance.append(
    compactTaskbarLabel,
    createHelp(t("settings.compactTaskbar.help")),
  );

  // --- Windows 3.11 -----------------------------------------------------
  const { body: win311 } = createSection(
    "win311",
    t("settings.section.win311"),
  );

  const programManagerToggle = make(
    "input",
    "settings-program-manager-toggle",
  ) as HTMLInputElement;
  programManagerToggle.type = "checkbox";
  programManagerToggle.checked = settings.programManager;
  programManagerToggle.addEventListener("change", () => {
    applyChange(
      { programManager: programManagerToggle.checked },
      programManagerToggle.checked
        ? t("settings.status.programManagerOn")
        : t("settings.status.programManagerOff"),
    );
  });
  const programManagerLabel = make("label", "settings-check-label");
  programManagerLabel.append(
    programManagerToggle,
    t("settings.programManager"),
  );
  win311.append(
    programManagerLabel,
    createHelp(t("settings.programManager.help")),
  );

  // --- System -----------------------------------------------------------
  const { body: system } = createSection(
    "system",
    t("settings.section.system"),
  );

  const startModeRadios: HTMLInputElement[] = [];
  const startModeGroup = make("div", "settings-radio-group");
  startModeGroup.setAttribute("role", "radiogroup");
  startModeGroup.setAttribute("aria-label", t("settings.startMode.aria"));
  const startModes: Array<{ value: StartMode; label: string }> = [
    { value: "dos", label: t("settings.startMode.dos") },
    { value: "gui", label: t("settings.startMode.gui") },
  ];
  for (const mode of startModes) {
    const label = make("label", "settings-radio-label");
    const input = make("input", "settings-start-mode");
    input.type = "radio";
    input.name = "settings-start-mode";
    input.value = mode.value;
    input.checked = settings.startMode === mode.value;
    input.addEventListener("change", () => {
      if (input.checked) {
        applyChange(
          { startMode: mode.value },
          t("settings.status.startMode", { mode: mode.label }),
        );
      }
    });
    startModeRadios.push(input);
    label.append(input, mode.label);
    startModeGroup.append(label);
  }
  system.append(createRow(t("settings.startMode"), startModeGroup));

  const clockDisplay = make("div", "settings-clock");
  clockDisplay.setAttribute("aria-label", t("settings.currentDateTime.aria"));
  system.append(createRow(t("settings.currentDateTime"), clockDisplay));

  const clockToggle = make(
    "input",
    "settings-clock-toggle",
  ) as HTMLInputElement;
  clockToggle.type = "checkbox";
  clockToggle.checked = settings.clock24;
  clockToggle.addEventListener("change", () => {
    applyChange(
      { clock24: clockToggle.checked },
      clockToggle.checked
        ? t("settings.status.clock24")
        : t("settings.status.clock12"),
    );
  });
  const clockLabel = make("label", "settings-check-label");
  clockLabel.append(clockToggle, t("settings.clock24"));
  system.append(clockLabel);

  const sessionToggle = make(
    "input",
    "settings-session-toggle",
  ) as HTMLInputElement;
  sessionToggle.type = "checkbox";
  sessionToggle.checked = settings.restoreSession;
  sessionToggle.addEventListener("change", () => {
    applyChange(
      { restoreSession: sessionToggle.checked },
      sessionToggle.checked
        ? t("settings.status.restoreSessionOn")
        : t("settings.status.restoreSessionOff"),
    );
  });
  const sessionLabel = make("label", "settings-check-label");
  sessionLabel.append(sessionToggle, t("settings.restoreSession"));
  system.append(sessionLabel, createHelp(t("settings.restoreSession.help")));

  const soundsToggle = make(
    "input",
    "settings-sounds-toggle",
  ) as HTMLInputElement;
  soundsToggle.type = "checkbox";
  soundsToggle.checked = settings.sounds;
  soundsToggle.addEventListener("change", () => {
    applyChange(
      { sounds: soundsToggle.checked },
      soundsToggle.checked
        ? t("settings.status.soundsOn")
        : t("settings.status.soundsOff"),
    );
  });
  const soundsLabel = make("label", "settings-check-label");
  soundsLabel.append(soundsToggle, t("settings.sounds"));
  system.append(soundsLabel, createHelp(t("settings.sounds.help")));

  const reducedMotionToggle = make(
    "input",
    "settings-reduced-motion-toggle",
  ) as HTMLInputElement;
  reducedMotionToggle.type = "checkbox";
  reducedMotionToggle.checked = settings.reducedMotion;
  reducedMotionToggle.addEventListener("change", () => {
    applyChange(
      { reducedMotion: reducedMotionToggle.checked },
      reducedMotionToggle.checked
        ? t("settings.status.reducedMotionOn")
        : t("settings.status.reducedMotionOff"),
    );
  });
  const reducedMotionLabel = make("label", "settings-check-label");
  reducedMotionLabel.append(reducedMotionToggle, t("settings.reducedMotion"));
  system.append(
    reducedMotionLabel,
    createHelp(t("settings.reducedMotion.help")),
  );

  const networkToggle = make(
    "input",
    "settings-network-toggle",
  ) as HTMLInputElement;
  networkToggle.type = "checkbox";
  networkToggle.checked = settings.allowTerminalNetwork;
  networkToggle.addEventListener("change", () => {
    applyChange(
      { allowTerminalNetwork: networkToggle.checked },
      networkToggle.checked
        ? t("settings.status.networkOn")
        : t("settings.status.networkOff"),
    );
  });
  const networkLabel = make("label", "settings-check-label");
  networkLabel.append(networkToggle, t("settings.allowTerminalNetwork"));
  system.append(
    networkLabel,
    createHelp(t("settings.allowTerminalNetwork.help")),
  );

  // Installability is captured by the PWA controller in main.ts. Settings
  // only reflects the current state and offers the browser prompt.
  const installControl = make("div", "settings-install");
  const installButton = createButton(
    "app-button settings-install-button",
    t("settings.install"),
  );
  const installStatus = make("p", "settings-help settings-install-status");
  installStatus.setAttribute("role", "status");
  installStatus.setAttribute("aria-live", "polite");
  installControl.append(installButton, installStatus);
  system.append(createRow(t("settings.installApp"), installControl));

  const renderInstall = (snapshot: InstallSnapshot): void => {
    if (snapshot.availability === "installable") {
      installButton.disabled = false;
      installButton.textContent = t("settings.install");
      installStatus.textContent = t("settings.installHelp");
    } else if (snapshot.availability === "installed") {
      installButton.disabled = true;
      installButton.textContent = t("settings.installed");
      installStatus.textContent = t("settings.installHelpInstalled");
    } else {
      installButton.disabled = true;
      installButton.textContent = t("settings.install");
      installStatus.textContent = t("settings.installHelpUnavailable");
    }
  };
  const unsubscribeInstall = installPrompt.subscribe(renderInstall);
  installButton.addEventListener("click", () => {
    installButton.disabled = true;
    const pending = installPrompt.promptInstall();
    setStatus(t("settings.installRequested"));
    void pending.then((outcome) => {
      renderInstall(installPrompt.snapshot());
      if (outcome === "accepted") {
        setStatus(t("settings.installAccepted"));
        installStatus.textContent = t("settings.installAccepted");
      } else if (outcome === "dismissed") {
        setStatus(t("settings.installDismissed"));
        installStatus.textContent = t("settings.installDismissedNext");
      } else {
        setStatus(t("settings.installUnavailable"));
      }
    });
  });

  const languageSelect = make(
    "select",
    "settings-select settings-language-select",
  );
  languageSelect.setAttribute("aria-label", t("settings.language.aria"));
  for (const option of [
    { value: "en" as Language, label: t("language.en") },
    { value: "ru" as Language, label: t("language.ru") },
  ]) {
    const optionEl = doc.createElement("option");
    optionEl.value = option.value;
    optionEl.textContent = option.label;
    languageSelect.append(optionEl);
  }
  languageSelect.value = settings.language;
  languageSelect.addEventListener("change", () => {
    const language: Language = languageSelect.value === "ru" ? "ru" : "en";
    settings = ctx.settings.update({ language });
    setStatus(
      t("settings.language.status", {
        language: language === "ru" ? t("language.ru") : t("language.en"),
      }),
    );
    refreshed();
  });
  system.append(
    createRow(t("settings.language"), languageSelect),
    createHelp(t("settings.language.help")),
  );
  system.append(createHelp(t("settings.systemHelp")));

  // --- Profiles ----------------------------------------------------------
  const { body: profilesBody } = createSection(
    "profiles",
    t("settings.section.profiles"),
  );
  const profileSelect = make(
    "select",
    "settings-select settings-profile-select",
  ) as HTMLSelectElement;
  profileSelect.setAttribute("aria-label", t("settings.profile.current"));
  const profileActions = make("div", "settings-profile-actions");
  profileActions.append(profileSelect);
  const profileCreateRow = make("div", "settings-profile-create");
  const profileCreateInput = make(
    "input",
    "settings-profile-name",
  ) as HTMLInputElement;
  profileCreateInput.type = "text";
  profileCreateInput.placeholder = t("settings.profile.namePlaceholder");
  profileCreateInput.setAttribute(
    "aria-label",
    t("settings.profile.namePlaceholder"),
  );
  const profileCreateButton = createButton(
    "app-button settings-profile-create-button",
    t("settings.profile.create"),
  );
  profileCreateRow.append(profileCreateInput, profileCreateButton);
  const profileRenameRow = make("div", "settings-profile-rename");
  const profileRenameInput = make(
    "input",
    "settings-profile-rename-input",
  ) as HTMLInputElement;
  profileRenameInput.type = "text";
  profileRenameInput.setAttribute(
    "aria-label",
    t("settings.profile.renameAria"),
  );
  const profileRenameButton = createButton(
    "app-button settings-profile-rename-button",
    t("settings.profile.rename"),
  );
  const profileDeleteButton = createButton(
    "app-button settings-profile-delete",
    t("settings.profile.delete"),
  );
  profileRenameRow.append(
    profileRenameInput,
    profileRenameButton,
    profileDeleteButton,
  );

  const renderProfiles = (): void => {
    const profiles = loadProfiles();
    const activeId = getActiveProfileId();
    profileSelect.replaceChildren();
    for (const profile of profiles) {
      const option = doc.createElement("option");
      option.value = profile.id;
      option.textContent = profile.name;
      profileSelect.append(option);
    }
    profileSelect.value = activeId;
    const active = profiles.find((profile) => profile.id === activeId);
    profileRenameInput.value = active?.name ?? "";
    profileDeleteButton.disabled = activeId === DEFAULT_PROFILE_ID;
  };
  profileSelect.addEventListener("change", () => {
    const id = profileSelect.value;
    setStatus(t("settings.profile.switching"));
    doc.defaultView?.dispatchEvent(
      new CustomEvent(PROFILE_SWITCH_EVENT, { detail: { id } }),
    );
  });
  profileCreateButton.addEventListener("click", () => {
    const profile = createProfile(profileCreateInput.value);
    profileCreateInput.value = "";
    renderProfiles();
    setStatus(t("settings.profile.created", { name: profile.name }));
  });
  profileRenameButton.addEventListener("click", () => {
    const id = getActiveProfileId();
    if (!renameProfile(id, profileRenameInput.value)) {
      setStatus(t("settings.profile.renameFailed"));
      return;
    }
    renderProfiles();
    setStatus(t("settings.profile.renamed"));
  });
  profileDeleteButton.addEventListener("click", () => {
    const id = getActiveProfileId();
    if (id === DEFAULT_PROFILE_ID) {
      return;
    }
    void ctx.dialogs
      .confirm({
        title: t("settings.profile.delete"),
        message: t("settings.profile.deleteConfirm"),
        okLabel: t("settings.profile.delete"),
      })
      .then((confirmed) => {
        if (!confirmed) {
          return;
        }
        deleteProfile(id);
        renderProfiles();
        setStatus(t("settings.profile.deleted"));
      });
  });
  renderProfiles();
  profilesBody.append(
    createRow(t("settings.profile.current"), profileActions),
    createRow(t("settings.profile.create"), profileCreateRow),
    createRow(t("settings.profile.rename"), profileRenameRow),
    createHelp(t("settings.profile.help")),
  );

  // --- Desktops ----------------------------------------------------------
  const { section: desktopsSection, body: desktopsBody } = createSection(
    "desktops",
    t("settings.section.desktops"),
  );
  const desktopList = make("div", "settings-desktop-list");
  const desktopCreateRow = make("div", "settings-desktop-create");
  const desktopNameInput = make(
    "input",
    "settings-desktop-name",
  ) as HTMLInputElement;
  desktopNameInput.type = "text";
  desktopNameInput.placeholder = t("settings.desktop.namePlaceholder");
  desktopNameInput.setAttribute(
    "aria-label",
    t("settings.desktop.namePlaceholder"),
  );
  const desktopCreateButton = createButton(
    "app-button settings-desktop-create-button",
    t("settings.desktop.createButton"),
  );
  desktopCreateRow.append(desktopNameInput, desktopCreateButton);

  const renderDesktops = (): void => {
    const system = ctx.system;
    if (!system?.listDesktops) {
      desktopsSection.hidden = true;
      return;
    }
    const desktops: DesktopRecord[] = system.listDesktops();
    const activeId = system.getActiveDesktopId?.();
    const globalWallpaper =
      settings.wallpaper === "auto"
        ? THEMES[settings.theme].desktop
        : settings.wallpaper;
    desktopList.replaceChildren();
    for (const desktop of desktops) {
      const row = make("div", "settings-desktop-row");
      row.dataset["desktopId"] = desktop.id;
      const name = make("span", "settings-desktop-row-name");
      name.textContent = desktop.name;
      row.append(name);
      if (desktop.id === activeId) {
        const badge = make("span", "settings-desktop-active");
        badge.textContent = t("settings.desktop.active");
        row.append(badge);
      } else {
        const switchButton = createButton(
          "app-button settings-desktop-switch",
          t("settings.desktop.switch"),
        );
        switchButton.addEventListener("click", () => {
          const switched = system.switchDesktop?.(desktop.id);
          if (switched) {
            setStatus(t("settings.desktop.switched", { name: desktop.name }));
          }
          renderDesktops();
        });
        row.append(switchButton);
      }
      const renameButton = createButton(
        "app-button settings-desktop-rename",
        t("settings.desktop.rename"),
      );
      renameButton.addEventListener("click", () => {
        void ctx.dialogs
          .prompt({
            title: t("settings.desktop.rename"),
            message: t("settings.desktop.renamePrompt", {
              name: desktop.name,
            }),
            defaultValue: desktop.name,
            okLabel: t("settings.desktop.rename"),
          })
          .then((value) => {
            if (value === null) {
              return;
            }
            if (!system.renameDesktop?.(desktop.id, value)) {
              setStatus(t("settings.desktop.renameFailed"));
              return;
            }
            setStatus(t("settings.desktop.renamed", { name: value }));
            renderDesktops();
          });
      });
      const deleteButton = createButton(
        "app-button settings-desktop-delete",
        t("settings.desktop.delete"),
      );
      deleteButton.disabled = desktops.length <= 1;
      deleteButton.addEventListener("click", () => {
        void ctx.dialogs
          .confirm({
            title: t("settings.desktop.delete"),
            message: t("settings.desktop.deleteConfirm", {
              name: desktop.name,
            }),
            okLabel: t("settings.desktop.delete"),
          })
          .then((confirmed) => {
            if (!confirmed) {
              return;
            }
            if (system.deleteDesktop?.(desktop.id)) {
              setStatus(t("settings.desktop.deleted", { name: desktop.name }));
            }
            renderDesktops();
          });
      });
      const wallpaperControl = make(
        "div",
        "settings-desktop-wallpaper-control",
      );
      const wallpaperLabel = make("label", "settings-desktop-wallpaper-label");
      wallpaperLabel.append(t("settings.desktop.wallpaper"), " ");
      const wallpaperInput = make(
        "input",
        "settings-color settings-desktop-wallpaper",
      ) as HTMLInputElement;
      wallpaperInput.type = "color";
      wallpaperInput.value = desktop.wallpaper ?? globalWallpaper;
      wallpaperInput.setAttribute(
        "aria-label",
        t("settings.desktop.wallpaperAria", { name: desktop.name }),
      );
      wallpaperInput.addEventListener("change", () => {
        if (system.setDesktopWallpaper?.(desktop.id, wallpaperInput.value)) {
          setStatus(t("settings.desktop.wallpaperSet", { name: desktop.name }));
        } else {
          setStatus(t("settings.desktop.wallpaperFailed"));
          wallpaperInput.value = desktop.wallpaper ?? globalWallpaper;
        }
      });
      wallpaperLabel.append(wallpaperInput);
      const resetWallpaperButton = createButton(
        "app-button settings-desktop-wallpaper-reset",
        t("settings.desktop.wallpaperReset"),
      );
      resetWallpaperButton.disabled = desktop.wallpaper === undefined;
      resetWallpaperButton.addEventListener("click", () => {
        if (system.setDesktopWallpaper?.(desktop.id, null)) {
          setStatus(
            t("settings.desktop.wallpaperResetDone", { name: desktop.name }),
          );
        } else {
          setStatus(t("settings.desktop.wallpaperFailed"));
        }
      });
      wallpaperControl.append(wallpaperLabel, resetWallpaperButton);
      row.append(wallpaperControl, renameButton, deleteButton);
      desktopList.append(row);
    }
  };
  desktopCreateButton.addEventListener("click", () => {
    const desktop = ctx.system?.createDesktop?.(desktopNameInput.value);
    desktopNameInput.value = "";
    if (!desktop) {
      setStatus(t("settings.desktop.createFailed"));
    } else {
      setStatus(t("settings.desktop.created", { name: desktop.name }));
    }
    renderDesktops();
  });
  const unsubscribeDesktops = ctx.bus.on(DESKTOPS_CHANGED_EVENT, () => {
    renderDesktops();
  });
  renderDesktops();
  desktopsBody.append(
    desktopList,
    createRow(t("settings.desktop.create"), desktopCreateRow),
    createHelp(t("settings.desktop.help")),
  );

  // --- Applications (.dapp) ---------------------------------------------
  const { body: dappsBody } = createSection(
    "dapps",
    t("settings.section.dapps"),
  );
  dappsBody.append(createHelp(t("settings.dapps.help")));

  const fileLabel = make("label", "settings-dapps-label");
  fileLabel.htmlFor = "settings-dapps-file-input";
  fileLabel.textContent = t("settings.dapps.installFile");
  const fileInput = make("input", "settings-dapps-file");
  fileInput.id = "settings-dapps-file-input";
  fileInput.type = "file";
  fileInput.accept = ".dapp,application/json,application/zip";
  fileInput.hidden = true;
  fileInput.setAttribute("aria-label", t("settings.dapps.fileAria"));
  const fileButton = createButton(
    "app-button settings-dapps-file-button",
    t("settings.dapps.chooseFile"),
  );
  fileButton.addEventListener("click", () => {
    fileInput.click();
  });
  const fileRow = make("div", "settings-dapps-install-row");
  fileRow.append(fileInput, fileButton);

  const urlLabel = make("label", "settings-dapps-label");
  urlLabel.htmlFor = "settings-dapps-url-input";
  urlLabel.textContent = t("settings.dapps.installUrl");
  const urlInput = make("input", "settings-dapps-url");
  urlInput.id = "settings-dapps-url-input";
  urlInput.type = "url";
  urlInput.placeholder = t("settings.dapps.urlPlaceholder");
  urlInput.setAttribute("aria-label", t("settings.dapps.urlAria"));
  const urlButton = createButton(
    "app-button settings-dapps-url-button",
    t("settings.dapps.installUrlButton"),
  );
  const urlRow = make("div", "settings-dapps-install-row");
  urlRow.append(urlInput, urlButton);

  const listTitle = make("h3", "settings-dapps-list-title");
  listTitle.textContent = t("settings.dapps.installed");
  const dappsList = make("ul", "settings-dapps-list");
  dappsList.setAttribute("aria-label", t("settings.dapps.installed"));
  dappsBody.append(fileLabel, fileRow, urlLabel, urlRow, listTitle, dappsList);

  const installParsedDapp = async (pkg: DappPackage): Promise<void> => {
    const runtime = getActiveDappRuntime();
    if (!runtime) {
      setStatus(t("settings.dapps.unavailable"));
      return;
    }
    const title = pkg.manifest.title ?? pkg.manifest.id;
    const version = pkg.manifest.version;
    try {
      if (runtime.registry.get(pkg.manifest.id)) {
        await runtime.registry.update(pkg);
        setStatus(t("settings.dapps.status.updated", { title, version }));
      } else {
        await runtime.registry.install(pkg);
        setStatus(t("settings.dapps.status.installed", { title, version }));
      }
    } catch (error) {
      setStatus(dappErrorText(error));
    }
  };

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (!file) {
      return;
    }
    void (async () => {
      try {
        const pkg = await parseDappPackage(await file.arrayBuffer());
        await installParsedDapp(pkg);
      } catch (error) {
        setStatus(dappErrorText(error));
      } finally {
        fileInput.value = "";
      }
    })();
  });

  const installFromUrl = (): void => {
    const raw = urlInput.value.trim();
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      setStatus(t("settings.dapps.error.url"));
      return;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      setStatus(t("settings.dapps.error.url"));
      return;
    }
    void (async () => {
      let buffer: ArrayBuffer;
      try {
        const response = await fetch(url.href, { credentials: "omit" });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        buffer = await response.arrayBuffer();
      } catch {
        setStatus(t("settings.dapps.error.network"));
        return;
      }
      try {
        await installParsedDapp(await parseDappPackage(buffer));
      } catch (error) {
        setStatus(dappErrorText(error));
      }
    })();
  };
  urlButton.addEventListener("click", installFromUrl);
  urlInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      installFromUrl();
    }
  });

  const renderDappItem = (
    runtime: DappRuntime,
    app: InstalledDapp,
  ): HTMLLIElement => {
    const title = app.manifest.title ?? app.id;
    const item = make("li", "settings-dapp");
    item.dataset["appId"] = app.id;

    const top = make("div", "settings-dapp-top");
    const icon = make("span", "settings-dapp-icon");
    icon.textContent = app.manifest.icon;
    icon.setAttribute("aria-hidden", "true");
    const info = make("div", "settings-dapp-info");
    const name = make("strong", "settings-dapp-name");
    name.textContent = title;
    const meta = make("span", "settings-dapp-meta");
    meta.textContent = `${app.id} · ${app.manifest.version} · ${t(
      app.enabled ? "settings.dapps.enabled" : "settings.dapps.disabled",
    )}`;
    info.append(name, meta);

    const actions = make("div", "settings-dapp-actions");
    if (app.enabled) {
      const openButton = createButton(
        "app-button settings-dapps-open",
        t("settings.dapps.open"),
      );
      openButton.addEventListener("click", (event) => {
        // Do not let the click bubble to the Settings window and refocus it
        // after the sandbox window has just been opened.
        event.stopPropagation();
        setStatus(t("settings.dapps.status.opening", { title }));
        kernelBus.emit(APP_OPEN_EVENT, { appId: app.id, args: [] });
      });
      actions.append(openButton);
    }
    const toggleButton = createButton(
      "app-button settings-dapps-toggle",
      t(app.enabled ? "settings.dapps.disable" : "settings.dapps.enable"),
    );
    toggleButton.addEventListener("click", () => {
      void (async () => {
        try {
          if (app.enabled) {
            await runtime.registry.disable(app.id);
            setStatus(t("settings.dapps.status.disabled", { title }));
          } else {
            await runtime.registry.enable(app.id);
            setStatus(t("settings.dapps.status.enabled", { title }));
          }
        } catch (error) {
          setStatus(dappErrorText(error));
        }
      })();
    });
    const deleteButton = createButton(
      "app-button settings-dapps-delete",
      t("settings.dapps.delete"),
    );
    deleteButton.addEventListener("click", () => {
      void ctx.dialogs
        .confirm({
          title: t("settings.dapps.delete"),
          message: t("settings.dapps.deleteConfirm", { title }),
          okLabel: t("settings.dapps.delete"),
          cancelLabel: t("common.cancel"),
        })
        .then(async (confirmed) => {
          if (!confirmed) {
            return;
          }
          try {
            await runtime.registry.uninstall(app.id);
            setStatus(t("settings.dapps.status.deleted", { title }));
          } catch (error) {
            setStatus(dappErrorText(error));
          }
        });
    });
    actions.append(toggleButton, deleteButton);
    top.append(icon, info, actions);
    item.append(top);

    if (!app.enabled) {
      const note = make("p", "settings-dapps-disabled-note");
      note.textContent = t("settings.dapps.disabledHelp");
      item.append(note);
    }

    const permissionsFieldset = make("fieldset", "settings-dapp-permissions");
    const permissionsLegend = make("legend", "settings-dapp-permissions-title");
    permissionsLegend.textContent = t("settings.dapps.permissions");
    permissionsFieldset.append(permissionsLegend);
    if (app.manifest.permissions.length === 0) {
      const none = make("p", "settings-dapp-permissions-empty");
      none.textContent = t("settings.dapps.permissionsNone");
      permissionsFieldset.append(none);
    }
    for (const permission of app.manifest.permissions) {
      const label = make("label", "settings-dapp-permission");
      const checkbox = make("input", "settings-dapp-permission-checkbox");
      checkbox.type = "checkbox";
      checkbox.checked = runtime.permissions.isGranted(app.id, permission);
      checkbox.dataset["permission"] = permission;
      checkbox.addEventListener("change", () => {
        const grant = checkbox.checked;
        void (async () => {
          try {
            if (grant) {
              await runtime.permissions.grant(app.id, [permission]);
            } else {
              await runtime.permissions.revoke(app.id, permission);
            }
            setStatus(
              t(
                grant
                  ? "settings.dapps.status.granted"
                  : "settings.dapps.status.revoked",
                { title, permission: dappPermissionLabel(permission) },
              ),
            );
          } catch (error) {
            checkbox.checked = !grant;
            setStatus(dappErrorText(error));
          }
        })();
      });
      const permissionName = make("span", "settings-dapp-permission-name");
      permissionName.textContent = dappPermissionLabel(permission);
      label.append(checkbox, permissionName);
      permissionsFieldset.append(label);
    }
    item.append(permissionsFieldset);
    return item;
  };

  let subscribedRuntime: DappRuntime | null = null;
  let unsubscribeDappRegistry: () => void = () => undefined;
  let unsubscribeDappPermissions: () => void = () => undefined;

  const detachDappSubscriptions = (): void => {
    unsubscribeDappRegistry();
    unsubscribeDappPermissions();
    unsubscribeDappRegistry = () => undefined;
    unsubscribeDappPermissions = () => undefined;
    subscribedRuntime = null;
  };

  const renderDapps = (): void => {
    dappsList.replaceChildren();
    const runtime = getActiveDappRuntime();
    if (!runtime) {
      fileButton.disabled = true;
      urlButton.disabled = true;
      urlInput.disabled = true;
      const state = getDappRuntimeState();
      dappsList.setAttribute(
        "aria-busy",
        state === "loading" ? "true" : "false",
      );
      const empty = make("li", "settings-dapps-empty");
      empty.textContent = t(
        state === "unavailable"
          ? "settings.dapps.unavailable"
          : "settings.dapps.loading",
      );
      dappsList.append(empty);
      return;
    }
    fileButton.disabled = false;
    urlButton.disabled = false;
    urlInput.disabled = false;
    dappsList.removeAttribute("aria-busy");
    const installed = runtime.registry.list();
    if (installed.length === 0) {
      const empty = make("li", "settings-dapps-empty");
      empty.textContent = t("settings.dapps.empty");
      dappsList.append(empty);
      return;
    }
    for (const app of installed) {
      dappsList.append(renderDappItem(runtime, app));
    }
  };

  const handleDappRuntimeState = (): void => {
    const runtime = getActiveDappRuntime();
    if (runtime !== subscribedRuntime) {
      detachDappSubscriptions();
      subscribedRuntime = runtime;
      if (runtime) {
        unsubscribeDappRegistry = runtime.registry.subscribe(() => {
          renderDapps();
        });
        unsubscribeDappPermissions = runtime.permissions.subscribe(() => {
          renderDapps();
        });
      }
    }
    renderDapps();
  };
  const unsubscribeDappRuntime = subscribeDappRuntime(handleDappRuntimeState);
  handleDappRuntimeState();

  // --- Data -------------------------------------------------------------
  const { body: data } = createSection("data", t("settings.section.data"));

  interface ConfirmPanel {
    panel: HTMLDivElement;
    text: HTMLParagraphElement;
    yes: HTMLButtonElement;
    no: HTMLButtonElement;
  }
  const createConfirm = (
    action: string,
    message: string,
    confirmLabel: string,
  ): ConfirmPanel => {
    const panel = make("div", "settings-confirm");
    panel.dataset["confirm"] = action;
    panel.hidden = true;
    const text = make("p", "settings-confirm-text");
    text.textContent = message;
    const buttons = make("div", "settings-confirm-buttons");
    const no = createButton(
      "app-button settings-confirm-no",
      t("settings.confirm.cancel"),
    );
    const yes = createButton("app-button settings-confirm-yes", confirmLabel);
    buttons.append(no, yes);
    panel.append(text, buttons);
    return { panel, text, yes, no };
  };

  let hideBackupPanel = (): void => undefined;

  const vfsButton = createButton(
    "app-button settings-reset-vfs",
    t("settings.resetVfs"),
  );
  const vfsConfirm = createConfirm(
    "vfs",
    t("settings.resetVfs.confirm"),
    t("settings.resetVfs.yes"),
  );
  vfsButton.addEventListener("click", () => {
    hideBackupPanel();
    layoutConfirm.panel.hidden = true;
    layoutButton.disabled = false;
    vfsConfirm.panel.hidden = false;
    vfsButton.disabled = true;
  });
  vfsConfirm.no.addEventListener("click", () => {
    vfsConfirm.panel.hidden = true;
    vfsButton.disabled = false;
  });
  vfsConfirm.yes.addEventListener("click", () => {
    vfsConfirm.yes.disabled = true;
    setStatus(t("settings.resetVfs.restoring"));
    void (async () => {
      const result = await resetVfsToFactorySeed(ctx.vfs);
      if (!result.ok) {
        setStatus(
          t("settings.resetVfs.failed", {
            error: result.error.message,
          }),
        );
        vfsConfirm.yes.disabled = false;
        vfsButton.disabled = false;
        return;
      }
      setStatus(t("settings.resetVfs.restored"));
      ctx.settings.requestReload();
    })();
  });
  data.append(
    createRow(t("settings.filesystem"), vfsButton),
    vfsConfirm.panel,
    createHelp(t("settings.resetVfs.help")),
  );

  let pendingBackup: { name: string; text: string } | null = null;
  const backupDownloadButton = createButton(
    "app-button settings-backup-download",
    t("settings.backup.download"),
  );
  const backupRestoreButton = createButton(
    "app-button settings-backup-restore",
    t("settings.backup.restore"),
  );
  const backupActions = make("div", "settings-backup-actions");
  backupActions.append(backupDownloadButton, backupRestoreButton);
  const backupFileInput = make("input", "settings-backup-file");
  backupFileInput.type = "file";
  backupFileInput.accept = ".json,application/json";
  backupFileInput.hidden = true;
  const backupConfirm = createConfirm(
    "backup",
    t("settings.backup.confirm"),
    t("settings.backup.confirmYes"),
  );
  hideBackupPanel = () => {
    backupConfirm.panel.hidden = true;
    backupConfirm.yes.disabled = false;
    backupRestoreButton.disabled = false;
    pendingBackup = null;
  };

  backupDownloadButton.addEventListener("click", () => {
    hideBackupPanel();
    vfsConfirm.panel.hidden = true;
    vfsButton.disabled = false;
    layoutConfirm.panel.hidden = true;
    layoutButton.disabled = false;
    backupDownloadButton.disabled = true;
    setStatus(t("settings.backup.preparing"));
    void (async () => {
      const result = await downloadVfsBackup(ctx.vfs);
      backupDownloadButton.disabled = false;
      setStatus(
        result.ok
          ? t("settings.backup.downloaded", {
              filename: BACKUP_FILENAME,
            })
          : t("settings.backup.failed", {
              error: result.error.message,
            }),
      );
    })();
  });
  backupRestoreButton.addEventListener("click", () => {
    hideBackupPanel();
    vfsConfirm.panel.hidden = true;
    vfsButton.disabled = false;
    layoutConfirm.panel.hidden = true;
    layoutButton.disabled = false;
    backupFileInput.click();
  });
  backupFileInput.addEventListener("change", () => {
    const file = backupFileInput.files?.[0];
    backupFileInput.value = "";
    if (!file) {
      return;
    }
    void (async () => {
      try {
        const text = await readBackupFile(file);
        pendingBackup = { name: file.name, text };
        backupConfirm.text.textContent = t("settings.backup.choose", {
          filename: file.name,
        });
        backupConfirm.panel.hidden = false;
        backupRestoreButton.disabled = true;
        setStatus(t("settings.backup.loaded", { filename: file.name }));
      } catch (error) {
        pendingBackup = null;
        setStatus(
          t("settings.backup.readFailed", {
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      }
    })();
  });
  backupConfirm.no.addEventListener("click", () => {
    hideBackupPanel();
    setStatus(t("settings.backup.cancelled"));
  });
  backupConfirm.yes.addEventListener("click", () => {
    const pending = pendingBackup;
    if (!pending) {
      hideBackupPanel();
      setStatus(t("settings.backup.none"));
      return;
    }
    backupConfirm.yes.disabled = true;
    setStatus(t("settings.backup.restoring"));
    void (async () => {
      const result = await restoreVfsFromBackup(ctx.vfs, pending.text);
      if (!result.ok) {
        setStatus(
          t("settings.backup.restoreFailed", {
            error: result.error.message,
          }),
        );
        backupConfirm.yes.disabled = false;
        backupRestoreButton.disabled = false;
        return;
      }
      pendingBackup = null;
      setStatus(t("settings.backup.restored"));
      ctx.settings.requestReload();
    })();
  });
  data.append(
    createRow(t("settings.backup.label"), backupActions),
    backupFileInput,
    backupConfirm.panel,
    createHelp(t("settings.backup.help", { filename: BACKUP_FILENAME })),
  );

  const layoutButton = createButton(
    "app-button settings-reset-layout",
    t("settings.layout.reset"),
  );
  const layoutConfirm = createConfirm(
    "layout",
    t("settings.layout.confirm"),
    t("settings.layout.yes"),
  );
  layoutButton.addEventListener("click", () => {
    hideBackupPanel();
    vfsConfirm.panel.hidden = true;
    vfsButton.disabled = false;
    layoutConfirm.panel.hidden = false;
    layoutButton.disabled = true;
  });
  layoutConfirm.no.addEventListener("click", () => {
    layoutConfirm.panel.hidden = true;
    layoutButton.disabled = false;
  });
  layoutConfirm.yes.addEventListener("click", () => {
    setStatus(t("settings.layout.cleared"));
    ctx.settings.resetWindowLayout();
    layoutConfirm.panel.hidden = true;
    layoutButton.disabled = false;
  });
  data.append(
    createRow(t("settings.layout.label"), layoutButton),
    layoutConfirm.panel,
    createHelp(t("settings.layout.help")),
  );

  // --- Shortcuts --------------------------------------------------------
  const { body: shortcuts } = createSection(
    "shortcuts",
    t("settings.section.shortcuts"),
  );
  const shortcutList = make("ul", "settings-shortcuts");
  for (const shortcut of SHORTCUTS) {
    const item = make("li", "settings-shortcut");
    const keys = make("span", "settings-keys");
    for (const key of shortcut.keys) {
      const kbd = make("kbd", "settings-key");
      kbd.textContent = key;
      keys.append(kbd);
    }
    const label = make("span", "settings-shortcut-label");
    label.textContent = shortcut.labelKey
      ? t(shortcut.labelKey)
      : shortcut.label;
    if (shortcut.note) {
      const note = make("span", "settings-shortcut-note");
      note.textContent = ` ${
        shortcut.noteKey ? t(shortcut.noteKey) : shortcut.note
      }`;
      label.append(note);
    }
    item.append(keys, label);
    shortcutList.append(item);
  }
  shortcuts.append(shortcutList);
  shortcuts.append(createHelp(t("settings.shortcutsHelp")));

  // --- live clock + refresh --------------------------------------------
  const updateClock = (): void => {
    clockDisplay.textContent = formatSettingsDateTime(
      new Date(),
      settings.clock24,
    );
  };

  refreshed = (): void => {
    themeSelect.value = settings.theme;
    for (const item of wallpaperButtons) {
      const active = settings.wallpaper === item.preset.color;
      item.button.classList.toggle("settings-swatch-active", active);
      item.button.setAttribute("aria-pressed", String(active));
      if (item.preset.color === "auto") {
        item.chip.style.backgroundColor = THEMES[settings.theme].desktop;
      }
    }
    wallpaperCustom.value =
      settings.wallpaper === "auto"
        ? THEMES[settings.theme].desktop
        : settings.wallpaper;
    for (const item of accentButtons) {
      const active = settings.accent === item.preset.color;
      item.button.classList.toggle("settings-swatch-active", active);
      item.button.setAttribute("aria-pressed", String(active));
    }
    accentCustom.value = settings.accent;
    for (const radio of startModeRadios) {
      radio.checked = radio.value === settings.startMode;
    }
    clockToggle.checked = settings.clock24;
    sessionToggle.checked = settings.restoreSession;
    soundsToggle.checked = settings.sounds;
    reducedMotionToggle.checked = settings.reducedMotion;
    networkToggle.checked = settings.allowTerminalNetwork;
    compactTaskbarToggle.checked = settings.compactTaskbar;
    programManagerToggle.checked = settings.programManager;
    languageSelect.value = settings.language;
    updateClock();
  };

  // Keep two Settings windows (or an external change) in sync.
  const handleSettingsChanged = (): void => {
    settings = ctx.settings.get();
    refreshed();
  };
  const unsubscribeSettings = ctx.settings.subscribe(handleSettingsChanged);

  refreshed();
  const clockTimer = setInterval(updateClock, 1000);

  root.append(header, sectionsEl, statusEl);

  return {
    root,
    dispose: () => {
      clearInterval(clockTimer);
      unsubscribeInstall();
      unsubscribeSettings();
      unsubscribeDesktops();
      unsubscribeDappRuntime();
      detachDappSubscriptions();
    },
  };
}

/** Settings / Control Panel: appearance, system, data and shortcuts. */
export const settingsApp: AppDefinition = {
  id: "settings",
  get title() {
    return t("app.settings.title");
  },
  icon: "⚙️",
  defaultSize: { w: 600, h: 540 },
  minSize: { w: 420, h: 320 },
  resizable: true,
  singleton: true,
  create(ctx) {
    const doc = document;
    const root = doc.createElement("div");
    let view = createSettingsView(ctx);
    let renderedLanguage = ctx.settings.get().language;

    const mount = (): void => {
      root.className = view.root.className;
      root.replaceChildren(...Array.from(view.root.childNodes));
    };
    const rebuild = (showLanguageStatus: boolean): void => {
      const previous = view;
      const restoreLanguageFocus =
        doc.activeElement instanceof HTMLElement &&
        doc.activeElement.classList.contains("settings-language-select");
      const scrollTop =
        root.querySelector<HTMLElement>(".settings-sections")?.scrollTop ?? 0;
      view = createSettingsView(ctx);
      renderedLanguage = ctx.settings.get().language;
      mount();
      previous.dispose?.();
      const sections = root.querySelector<HTMLElement>(".settings-sections");
      if (sections) {
        sections.scrollTop = scrollTop;
      }
      if (restoreLanguageFocus) {
        root
          .querySelector<HTMLSelectElement>(".settings-language-select")
          ?.focus();
      }
      if (showLanguageStatus) {
        const status = root.querySelector<HTMLElement>(".settings-status");
        if (status) {
          status.textContent = t("settings.language.status", {
            language: t(`language.${renderedLanguage}`),
          });
        }
      }
    };
    const handleSettingsChanged = (): void => {
      if (ctx.settings.get().language !== renderedLanguage) {
        rebuild(true);
      }
    };
    const unsubscribeSettings = ctx.settings.subscribe(handleSettingsChanged);
    mount();

    return {
      root,
      onLanguageChange: () => {
        if (ctx.settings.get().language !== renderedLanguage) {
          rebuild(true);
        }
      },
      dispose: () => {
        unsubscribeSettings();
        view.dispose?.();
      },
    };
  },
};
