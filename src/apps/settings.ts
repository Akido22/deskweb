import type { AppDefinition } from "../kernel/apps";
import {
  ACCENT_PRESETS,
  RELOAD_REQUEST_EVENT,
  SETTINGS_CHANGED_EVENT,
  THEMES,
  THEME_ORDER,
  WALLPAPER_PRESETS,
  WM_RESET_LAYOUT_EVENT,
  changeSettings,
  loadSettings,
  type ColorPreset,
  type DeskwebSettings,
  type StartMode,
  type ThemeName,
} from "../settings/store";
import { resetVfsToFactorySeed, resetWindowLayout } from "../settings/resets";
import {
  BACKUP_FILENAME,
  downloadVfsBackup,
  readBackupFile,
  restoreVfsFromBackup,
} from "../settings/backup";
import { SHORTCUTS } from "../settings/shortcuts";
import { formatSettingsDateTime } from "../settings/time";
import { installPrompt, type InstallSnapshot } from "../pwa/install";

/** Settings / Control Panel: appearance, system, data and shortcuts. */
export const settingsApp: AppDefinition = {
  id: "settings",
  title: "Settings",
  icon: "⚙️",
  defaultSize: { w: 600, h: 540 },
  minSize: { w: 420, h: 320 },
  resizable: true,
  singleton: true,
  create(ctx) {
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

    let settings: DeskwebSettings = loadSettings();
    const win = doc.defaultView;

    // --- header -----------------------------------------------------------
    const header = make("div", "settings-header");
    const title = make("h1", "settings-title");
    title.textContent = "Settings";
    const subtitle = make("p", "settings-subtitle");
    subtitle.textContent =
      "Changes apply immediately and are stored in this browser (localStorage).";
    header.append(title, subtitle);

    const sectionsEl = make("div", "settings-sections");
    const statusEl = make("div", "settings-status");
    statusEl.setAttribute("role", "status");
    statusEl.setAttribute("aria-live", "polite");
    statusEl.textContent = "Ready.";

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
      const row = make(
        "div",
        `settings-row${className ? ` ${className}` : ""}`,
      );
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

    const createButton = (
      className: string,
      text: string,
    ): HTMLButtonElement => {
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
      settings = changeSettings(patch, doc);
      setStatus(message);
      refreshed();
    };

    // --- Appearance -------------------------------------------------------
    const { body: appearance } = createSection("appearance", "Appearance");

    const themeSelect = make("select", "settings-select settings-theme-select");
    themeSelect.setAttribute("aria-label", "Theme");
    for (const themeId of THEME_ORDER) {
      const option = doc.createElement("option");
      option.value = themeId;
      option.textContent = THEMES[themeId].label;
      themeSelect.append(option);
    }
    themeSelect.value = settings.theme;
    themeSelect.addEventListener("change", () => {
      const theme: ThemeName =
        themeSelect.value === "classic" ? "classic" : "beige";
      applyChange({ theme }, `Theme: ${THEMES[theme].label}.`);
    });
    appearance.append(createRow("Theme", themeSelect));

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
      button.title = preset.label;
      button.setAttribute("aria-label", preset.label);
      const chip = make("span", "settings-swatch-chip");
      chip.style.backgroundColor = chipColor;
      const label = make("span", "settings-swatch-label");
      label.textContent = preset.label;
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
            `Wallpaper: ${preset.label}.`,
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
    wallpaperCustom.setAttribute("aria-label", "Custom wallpaper color");
    wallpaperCustom.value =
      settings.wallpaper === "auto"
        ? THEMES[settings.theme].desktop
        : settings.wallpaper;
    wallpaperCustom.addEventListener("input", () => {
      applyChange(
        { wallpaper: wallpaperCustom.value },
        "Wallpaper colour saved.",
      );
    });
    const customWallpaperLabel = make("label", "settings-inline-label");
    customWallpaperLabel.append("Custom", wallpaperCustom);
    wallpaperControls.append(customWallpaperLabel);
    appearance.append(createRow("Wallpaper", wallpaperControls));

    const accentButtons: SwatchButton[] = [];
    const accentControls = make("div", "settings-swatches");
    for (const preset of ACCENT_PRESETS) {
      const swatch = createSwatch(
        "settings-accent",
        "accent",
        preset,
        preset.color,
        () => {
          applyChange({ accent: preset.color }, `Accent: ${preset.label}.`);
        },
      );
      accentButtons.push(swatch);
      accentControls.append(swatch.button);
    }
    const accentCustom = make("input", "settings-color settings-accent-custom");
    accentCustom.type = "color";
    accentCustom.setAttribute("aria-label", "Custom accent color");
    accentCustom.value = settings.accent;
    accentCustom.addEventListener("input", () => {
      applyChange({ accent: accentCustom.value }, "Accent colour saved.");
    });
    const customAccentLabel = make("label", "settings-inline-label");
    customAccentLabel.append("Custom", accentCustom);
    accentControls.append(customAccentLabel);
    appearance.append(createRow("Accent color", accentControls));
    appearance.append(
      createHelp(
        "The accent colors active titlebars, selections, menus and focus outlines. Wallpaper uses flat colors only.",
      ),
    );

    // --- System -----------------------------------------------------------
    const { body: system } = createSection("system", "System");

    const startModeRadios: HTMLInputElement[] = [];
    const startModeGroup = make("div", "settings-radio-group");
    startModeGroup.setAttribute("role", "radiogroup");
    startModeGroup.setAttribute("aria-label", "Start mode");
    const startModes: Array<{ value: StartMode; label: string }> = [
      { value: "dos", label: "DOS shell (default)" },
      { value: "gui", label: "GUI desktop" },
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
            `Start mode: ${mode.label}. Used on the next start.`,
          );
        }
      });
      startModeRadios.push(input);
      label.append(input, mode.label);
      startModeGroup.append(label);
    }
    system.append(createRow("Start mode", startModeGroup));

    const clockDisplay = make("div", "settings-clock");
    clockDisplay.setAttribute("aria-label", "Current date and time");
    system.append(createRow("Current date and time", clockDisplay));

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
          ? "Taskbar clock: 24-hour format."
          : "Taskbar clock: 12-hour format.",
      );
    });
    const clockLabel = make("label", "settings-check-label");
    clockLabel.append(clockToggle, "Use a 24-hour clock in the taskbar");
    system.append(clockLabel);

    // Installability is captured by the PWA controller in main.ts. Settings
    // only reflects the current state and offers the browser prompt.
    const installControl = make("div", "settings-install");
    const installButton = createButton(
      "app-button settings-install-button",
      "Install DeskWeb",
    );
    const installStatus = make("p", "settings-help settings-install-status");
    installStatus.setAttribute("role", "status");
    installStatus.setAttribute("aria-live", "polite");
    installControl.append(installButton, installStatus);
    system.append(createRow("Install app", installControl));

    const renderInstall = (snapshot: InstallSnapshot): void => {
      if (snapshot.availability === "installable") {
        installButton.disabled = false;
        installButton.textContent = "Install DeskWeb";
        installStatus.textContent =
          "Install DeskWeb as a standalone app. You can launch it from your Start menu or home screen.";
      } else if (snapshot.availability === "installed") {
        installButton.disabled = true;
        installButton.textContent = "Installed";
        installStatus.textContent =
          "DeskWeb is installed and running as an app.";
      } else {
        installButton.disabled = true;
        installButton.textContent = "Install DeskWeb";
        installStatus.textContent =
          "Installation is not available in this browser. Use the browser menu to install DeskWeb or add it to your home screen.";
      }
    };
    const unsubscribeInstall = installPrompt.subscribe(renderInstall);
    installButton.addEventListener("click", () => {
      installButton.disabled = true;
      const pending = installPrompt.promptInstall();
      setStatus("Install prompt requested.");
      void pending.then((outcome) => {
        renderInstall(installPrompt.snapshot());
        if (outcome === "accepted") {
          setStatus("Installation accepted. DeskWeb may now open as an app.");
          installStatus.textContent =
            "Installation accepted. DeskWeb may now open as an app.";
        } else if (outcome === "dismissed") {
          setStatus(
            "Installation dismissed. You can try again from this page.",
          );
          installStatus.textContent =
            "Installation dismissed. You can try again on your next visit.";
        } else {
          setStatus("Installation is not available in this browser.");
        }
      });
    });

    system.append(
      createHelp(
        "The date and time come from this computer. The start mode is saved and used automatically on the next start: GUI opens the desktop after boot, DOS shows the shell as usual.",
      ),
    );

    // --- Data -------------------------------------------------------------
    const { body: data } = createSection("data", "Data");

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
      const no = createButton("app-button settings-confirm-no", "Cancel");
      const yes = createButton("app-button settings-confirm-yes", confirmLabel);
      buttons.append(no, yes);
      panel.append(text, buttons);
      return { panel, text, yes, no };
    };

    let hideBackupPanel = (): void => undefined;

    const vfsButton = createButton(
      "app-button settings-reset-vfs",
      "Reset VFS...",
    );
    const vfsConfirm = createConfirm(
      "vfs",
      "Delete all files and restore the factory seed (C:\\DESKWEB and AUTOEXEC.BAT)? Shell history and settings are kept. The desktop reloads after the reset.",
      "Reset VFS",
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
      setStatus("Restoring the factory filesystem...");
      void (async () => {
        const result = await resetVfsToFactorySeed(ctx.vfs);
        if (!result.ok) {
          setStatus(`VFS reset failed: ${result.error.message}`);
          vfsConfirm.yes.disabled = false;
          vfsButton.disabled = false;
          return;
        }
        setStatus("Filesystem restored to the factory seed. Reloading...");
        win?.dispatchEvent(new Event(RELOAD_REQUEST_EVENT));
      })();
    });
    data.append(
      createRow("Filesystem", vfsButton),
      vfsConfirm.panel,
      createHelp(
        "VFS reset restores the original seed files. It does not clear shell history, notepad recent files or appearance settings.",
      ),
    );

    let pendingBackup: { name: string; text: string } | null = null;
    const backupDownloadButton = createButton(
      "app-button settings-backup-download",
      "Download VFS backup",
    );
    const backupRestoreButton = createButton(
      "app-button settings-backup-restore",
      "Restore VFS from backup...",
    );
    const backupActions = make("div", "settings-backup-actions");
    backupActions.append(backupDownloadButton, backupRestoreButton);
    const backupFileInput = make("input", "settings-backup-file");
    backupFileInput.type = "file";
    backupFileInput.accept = ".json,application/json";
    backupFileInput.hidden = true;
    const backupConfirm = createConfirm(
      "backup",
      `Restore the filesystem from a backup file? All current files and folders will be replaced.`,
      "Restore VFS",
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
      setStatus("Preparing VFS backup...");
      void (async () => {
        const result = await downloadVfsBackup(ctx.vfs);
        backupDownloadButton.disabled = false;
        setStatus(
          result.ok
            ? `VFS backup downloaded as ${BACKUP_FILENAME}.`
            : `VFS backup failed: ${result.error.message}`,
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
          backupConfirm.text.textContent = `Restore VFS from ${file.name}? All current files and folders will be replaced by the backup. The desktop reloads afterwards.`;
          backupConfirm.panel.hidden = false;
          backupRestoreButton.disabled = true;
          setStatus(`Backup file ${file.name} loaded. Confirm the restore.`);
        } catch (error) {
          pendingBackup = null;
          setStatus(
            `Could not read backup file: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      })();
    });
    backupConfirm.no.addEventListener("click", () => {
      hideBackupPanel();
      setStatus("VFS restore cancelled.");
    });
    backupConfirm.yes.addEventListener("click", () => {
      const pending = pendingBackup;
      if (!pending) {
        hideBackupPanel();
        setStatus("No backup file selected.");
        return;
      }
      backupConfirm.yes.disabled = true;
      setStatus("Restoring VFS from backup...");
      void (async () => {
        const result = await restoreVfsFromBackup(ctx.vfs, pending.text);
        if (!result.ok) {
          setStatus(`VFS restore failed: ${result.error.message}`);
          backupConfirm.yes.disabled = false;
          backupRestoreButton.disabled = false;
          return;
        }
        pendingBackup = null;
        setStatus("Filesystem restored from backup. Reloading...");
        win?.dispatchEvent(new Event(RELOAD_REQUEST_EVENT));
      })();
    });
    data.append(
      createRow("VFS backup", backupActions),
      backupFileInput,
      backupConfirm.panel,
      createHelp(
        `Download saves the current files as ${BACKUP_FILENAME}. Restore replaces all current files and folders with the chosen backup; the desktop reloads afterwards. Both actions are local and never use the network.`,
      ),
    );

    const layoutButton = createButton(
      "app-button settings-reset-layout",
      "Reset window layout...",
    );
    const layoutConfirm = createConfirm(
      "layout",
      "Forget saved window positions and window mode, then reload the desktop? Files, shell history and appearance are kept.",
      "Reset layout",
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
      setStatus("Window layout cleared. Reloading...");
      resetWindowLayout(win?.localStorage);
      win?.dispatchEvent(new Event(WM_RESET_LAYOUT_EVENT));
      layoutConfirm.panel.hidden = true;
      layoutButton.disabled = false;
    });
    data.append(
      createRow("Window layout", layoutButton),
      layoutConfirm.panel,
      createHelp(
        "Window layout reset forgets open windows, their positions and the floating/tiled mode. It does not affect files or settings.",
      ),
    );

    // --- Shortcuts --------------------------------------------------------
    const { body: shortcuts } = createSection("shortcuts", "Shortcuts");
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
      label.textContent = shortcut.label;
      if (shortcut.note) {
        const note = make("span", "settings-shortcut-note");
        note.textContent = ` ${shortcut.note}`;
        label.append(note);
      }
      item.append(keys, label);
      shortcutList.append(item);
    }
    shortcuts.append(shortcutList);
    shortcuts.append(
      createHelp(
        "Some system shortcuts (Alt+Tab, Alt+F4, the Meta key) can be captured by the operating system or browser before DeskWeb sees them. The browser-safe duplicates work everywhere.",
      ),
    );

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
      updateClock();
    };

    // Keep two Settings windows (or an external change) in sync.
    const handleSettingsChanged = (): void => {
      settings = loadSettings();
      refreshed();
    };
    win?.addEventListener(SETTINGS_CHANGED_EVENT, handleSettingsChanged);

    refreshed();
    const clockTimer = setInterval(updateClock, 1000);

    root.append(header, sectionsEl, statusEl);

    return {
      root,
      dispose: () => {
        clearInterval(clockTimer);
        unsubscribeInstall();
        win?.removeEventListener(SETTINGS_CHANGED_EVENT, handleSettingsChanged);
      },
    };
  },
};
