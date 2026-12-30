import { t } from "../i18n";
import type { DesktopShortcutInput } from "./shortcuts";

export interface ShortcutDialogApp {
  id: string;
  title: string;
}

export interface ShortcutDialogOptions {
  getApps(): ShortcutDialogApp[];
  onSubmit(input: DesktopShortcutInput): boolean;
}

function isFocusable(element: HTMLElement): boolean {
  return (
    !element.hidden &&
    element.closest("[hidden]") === null &&
    !(element as HTMLButtonElement).disabled
  );
}

/**
 * Modal form used by the desktop context menu to create an application or
 * file shortcut. It traps Tab, closes on Escape/backdrop and restores focus.
 */
export class DesktopShortcutDialog {
  readonly element: HTMLDivElement;
  private readonly form: HTMLFormElement;
  private readonly title: HTMLHeadingElement;
  private readonly legend: HTMLLegendElement;
  private readonly radioApp: HTMLInputElement;
  private readonly radioFile: HTMLInputElement;
  private readonly appField: HTMLDivElement;
  private readonly appFieldLabel: HTMLLabelElement;
  private readonly appSelect: HTMLSelectElement;
  private readonly fileField: HTMLDivElement;
  private readonly fileFieldLabel: HTMLLabelElement;
  private readonly fileInput: HTMLInputElement;
  private readonly error: HTMLParagraphElement;
  private readonly cancelButton: HTMLButtonElement;
  private readonly createButton: HTMLButtonElement;
  private previousFocus: HTMLElement | null = null;
  private visible = false;

  constructor(
    private readonly doc: Document,
    private readonly options: ShortcutDialogOptions,
  ) {
    this.element = doc.createElement("div");
    this.element.className = "desktop-shortcut-dialog-overlay";
    this.element.hidden = true;

    this.form = doc.createElement("form");
    this.form.className = "desktop-shortcut-dialog";
    this.form.setAttribute("role", "dialog");
    this.form.setAttribute("aria-modal", "true");
    this.form.setAttribute("aria-labelledby", "desktop-shortcut-dialog-title");

    this.title = doc.createElement("h2");
    this.title.id = "desktop-shortcut-dialog-title";
    this.title.className = "desktop-shortcut-dialog-title";

    const typeGroup = doc.createElement("fieldset");
    typeGroup.className = "desktop-shortcut-dialog-types";
    this.legend = doc.createElement("legend");
    this.radioApp = doc.createElement("input");
    this.radioApp.type = "radio";
    this.radioApp.name = "desktop-shortcut-kind";
    this.radioApp.value = "app";
    this.radioApp.checked = true;
    const appRadioLabel = doc.createElement("label");
    appRadioLabel.className = "desktop-shortcut-dialog-radio";
    appRadioLabel.append(this.radioApp);
    const appRadioText = doc.createElement("span");
    this.radioFile = doc.createElement("input");
    this.radioFile.type = "radio";
    this.radioFile.name = "desktop-shortcut-kind";
    this.radioFile.value = "file";
    const fileRadioLabel = doc.createElement("label");
    fileRadioLabel.className = "desktop-shortcut-dialog-radio";
    fileRadioLabel.append(this.radioFile);
    const fileRadioText = doc.createElement("span");
    appRadioLabel.append(appRadioText);
    fileRadioLabel.append(fileRadioText);
    this.radioApp.dataset["role"] = "type-app";
    this.radioFile.dataset["role"] = "type-file";
    appRadioText.dataset["label"] = "type-app";
    fileRadioText.dataset["label"] = "type-file";
    typeGroup.append(this.legend, appRadioLabel, fileRadioLabel);

    this.appField = doc.createElement("div");
    this.appField.className = "desktop-shortcut-dialog-field";
    this.appFieldLabel = doc.createElement("label");
    this.appFieldLabel.htmlFor = "desktop-shortcut-app";
    this.appSelect = doc.createElement("select");
    this.appSelect.id = "desktop-shortcut-app";
    this.appSelect.className = "desktop-shortcut-dialog-app";
    this.appField.append(this.appFieldLabel, this.appSelect);

    this.fileField = doc.createElement("div");
    this.fileField.className = "desktop-shortcut-dialog-field";
    this.fileField.hidden = true;
    this.fileFieldLabel = doc.createElement("label");
    this.fileFieldLabel.htmlFor = "desktop-shortcut-path";
    this.fileInput = doc.createElement("input");
    this.fileInput.id = "desktop-shortcut-path";
    this.fileInput.type = "text";
    this.fileInput.className = "desktop-shortcut-dialog-path";
    this.fileInput.spellcheck = false;
    this.fileInput.autocomplete = "off";
    this.fileField.append(this.fileFieldLabel, this.fileInput);

    this.error = doc.createElement("p");
    this.error.className = "desktop-shortcut-dialog-error";
    this.error.setAttribute("role", "alert");
    this.error.hidden = true;

    const actions = doc.createElement("div");
    actions.className = "desktop-shortcut-dialog-actions";
    this.cancelButton = doc.createElement("button");
    this.cancelButton.type = "button";
    this.cancelButton.className = "desktop-shortcut-dialog-cancel";
    this.createButton = doc.createElement("button");
    this.createButton.type = "submit";
    this.createButton.className = "desktop-shortcut-dialog-create";
    actions.append(this.cancelButton, this.createButton);

    this.form.append(
      this.title,
      typeGroup,
      this.appField,
      this.fileField,
      this.error,
      actions,
    );
    this.element.append(this.form);

    this.element.addEventListener("mousedown", this.handleBackdrop);
    this.form.addEventListener("submit", this.handleSubmit);
    this.radioApp.addEventListener("change", this.handleTypeChange);
    this.radioFile.addEventListener("change", this.handleTypeChange);
    this.cancelButton.addEventListener("click", () => {
      this.close();
    });
    this.refreshLabels();
  }

