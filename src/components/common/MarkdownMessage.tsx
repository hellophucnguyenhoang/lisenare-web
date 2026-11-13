import React from "react";

interface MarkdownMessageProps {
  content: string;
  className?: string;
}

interface InlineToken {
  type: "text" | "bold" | "italic" | "bold-italic" | "code";
  content: string;
}

/**
 * Tokenizes an inline string into text, bold, italic, bold-italic, and code tokens.
 * Gracefully handles unclosed tokens at the end of streaming text.
 */
function parseInline(text: string): InlineToken[] {
  const parts: InlineToken[] = [];
  const regex =
    /(\*\*\*(?!\s)([^*]+?)(?<!\s)\*\*\*|\*\*(?!\s)([^*]+?)(?<!\s)\*\*|\*(?!\s)([^*]+?)(?<!\s)\*|`([^`]+?)`|\*\*(?!\s)([^*]+)$|\*(?!\s)([^*]+)$|`([^`]+)$)/g;

  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push({ type: "text", content: text.slice(lastIdx, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith("***") && raw.endsWith("***") && raw.length >= 6) {
      parts.push({ type: "bold-italic", content: raw.slice(3, -3) });
    } else if (raw.startsWith("**")) {
      const content =
        raw.endsWith("**") && raw.length >= 4 ? raw.slice(2, -2) : raw.slice(2);
      parts.push({ type: "bold", content });
    } else if (raw.startsWith("*")) {
      const content =
        raw.endsWith("*") && raw.length >= 2 ? raw.slice(1, -1) : raw.slice(1);
      parts.push({ type: "italic", content });
    } else if (raw.startsWith("`")) {
      const content =
        raw.endsWith("`") && raw.length >= 2 ? raw.slice(1, -1) : raw.slice(1);
      parts.push({ type: "code", content });
    }
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < text.length) {
    parts.push({ type: "text", content: text.slice(lastIdx) });
  }

  return parts;
}

function renderInline(text: string): React.ReactNode {
  const tokens = parseInline(text);
  return tokens.map((token, i) => {
    switch (token.type) {
      case "bold-italic":
        return (
          <strong key={i} className="font-bold italic text-on-surface">
            {token.content}
          </strong>
        );
      case "bold":
        return (
          <strong key={i} className="font-bold text-on-surface">
            {token.content}
          </strong>
        );
      case "italic":
        return (
          <em key={i} className="italic text-on-surface-variant">
            {token.content}
          </em>
        );
      case "code":
        return (
          <code
            key={i}
            className="px-1.5 py-0.5 rounded-md bg-surface-container-high/80 text-primary font-mono text-[11px] sm:text-xs"
          >
            {token.content}
          </code>
        );
      default:
        return <span key={i}>{token.content}</span>;
    }
  });
}

type Block =
  | { type: "paragraph"; content: string }
  | { type: "header"; level: number; content: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "codeblock"; lang: string; content: string };

function parseBlocks(text: string): Block[] {
  const lines = text.split("\n");
  const blocks: Block[] = [];
  let currentList: { type: "ul" | "ol"; items: string[] } | null = null;
  let inCodeBlock = false;
  let codeLines: string[] = [];
  let codeLang = "";

  const flushList = () => {
    if (currentList) {
      blocks.push(currentList);
      currentList = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Handle code fences
    if (line.trim().startsWith("```")) {
      if (inCodeBlock) {
        blocks.push({
          type: "codeblock",
          lang: codeLang,
          content: codeLines.join("\n"),
        });
        inCodeBlock = false;
        codeLines = [];
        codeLang = "";
      } else {
        flushList();
        inCodeBlock = true;
        codeLang = line.trim().slice(3).trim();
        codeLines = [];
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    // Markdown Headers: #, ##, ###
    const headerMatch = trimmed.match(/^(#{1,3})\s+(.*)$/);
    if (headerMatch) {
      flushList();
      blocks.push({
        type: "header",
        level: headerMatch[1].length,
        content: headerMatch[2],
      });
      continue;
    }

    // Bullet lists: *, -, •, +
    const bulletMatch = line.match(/^(\s*)(?:[*•-]|\+)\s+(.*)$/);
    if (bulletMatch) {
      if (!currentList || currentList.type !== "ul") {
        flushList();
        currentList = { type: "ul", items: [] };
      }
      currentList.items.push(bulletMatch[2]);
      continue;
    }

    // Numbered lists: 1., 2., etc.
    const numMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
    if (numMatch) {
      if (!currentList || currentList.type !== "ol") {
        flushList();
        currentList = { type: "ol", items: [] };
      }
      currentList.items.push(numMatch[2]);
      continue;
    }

    flushList();
    blocks.push({ type: "paragraph", content: line });
  }

  if (inCodeBlock) {
    blocks.push({
      type: "codeblock",
      lang: codeLang,
      content: codeLines.join("\n"),
    });
  }
  flushList();

  return blocks;
}

export default function MarkdownMessage({
  content,
  className = "",
}: MarkdownMessageProps) {
  const blocks = parseBlocks(content);

  return (
    <div
      className={`space-y-2 text-xs sm:text-sm leading-relaxed ${className}`}
    >
      {blocks.map((block, idx) => {
        switch (block.type) {
          case "header": {
            if (block.level === 1) {
              return (
                <h2
                  key={idx}
                  className="font-bold text-base sm:text-lg text-on-surface pt-1 pb-0.5"
                >
                  {renderInline(block.content)}
                </h2>
              );
            }
            if (block.level === 2) {
              return (
                <h3
                  key={idx}
                  className="font-bold text-sm sm:text-base text-on-surface pt-1 pb-0.5"
                >
                  {renderInline(block.content)}
                </h3>
              );
            }
            return (
              <h4
                key={idx}
                className="font-bold text-xs sm:text-sm text-on-surface pt-0.5"
              >
                {renderInline(block.content)}
              </h4>
            );
          }

          case "ul":
            return (
              <ul key={idx} className="space-y-1.5 my-1">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="flex items-start gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0 mt-1.5" />
                    <span className="flex-1 min-w-0">{renderInline(item)}</span>
                  </li>
                ))}
              </ul>
            );

          case "ol":
            return (
              <ol key={idx} className="space-y-1.5 my-1">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="flex items-start gap-2">
                    <span className="font-bold text-primary shrink-0 text-[11px] sm:text-xs min-w-3.5">
                      {itemIdx + 1}.
                    </span>
                    <span className="flex-1 min-w-0">{renderInline(item)}</span>
                  </li>
                ))}
              </ol>
            );

          case "codeblock":
            return (
              <pre
                key={idx}
                className="my-2 p-2.5 rounded-xl bg-surface-container-high/60 border border-outline-variant/30 text-[11px] sm:text-xs font-mono overflow-x-auto text-on-surface"
              >
                <code>{block.content}</code>
              </pre>
            );

          case "paragraph":
          default:
            return <p key={idx}>{renderInline(block.content)}</p>;
        }
      })}
    </div>
  );
}
