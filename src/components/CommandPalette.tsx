import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { tools, ToolIcon } from '../app/shared';
import { Modal } from './Modal';

const TURKISH_FOLD: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

/** Lowercase + strip Turkish diacritics so "ceviri" matches "Çeviri". */
const foldText = (value: string) =>
  value
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıöşüâîû]/g, (char) => TURKISH_FOLD[char] || char)
    .trim();

const searchIndex = tools.map((tool) => ({
  tool,
  title: foldText(tool.title),
  haystack: foldText(`${tool.title} ${tool.description} ${tool.group || ''} ${tool.path.replace(/[/-]/g, ' ')}`),
}));

type CommandPaletteProps = {
  open: boolean;
  onClose: () => void;
};

/** Ctrl+K / Cmd+K tool switcher. Arrow keys move, Enter opens, Escape closes (via Modal). */
export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const results = useMemo(() => {
    const tokens = foldText(query).split(/\s+/).filter(Boolean);
    if (!tokens.length) return searchIndex.map((entry) => entry.tool);
    return searchIndex
      .filter((entry) => tokens.every((token) => entry.haystack.includes(token)))
      .sort((a, b) => Number(b.title.startsWith(tokens[0])) - Number(a.title.startsWith(tokens[0])))
      .map((entry) => entry.tool);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    // Runs after Modal's own focus handling, so the search field wins focus.
    inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const activeElement = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    activeElement?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, results]);

  const openTool = (path: string) => {
    onClose();
    if (path !== location.pathname) navigate(path);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (results.length) setActiveIndex((index) => (index + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length) setActiveIndex((index) => (index - 1 + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const target = results[activeIndex];
      if (target) openTool(target.path);
    }
  };

  const activeOptionId = results[activeIndex] ? `${listId}-option-${activeIndex}` : undefined;

  return (
    <Modal open={open} title="Araçlarda ara" onClose={onClose} className="command-palette">
      <input
        ref={inputRef}
        type="text"
        className="text-input command-palette-input"
        placeholder="Araç adı yaz… (ör. sinema, çeviri)"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={handleKeyDown}
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={activeOptionId}
        aria-autocomplete="list"
        aria-label="Araç ara"
        autoComplete="off"
        spellCheck={false}
      />
      {results.length ? (
        <ul id={listId} ref={listRef} className="command-palette-list" role="listbox" aria-label="Araçlar">
          {results.map((tool, index) => (
            <li
              key={tool.path}
              id={`${listId}-option-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              className={index === activeIndex ? 'command-palette-option active' : 'command-palette-option'}
              onMouseMove={() => setActiveIndex(index)}
              onClick={() => openTool(tool.path)}
            >
              <span className="nav-link-icon"><ToolIcon name={tool.icon} className="tool-icon" /></span>
              <span className="command-palette-text">
                <span className="command-palette-title">{tool.title}</span>
                <span className="command-palette-description">{tool.description}</span>
              </span>
              {tool.group ? <span className="command-palette-group">{tool.group}</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="command-palette-empty">Eşleşen araç bulunamadı.</p>
      )}
      <p className="command-palette-hint">↑ ↓ ile seç, Enter ile aç, Esc ile kapat</p>
    </Modal>
  );
}