  isOpen(): boolean {
    return this.visible;
  }

  open(): void {
    if (this.visible) {
      return;
    }
    this.visible = true;
    this.previousFocus =
      this.doc.activeElement instanceof HTMLElement
        ? this.doc.activeElement
        : null;
    this.radioApp.checked = true;
    this.radioFile.checked = false;
    this.appSelect.value = "";
    this.fileInput.value = "";
    this.error.hidden = true;
    this.refreshLabels();
    this.syncApps();
    this.element.hidden = false;
    this.syncTypeFields();
    this.appSelect.focus({ preventScroll: true });
    this.doc.addEventListener("keydown", this.handleKeyDown, true);
  }

  close(restoreFocus = true): void {
    if (!this.visible) {
      return;
    }
    this.visible = false;
    this.element.hidden = true;
    this.doc.removeEventListener("keydown", this.handleKeyDown, true);
    const previous = this.previousFocus;
    this.previousFocus = null;
    if (restoreFocus && previous?.isConnected) {
      previous.focus({ preventScroll: true });
    }
  }

  refreshLabels(): void {
    this.title.textContent = t("desktop.shortcut.dialog.title");
    this.legend.textContent = t("desktop.shortcut.dialog.type");
    this.appFieldLabel.textContent = t("desktop.shortcut.dialog.appLabel");
    this.fileFieldLabel.textContent = t("desktop.shortcut.dialog.fileLabel");
    this.fileInput.placeholder = t("desktop.shortcut.dialog.filePlaceholder");
    this.cancelButton.textContent = t("desktop.shortcut.dialog.cancel");
    this.createButton.textContent = t("desktop.shortcut.dialog.create");
    const labels: Record<string, string> = {
      "type-app": t("desktop.shortcut.dialog.app"),
      "type-file": t("desktop.shortcut.dialog.file"),
    };
    for (const label of this.form.querySelectorAll<HTMLElement>(
      "[data-label]",
    )) {
      const key = label.dataset["label"];
      if (key && labels[key]) {
        label.textContent = labels[key];
      }
    }
    this.syncApps();
  }

  dispose(): void {
    this.close(false);
    this.element.removeEventListener("mousedown", this.handleBackdrop);
    this.form.removeEventListener("submit", this.handleSubmit);
    this.radioApp.removeEventListener("change", this.handleTypeChange);
    this.radioFile.removeEventListener("change", this.handleTypeChange);
    this.element.remove();
  }

  private syncApps(): void {
    const previous = this.appSelect.value;
    const apps = this.options.getApps();
    const existing = Array.from(
      this.appSelect.options,
      (option) => option.value,
    );
    if (
      existing.length !== apps.length ||
      apps.some((app, index) => existing[index] !== app.id)
    ) {
      this.appSelect.replaceChildren();
      for (const app of apps) {
        const option = this.doc.createElement("option");
        option.value = app.id;
        option.textContent = app.title;
        this.appSelect.append(option);
      }
    } else {
      for (const option of Array.from(this.appSelect.options)) {
        const app = apps.find((candidate) => candidate.id === option.value);
        if (app) {
          option.textContent = app.title;
        }
      }
    }
    if (previous && apps.some((app) => app.id === previous)) {
      this.appSelect.value = previous;
    }
  }

  private syncTypeFields(): void {
    const file = this.radioFile.checked;
    this.appField.hidden = file;
    this.fileField.hidden = !file;
  }

  private readonly handleTypeChange = (): void => {
    this.error.hidden = true;
    this.syncTypeFields();
    if (this.radioFile.checked) {
      this.fileInput.focus({ preventScroll: true });
    } else {
      this.appSelect.focus({ preventScroll: true });
    }
  };

  private readonly handleBackdrop = (event: MouseEvent): void => {
    if (event.target === this.element) {
      this.close();
    }
  };

  private readonly handleSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    const kind = this.radioFile.checked ? "file" : "app";
    const target =
      kind === "file" ? this.fileInput.value.trim() : this.appSelect.value;
    if (!target) {
      this.error.textContent = t("desktop.shortcut.dialog.empty");
      this.error.hidden = false;
      (kind === "file" ? this.fileInput : this.appSelect).focus();
      return;
    }
    const created = this.options.onSubmit({ kind, target });
    if (!created) {
      this.error.textContent = t("desktop.shortcut.dialog.error");
      this.error.hidden = false;
      return;
    }
    this.close();
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.visible) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return;
    }
    if (event.key !== "Tab") {
      return;
    }
    const focusable = Array.from(
      this.form.querySelectorAll<HTMLElement>(
        'button, input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    ).filter(isFocusable);
    if (focusable.length === 0) {
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = this.doc.activeElement;
    if (event.shiftKey) {
      if (active === first || !this.form.contains(active)) {
        event.preventDefault();
        last?.focus();
      }
    } else if (active === last || !this.form.contains(active)) {
      event.preventDefault();
      first?.focus();
    }
  };
}
