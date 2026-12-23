import { afterEach, describe, expect, it } from "vitest";
import { isMarkdownPath, renderMarkdown } from "../src/apps/markdown";

function render(source: string): HTMLElement {
  const host = document.createElement("div");
  host.appendChild(renderMarkdown(source));
  document.body.append(host);
  return host;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("Markdown renderer", () => {
  it("renders the supported block and inline constructs", () => {
    const host = render(
      [
        "# Title",
        "",
        "Hello **bold** and *italic* and `code`.",
        "",
        "- one",
        "- two",
        "",
        "1. first",
        "2. second",
        "",
        "```js",
        "const x = 1;",
        "```",
        "",
        "> quoted",
        "",
        "---",
        "",
        "[DeskWeb](https://example.com)",
      ].join("\n"),
    );

    expect(host.querySelector("h1")?.textContent).toBe("Title");
    expect(host.querySelector("strong")?.textContent).toBe("bold");
    expect(host.querySelector("em")?.textContent).toBe("italic");
    expect(host.querySelector("p code")?.textContent).toBe("code");
    expect(host.querySelectorAll("ul li")).toHaveLength(2);
    expect(host.querySelectorAll("ol li")).toHaveLength(2);
    expect(host.querySelector("pre code")?.textContent).toBe("const x = 1;");
    expect(host.querySelector("blockquote")?.textContent).toBe("quoted");
    expect(host.querySelector("hr")).not.toBeNull();
    const link = host.querySelector("a");
    expect(link?.getAttribute("href")).toBe("https://example.com");
    expect(link?.textContent).toBe("DeskWeb");
  });

  it("keeps user HTML as literal text", () => {
    const host = render(
      '<script>alert("x")</script>\n\n<img src=x onerror=alert(1)>',
    );
    expect(host.querySelector("script")).toBeNull();
    expect(host.querySelector("img")).toBeNull();
    expect(host.textContent).toContain('<script>alert("x")</script>');
    expect(host.textContent).toContain("<img src=x onerror=alert(1)>");
  });

  it("does not turn script URLs into links", () => {
    const host = render("[click](javascript:alert(1))");
    expect(host.querySelector("a")).toBeNull();
    expect(host.textContent).toContain("[click](javascript:alert(1))");
  });

  it("recognises Markdown file extensions", () => {
    expect(isMarkdownPath("C:\\NOTES.MD")).toBe(true);
    expect(isMarkdownPath("readme.markdown")).toBe(true);
    expect(isMarkdownPath("readme.txt")).toBe(false);
  });
});
