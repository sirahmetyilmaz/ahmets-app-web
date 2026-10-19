import { useMemo, type CSSProperties, type ReactNode } from 'react';

import { parseNoteBlocks, type InlineSegment, type NoteBlock } from './noteMarkdown';

const renderInline = (segments: InlineSegment[]) =>
  segments.map((segment, index) => {
    if (segment.code) return <code key={index}>{segment.text}</code>;
    let node: ReactNode = segment.text;
    if (segment.italic) node = <em>{node}</em>;
    if (segment.strike) node = <s>{node}</s>;
    if (segment.bold) node = <strong>{node}</strong>;
    return <span key={index}>{node}</span>;
  });

const indentStyle = (indent: number) => ({ '--notes-md-indent': indent } as CSSProperties);

type NoteMarkdownProps = {
  content: string;
  /** When given, checklist boxes are interactive and report the (0-based) source line. */
  onToggleTask?: (line: number) => void;
  className?: string;
  emptyText?: string;
};

/** Safe renderer: builds React elements only (no HTML injection). */
export function NoteMarkdown({ content, onToggleTask, className, emptyText }: NoteMarkdownProps) {
  // Runs of empty lines collapse into one gap; leading/trailing empty lines are dropped.
  const blocks = useMemo(() => {
    const parsed = parseNoteBlocks(content);
    const first = parsed.findIndex((block) => block.kind !== 'blank');
    if (first === -1) return [];
    let last = parsed.length - 1;
    while (last > first && parsed[last].kind === 'blank') last -= 1;
    return parsed.slice(first, last + 1).filter((block, index, list) => !(block.kind === 'blank' && list[index - 1]?.kind === 'blank'));
  }, [content]);
  const hasContent = blocks.some((block) => block.kind !== 'blank');

  const renderBlock = (block: NoteBlock) => {
    switch (block.kind) {
      case 'blank':
        return <div key={block.line} className="notes-md-gap" aria-hidden="true" />;
      case 'rule':
        return <hr key={block.line} className="notes-md-rule" />;
      case 'heading':
        return (
          <p key={block.line} className={`notes-md-heading level-${block.level}`} role="heading" aria-level={Math.min(6, block.level + 3)}>
            {renderInline(block.segments)}
          </p>
        );
      case 'task':
        return (
          <label
            key={block.line}
            className={block.checked ? 'notes-md-task done' : 'notes-md-task'}
            style={indentStyle(block.indent)}
            onClick={(event) => event.stopPropagation()}
          >
            <input
              type="checkbox"
              checked={block.checked}
              disabled={!onToggleTask}
              onChange={() => onToggleTask?.(block.line)}
            />
            <span>{block.segments.length ? renderInline(block.segments) : ' '}</span>
          </label>
        );
      case 'bullet':
        return (
          <div key={block.line} className="notes-md-li" style={indentStyle(block.indent)}>
            <span className="notes-md-marker" aria-hidden="true">•</span>
            <span>{renderInline(block.segments)}</span>
          </div>
        );
      case 'ordered':
        return (
          <div key={block.line} className="notes-md-li" style={indentStyle(block.indent)}>
            <span className="notes-md-marker">{block.marker}.</span>
            <span>{renderInline(block.segments)}</span>
          </div>
        );
      case 'quote':
        return <blockquote key={block.line} className="notes-md-quote">{renderInline(block.segments)}</blockquote>;
      default:
        return <p key={block.line} className="notes-md-p">{renderInline(block.segments)}</p>;
    }
  };

  return (
    <div className={className ? `notes-md ${className}` : 'notes-md'}>
      {hasContent ? blocks.map(renderBlock) : <p className="notes-md-p muted">{emptyText || ''}</p>}
    </div>
  );
}
