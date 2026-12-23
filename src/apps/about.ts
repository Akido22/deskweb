import type { AppDefinition } from "../kernel/apps";
import { t } from "../i18n";

/** About: short project information. */
export const aboutApp: AppDefinition = {
  id: "about",
  get title() {
    return t("app.about.title");
  },
  icon: "ℹ️",
  defaultSize: { w: 380, h: 250 },
  minSize: { w: 300, h: 200 },
  resizable: true,
  singleton: true,
  create() {
    const root = document.createElement("div");
    root.className = "app-root app-about";

    const heading = document.createElement("h1");
    heading.className = "about-heading";
    heading.textContent = "DeskWeb 0.11.0 «Beige»";

    const description = document.createElement("p");
    description.className = "about-text";
    description.textContent = t("about.description");

    const stack = document.createElement("p");
    stack.className = "about-text";
    stack.textContent = t("about.stack");

    const readme = document.createElement("p");
    readme.className = "about-text";
    readme.textContent = "README: C:\\DESKWEB\\DOCS\\README.TXT";

    const copyright = document.createElement("p");
    copyright.className = "about-copyright";
    copyright.textContent = "(c) 2026 DeskWeb Project";

    root.append(heading, description, stack, readme, copyright);
    return {
      root,
      onLanguageChange: () => {
        description.textContent = t("about.description");
        stack.textContent = t("about.stack");
      },
    };
  },
};
