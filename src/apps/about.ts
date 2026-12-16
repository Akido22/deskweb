import type { AppDefinition } from "../kernel/apps";

/** About: short project information. */
export const aboutApp: AppDefinition = {
  id: "about",
  title: "About",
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
    heading.textContent = "DeskWeb 0.8.0 «Beige»";

    const description = document.createElement("p");
    description.className = "about-text";
    description.textContent =
      "A retro browser OS with a DOS shell and a Windows 1/2/3-style window manager.";

    const stack = document.createElement("p");
    stack.className = "about-text";
    stack.textContent =
      "Built with TypeScript, Vite, IndexedDB and Canvas. No UI frameworks.";

    const readme = document.createElement("p");
    readme.className = "about-text";
    readme.textContent = "README: C:\\DESKWEB\\DOCS\\README.TXT";

    const copyright = document.createElement("p");
    copyright.className = "about-copyright";
    copyright.textContent = "(c) 2026 DeskWeb Project";

    root.append(heading, description, stack, readme, copyright);
    return { root };
  },
};
