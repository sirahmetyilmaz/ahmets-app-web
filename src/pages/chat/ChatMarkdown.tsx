import type { ReactNode } from 'react';

/**
 * Small, safe Markdown renderer for AhmetGPT replies. It only builds React elements (no HTML
 * injection): fenced code blocks (with a copy button), headings, bullet / numbered lists,
 * quotes, horizontal rules, **bold**, *italic*, `inline code` and http(s) links.
 */

type Block =
  | { type: 'code'; lang: string; code: string }
  | { type: 'heading'; level: number; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; start: number; items: string[] }
  | { type: 'quote'; lines: string[] }
  | { type: 'hr' }
  | { type: 'p'; lines: string[] };

const FENCE_RE = /```([^\n`]*)\n?([\s\S]*?)(?:```|$)/g;

const parseTextBlocks = (text: string, blocks: Block[]) => {
  const lines = text.split('\n');
  let paragraph: string[] = [];
  const flushParagraph = () => {
    if (paragraph.length > 0) blocks.push({ type: 'p', lines: paragraph });
    paragraph = [];
  };
  const last = () => blocks[blocks.length - 1];
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line.trim()) {
      flushParagraph();
      continue;
    }
    const heading = line.match(/^\s*(#{1,6})\s+(.*)$/);
    if (heading) {
      flushParagraph();
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2] });
      continue;
    }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) {
      flushParagraph();
      blocks.push({ type: 'hr' });
      continue;
    }
    const bullet = line.match(/^\s*[-*•+]\s+(.*)$/);
    if (bullet) {
      flushParagraph();
      const previous = last();
      if (previous && previous.type === 'ul') previous.items.push(bullet[1]);
      else blocks.push({ type: 'ul', items: [bullet[1]] });
      continue;
    }
    const numbered = line.match(/^\s*(\d{1,4})[.)]\s+(.*)$/);
    if (numbered) {
      flushParagraph();
      const previous = last();
      if (previous && previous.type === 'ol') previous.items.push(numbered[2]);
      else blocks.push({ type: 'ol', start: Number(numbered[1]) || 1, items: [numbered[2]] });
      continue;
    }
    const quote = line.match(/^\s*>\s?(.*)$/);
    if (quote) {
      flushParagraph();
      const previous = last();
      if (previous && previous.type === 'quote') previous.lines.push(quote[1]);
      else blocks.push({ type: 'quote', lines: [quote[1]] });
      continue;
    }
    // A continuation line of a list item (indented) stays with that item.
    const previous = last();
    if (paragraph.length === 0 && previous && (previous.type === 'ul' || previous.type === 'ol') && /^\s{2,}\S/.test(rawLine)) {
      previous.items[previous.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    paragraph.push(line);
  }
  flushParagraph();
};

export const parseMarkdown = (source: string): Block[] => {
  const text = String(source || '').replace(/\r\n?/g, '\n');
  const blocks: Block[] = [];
  let lastIndex = 0;
  const fenceRe = new RegExp(FENCE_RE.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(text)) !== null) {
    if (match[0].length === 0) {
      fenceRe.lastIndex += 1;
      continue;
    }
    if (match.index > lastIndex) parseTextBlocks(text.slice(lastIndex, match.index), blocks);
    blocks.push({ type: 'code', lang: match[1].trim(), code: match[2].replace(/\n$/, '') });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) parseTextBlocks(text.slice(lastIndex), blocks);
  return blocks;
};

const INLINE_RE = /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*|__[^_\n]+?__)|(\[[^\]\n]+\]\((https?:\/\/[^\s)]+)\))|(\*[^*\s][^*\n]*?\*)/g;

const renderInline = (text: string, keyPrefix: string): ReactNode[] => {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let index = 0;
  // A fresh regex per call: renderInline recurses for bold/italic content.
  const inlineRe = new RegExp(INLINE_RE.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = inlineRe.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const key = `${keyPrefix}-${index}`;
    index += 1;
    const token = match[0];
    if (match[1]) {
      nodes.push(<code key={key} className="md-inline-code">{token.slice(1, -1)}</code>);
    } else if (match[2]) {
      nodes.push(<strong key={key}>{renderInline(token.slice(2, -2), key)}</strong>);
    } else if (match[3] && match[4]) {
      const label = token.slice(1, token.indexOf(']('));
      nodes.push(
        <a key={key} href={match[4]} target="_blank" rel="noopener noreferrer nofollow" className="md-link">{label}</a>
      );
    } else if (match[5]) {
      nodes.push(<em key={key}>{renderInline(token.slice(1, -1), key)}</em>);
    } else {
      nodes.push(token);
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
};

type ChatMarkdownProps = {
  text: string;
  onCopyCode?: (code: string) => void;
};

export function ChatMarkdown({ text, onCopyCode }: ChatMarkdownProps) {
  const blocks = parseMarkdown(text);
  return (
    <div className="md-body">
      {blocks.map((block, blockIndex) => {
        const key = `b${blockIndex}`;
        switch (block.type) {
          case 'code':
            return (
              <div key={key} className="md-code-block">
                <div className="md-code-head">
                  <span>{block.lang || 'kod'}</span>
                  {onCopyCode ? (
                    <button type="button" className="md-code-copy" onClick={() => onCopyCode(block.code)}>Kopyala</button>
                  ) : null}
                </div>
                <pre><code>{block.code}</code></pre>
              </div>
            );
          case 'heading':
            return <p key={key} className={`md-heading md-h${Math.min(block.level, 3)}`}>{renderInline(block.text, key)}</p>;
          case 'ul':
            return <ul key={key}>{block.items.map((item, i) => <li key={`${key}-${i}`}>{renderInline(item, `${key}-${i}`)}</li>)}</ul>;
          case 'ol':
            return <ol key={key} start={block.start}>{block.items.map((item, i) => <li key={`${key}-${i}`}>{renderInline(item, `${key}-${i}`)}</li>)}</ol>;
          case 'quote':
            return <blockquote key={key}>{block.lines.map((line, i) => <span key={`${key}-${i}`}>{i > 0 ? <br /> : null}{renderInline(line, `${key}-${i}`)}</span>)}</blockquote>;
          case 'hr':
            return <hr key={key} />;
          default:
            return <p key={key}>{block.lines.map((line, i) => <span key={`${key}-${i}`}>{i > 0 ? <br /> : null}{renderInline(line, `${key}-${i}`)}</span>)}</p>;
        }
      })}
    </div>
  );
}
