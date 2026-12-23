/**
 * Minimal, dependency-free Markdown renderer.
 *
 * Everything is built with DOM APIs (`createElement`, `textContent`); the
 * source text never reaches `innerHTML`, so user HTML such as `<script>` is
 * always displayed as literal text. The supported subset is intentionally
 * small: headings, paragraphs, emphasis, lists, fenced/inline code, links,
 * blockquotes and horizontal rules.
 */

const BLOCK_MARKERS = [
  /^\s{0,3}```/,
  /^\s{0,3}#{1,6}\s+/,
  /^\s{0,3}>/,
  /^\s{0,3}[-*+]\s+/,
  /^\s{0,3}\d+[.)]\s+/,
  /^\s{0,3}((\*\s*){3,}|(-\s*){3,}|(_\s*){3,})$/,
];

function startsBlock(line: string): boolean {
  return BLOCK_MARKERS.some((pattern) => pattern.test(line));
}

function safeLink(url: string): boolean {
  const trimmed = url.trim();
  if (trimmed === "") {
    return false;
  }
  // Block script-bearing schemes; allow http(s), mailto and relative links.
  return !/^(javascript|data|vbscript):/i.test(trimmed);
}

/** Append inline Markdown (code, links, emphasis) as DOM nodes. */
function appendInline(parent: Node, text: string, doc: Document): void {
  let index = 0;
  const pushText = (value: string): void => {
    if (value !== "") {
      parent.appendChild(doc.createTextNode(value));
    }
  };

  while (index < text.length) {
    const rest = text.slice(index);
    const code = /^`([^`]+)`/.exec(rest);
    if (code) {
      const inline = doc.createElement("code");
      inline.className = "md-inline-code";
      inline.textContent = code[1];
      parent.appendChild(inline);
      index += code[0].length;
      continue;
    }

    const link = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(rest);
    if (link) {
      if (safeLink(link[2])) {
        const anchor = doc.createElement("a");
        anchor.className = "md-link";
        anchor.href = link[2];
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer";
        appendInline(anchor, link[1], doc);
        parent.appendChild(anchor);
      } else {
        pushText(link[0]);
      }
      index += link[0].length;
      continue;
    }

    const strong = /^(\*\*|__)(?=\S)([\s\S]*?\S)\1/.exec(rest);
    if (strong) {
      const element = doc.createElement("strong");
      appendInline(element, strong[2], doc);
      parent.appendChild(element);
      index += strong[0].length;
      continue;
    }

    const emphasis = /^(\*|_)(?=\S)([^*_]*?\S)\1/.exec(rest);
    if (emphasis) {
      const element = doc.createElement("em");
      appendInline(element, emphasis[2], doc);
      parent.appendChild(element);
      index += emphasis[0].length;
      continue;
    }

    const next = rest.search(/[`*_[]/);
    if (next === -1) {
      pushText(rest);
      break;
    }
    if (next > 0) {
      pushText(rest.slice(0, next));
      index += next;
      continue;
    }
    // A marker that did not start any inline construct is literal text.
    pushText(rest[0]);
    index += 1;
  }
}

/**
 * Render Markdown source into a DocumentFragment. The caller owns the
 * fragment and can place it in a preview container.
 */
export function renderMarkdown(
  source: string,
  doc: Document = document,
): DocumentFragment {
  const fragment = doc.createDocumentFragment();
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (line.trim() === "") {
      index += 1;
      continue;
    }

    const fence = /^\s{0,3}```\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      index += 1;
      const codeLines: string[] = [];
      while (index < lines.length && !/^\s{0,3}```\s*$/.test(lines[index])) {
        codeLines.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) {
        index += 1;
      }
      const pre = doc.createElement("pre");
      pre.className = "md-code";
      const code = doc.createElement("code");
      code.textContent = codeLines.join("\n");
      if (fence[1] !== "") {
        code.dataset.lang = fence[1];
      }
      pre.appendChild(code);
      fragment.appendChild(pre);
      continue;
    }

    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      const element = doc.createElement(`h${heading[1].length}`);
      element.className = "md-heading";
      appendInline(element, heading[2], doc);
      fragment.appendChild(element);
      index += 1;
      continue;
    }

    if (/^\s{0,3}((\*\s*){3,}|(-\s*){3,}|(_\s*){3,})$/.test(line)) {
      const rule = doc.createElement("hr");
      rule.className = "md-hr";
      fragment.appendChild(rule);
      index += 1;
      continue;
    }

    if (/^\s{0,3}>/.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length && /^\s{0,3}>/.test(lines[index])) {
        quoteLines.push(lines[index].replace(/^\s{0,3}>\s?/, ""));
        index += 1;
      }
      const quote = doc.createElement("blockquote");
      quote.className = "md-blockquote";
      quote.appendChild(renderMarkdown(quoteLines.join("\n"), doc));
      fragment.appendChild(quote);
      continue;
    }

    if (/^\s{0,3}[-*+]\s+/.test(line)) {
      const list = doc.createElement("ul");
      list.className = "md-list";
      while (index < lines.length && /^\s{0,3}[-*+]\s+/.test(lines[index])) {
        const item = doc.createElement("li");
        appendInline(item, lines[index].replace(/^\s{0,3}[-*+]\s+/, ""), doc);
        list.appendChild(item);
        index += 1;
      }
      fragment.appendChild(list);
      continue;
    }

    if (/^\s{0,3}\d+[.)]\s+/.test(line)) {
      const list = doc.createElement("ol");
      list.className = "md-list";
      while (index < lines.length && /^\s{0,3}\d+[.)]\s+/.test(lines[index])) {
        const item = doc.createElement("li");
        appendInline(item, lines[index].replace(/^\s{0,3}\d+[.)]\s+/, ""), doc);
        list.appendChild(item);
        index += 1;
      }
      fragment.appendChild(list);
      continue;
    }

    const paragraphLines: string[] = [line.trim()];
    index += 1;
    while (
      index < lines.length &&
      lines[index].trim() !== "" &&
      !startsBlock(lines[index])
    ) {
      paragraphLines.push(lines[index].trim());
      index += 1;
    }
    const paragraph = doc.createElement("p");
    paragraph.className = "md-paragraph";
    appendInline(paragraph, paragraphLines.join(" "), doc);
    fragment.appendChild(paragraph);
  }

  return fragment;
}

export function isMarkdownPath(filePath: string): boolean {
  return /\.(md|markdown)$/i.test(filePath.trim());
}
