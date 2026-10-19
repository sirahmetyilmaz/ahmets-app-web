import React, { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import {
  NOTES_ARRAY_KEY,
  NOTES_DRAFT_KEY,
  NOTES_TRASH_KEY,
  NOTES_TRASH_RETENTION_MS,
  ToolIcon,
  copyText,
  downloadTextFile,
  loadJson,
  loadNoteDraft,
  normalizeNote,
  saveJson,
} from '../app/shared';
import type { DeletedNoteItem } from '../app/shared';
import { useToast } from '../components/Toast';
import { Modal } from '../components/Modal';
import { NoteMarkdown } from './notes/NoteMarkdownView';
import {
  continueListOnEnter,
  getTaskStats,
  toggleLineFormat,
  toggleTaskLine,
  wrapSelection,
  type EditResult,
  type LineFormat,
} from './notes/noteMarkdown';
import {
  NOTES_EDIT_BUFFER_LOCAL_KEY,
  NOTES_SORT_LOCAL_KEY,
  NOTE_COLORS,
  NOTE_SORT_OPTIONS,
  buildNotesExport,
  buildSingleNoteText,
  formatNoteDate,
  formatRelativeTime,
  getExportFileName,
  getNoteActivityAt,
  getNoteColorHex,
  getNoteDisplayTitle,
  sortNotes,
  type NoteSortMode,
  type NoteWithMeta,
} from './notes/noteUtils';

const NOTE_CLAMP_LINES = 8;
const NOTE_CLAMP_CHARS = 420;
const isLongNote = (content: string) => content.split('\n').length > NOTE_CLAMP_LINES || content.length > NOTE_CLAMP_CHARS;

type ConfirmState = { kind: 'one'; trashId: string } | { kind: 'all' } | { kind: 'discard' } | { kind: 'switch'; targetId: string } | null;
type ComposerMode = { kind: 'new' } | { kind: 'edit'; id: string; baseCreatedAt: number; baseUpdatedAt?: number };

/** Device-local copy of an in-progress edit, so a page remount (cloud update) never wipes it. */
type EditBuffer = {
  editingId: string;
  title: string;
  content: string;
  isPinned: boolean;
  color?: string;
  baseCreatedAt: number;
  baseUpdatedAt?: number;
  savedAt: number;
};

const toNoteWithMeta = (note: Partial<NoteWithMeta>) => normalizeNote(note) as NoteWithMeta;

const readStoredNotes = (): NoteWithMeta[] => {
  const raw = loadJson<unknown>(NOTES_ARRAY_KEY, []);
  return Array.isArray(raw)
    ? raw.filter((note): note is Partial<NoteWithMeta> => Boolean(note) && typeof note === 'object').map(toNoteWithMeta)
    : [];
};

const readStoredTrash = (): DeletedNoteItem[] => {
  const raw = loadJson<unknown>(NOTES_TRASH_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is DeletedNoteItem => Boolean(item) && typeof item === 'object' && Boolean((item as DeletedNoteItem).note) && typeof (item as DeletedNoteItem).note === 'object')
    .map((item) => ({
      ...item,
      id: typeof item.id === 'string' && item.id ? item.id : `trash-${item.note.id}-${item.deletedAt || Date.now()}`,
      deletedAt: typeof item.deletedAt === 'number' && Number.isFinite(item.deletedAt) ? item.deletedAt : Date.now(),
      note: normalizeNote(item.note),
    }));
};

const readEditBuffer = (): EditBuffer | null => {
  const raw = loadJson<Partial<EditBuffer> | null>(NOTES_EDIT_BUFFER_LOCAL_KEY, null);
  if (!raw || typeof raw !== 'object' || typeof raw.editingId !== 'string' || !raw.editingId) return null;
  return {
    editingId: raw.editingId,
    title: typeof raw.title === 'string' ? raw.title : '',
    content: typeof raw.content === 'string' ? raw.content : '',
    isPinned: Boolean(raw.isPinned),
    color: typeof raw.color === 'string' ? raw.color : undefined,
    baseCreatedAt: typeof raw.baseCreatedAt === 'number' ? raw.baseCreatedAt : Date.now(),
    baseUpdatedAt: typeof raw.baseUpdatedAt === 'number' ? raw.baseUpdatedAt : undefined,
    savedAt: typeof raw.savedAt === 'number' ? raw.savedAt : Date.now(),
  };
};

const readDraftColor = () => {
  const raw = loadJson<{ color?: unknown } | null>(NOTES_DRAFT_KEY, null);
  return raw && typeof raw === 'object' && typeof raw.color === 'string' ? raw.color : undefined;
};

const readSortMode = (): NoteSortMode => {
  const value = localStorage.getItem(NOTES_SORT_LOCAL_KEY);
  return value === 'created' || value === 'title' || value === 'updated' ? value : 'updated';
};

/** Notes pages that are currently mounted; storage-level undo refreshes them. */
const mountedNotesPages = new Set<() => void>();

/**
 * Moves a trashed note back into the notes list, working on storage so an undo toast that
 * outlives the page still works. Keeps the original id (unless taken) and the pin state.
 */
const restoreTrashedNoteInStorage = (trashId: string): NoteWithMeta | null => {
  const trash = readStoredTrash();
  const item = trash.find((entry) => entry.id === trashId);
  if (!item) return null;
  const notes = readStoredNotes();
  const restored = toNoteWithMeta({
    ...item.note,
    id: notes.some((note) => note.id === item.note.id) ? `${Date.now()}` : item.note.id,
  });
  saveJson(NOTES_ARRAY_KEY, [restored, ...notes]);
  saveJson(NOTES_TRASH_KEY, trash.filter((entry) => entry.id !== trashId));
  mountedNotesPages.forEach((reload) => reload());
  return restored;
};

const applyComposerFields = (note: NoteWithMeta, fields: { title: string; content: string; isPinned: boolean; color?: string }, now: number): NoteWithMeta => {
  const nextTitle = fields.title.trim();
  const nextContent = fields.content.trim();
  // Like the mobile editor: only a title/content/color change counts as an edit (pin alone does not).
  const textChanged =
    nextTitle !== (note.title || '').trim() ||
    nextContent !== (note.content || '').trim() ||
    (fields.color || undefined) !== (note.color || undefined);
  const next: NoteWithMeta = {
    ...note,
    title: nextTitle || undefined,
    content: nextContent,
    isPinned: fields.isPinned,
    color: fields.color,
    updatedAt: textChanged ? now : note.updatedAt,
  };
  if (!next.title) delete next.title;
  if (!next.color) delete next.color;
  if (next.updatedAt === undefined) delete next.updatedAt;
  return next;
};

const getInitialComposer = () => {
  const buffer = readEditBuffer();
  if (buffer) {
    return {
      mode: { kind: 'edit', id: buffer.editingId, baseCreatedAt: buffer.baseCreatedAt, baseUpdatedAt: buffer.baseUpdatedAt } as ComposerMode,
      title: buffer.title,
      content: buffer.content,
      isPinned: buffer.isPinned,
      color: buffer.color,
    };
  }
  const draft = loadNoteDraft();
  return {
    mode: { kind: 'new' } as ComposerMode,
    title: draft?.title || '',
    content: draft?.content || '',
    isPinned: draft?.isPinned || false,
    color: readDraftColor(),
  };
};

const FORMAT_BUTTONS: { format: LineFormat | 'bold' | 'italic'; label: string; title: string }[] = [
  { format: 'task', label: '☐ Görev', title: 'Görev listesi (- [ ])' },
  { format: 'bullet', label: '• Liste', title: 'Madde işaretli liste (- )' },
  { format: 'heading', label: 'B Başlık', title: 'Başlık (# )' },
  { format: 'bold', label: 'K', title: 'Kalın (**metin**)' },
  { format: 'italic', label: 'İ', title: 'İtalik (*metin*)' },
];

export function NotDefteriPage() {
  const { showToast } = useToast();
  const initialComposer = useState(getInitialComposer)[0];
  const [notes, setNotes] = useState<NoteWithMeta[]>(readStoredNotes);
  const [trash, setTrash] = useState<DeletedNoteItem[]>(readStoredTrash);
  const [trashOpen, setTrashOpen] = useState(false);
  const [mode, setMode] = useState<ComposerMode>(initialComposer.mode);
  const [title, setTitle] = useState(initialComposer.title);
  const [content, setContent] = useState(initialComposer.content);
  const [isPinnedDraft, setIsPinnedDraft] = useState(initialComposer.isPinned);
  const [color, setColor] = useState<string | undefined>(initialComposer.color);
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<NoteSortMode>(readSortMode);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [confirmState, setConfirmState] = useState<ConfirmState>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const notesRef = useRef(notes);
  notesRef.current = notes;

  const editingId = mode.kind === 'edit' ? mode.id : null;
  const editingNote = editingId ? notes.find((item) => item.id === editingId) || null : null;

  useEffect(() => {
    saveJson(NOTES_ARRAY_KEY, notes);
  }, [notes]);

  useEffect(() => {
    saveJson(NOTES_TRASH_KEY, trash);
  }, [trash]);

  // Storage-level undo/restore (see restoreTrashedNoteInStorage) refreshes this page.
  useEffect(() => {
    const reload = () => {
      setNotes(readStoredNotes());
      setTrash(readStoredTrash());
    };
    mountedNotesPages.add(reload);
    return () => {
      mountedNotesPages.delete(reload);
    };
  }, []);

  // New-note text lives in the synced draft; an in-progress edit lives in a device-local buffer.
  // Editing never touches the new-note draft, so it comes back when the edit is finished.
  useEffect(() => {
    if (mode.kind === 'edit') {
      const buffer: EditBuffer = {
        editingId: mode.id,
        title,
        content,
        isPinned: isPinnedDraft,
        color,
        baseCreatedAt: mode.baseCreatedAt,
        baseUpdatedAt: mode.baseUpdatedAt,
        savedAt: Date.now(),
      };
      saveJson(NOTES_EDIT_BUFFER_LOCAL_KEY, buffer);
      return;
    }
    if (!title.trim() && !content.trim() && !isPinnedDraft && !color) {
      localStorage.removeItem(NOTES_DRAFT_KEY);
      return;
    }
    saveJson(NOTES_DRAFT_KEY, { title, content, isPinned: isPinnedDraft, ...(color ? { color } : {}) });
  }, [mode, title, content, isPinnedDraft, color]);

  useEffect(() => {
    const now = Date.now();
    setTrash((prev) => prev.filter((item) => item.deletedAt + NOTES_TRASH_RETENTION_MS > now));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(NOTES_SORT_LOCAL_KEY, sortMode);
    } catch {
      // Sorting preference is optional.
    }
  }, [sortMode]);

  // Restores the caret after a toolbar action / list continuation.
  useEffect(() => {
    const selection = pendingSelectionRef.current;
    if (!selection || !textareaRef.current) return;
    pendingSelectionRef.current = null;
    textareaRef.current.focus();
    textareaRef.current.setSelectionRange(selection.start, selection.end);
  }, [content]);

  const isEditDirty = useMemo(() => {
    if (mode.kind !== 'edit') return false;
    if (!editingNote) return true;
    return (
      title.trim() !== (editingNote.title || '').trim() ||
      content.trim() !== editingNote.content.trim() ||
      isPinnedDraft !== Boolean(editingNote.isPinned) ||
      (color || undefined) !== (editingNote.color || undefined)
    );
  }, [mode.kind, editingNote, title, content, isPinnedDraft, color]);

  const changedElsewhere =
    mode.kind === 'edit' && editingNote ? (editingNote.updatedAt ?? undefined) !== mode.baseUpdatedAt : false;

  /** Leaves edit mode and brings back the new-note draft that was kept aside. */
  const exitEdit = () => {
    localStorage.removeItem(NOTES_EDIT_BUFFER_LOCAL_KEY);
    const draft = loadNoteDraft();
    setMode({ kind: 'new' });
    setTitle(draft?.title || '');
    setContent(draft?.content || '');
    setIsPinnedDraft(draft?.isPinned || false);
    setColor(readDraftColor());
  };

  /** Writes the current edit buffer into the note (re-inserting it if it was deleted meanwhile). */
  const commitEdit = (): 'updated' | 'reinserted' | 'empty' => {
    if (mode.kind !== 'edit') return 'empty';
    if (!title.trim() && !content.trim()) return 'empty';
    const now = Date.now();
    const fields = { title, content, isPinned: isPinnedDraft, color };
    const exists = notesRef.current.some((note) => note.id === mode.id);
    if (exists) {
      setNotes((prev) => prev.map((note) => (note.id === mode.id ? applyComposerFields(note, fields, now) : note)));
      return 'updated';
    }
    const base = toNoteWithMeta({ id: mode.id, createdAt: mode.baseCreatedAt, content: '' });
    setNotes((prev) => [applyComposerFields(base, fields, now), ...prev.filter((note) => note.id !== mode.id)]);
    return 'reinserted';
  };

  const submit = () => {
    const body = content.trim();
    const heading = title.trim();
    if (!body && !heading) return;
    if (mode.kind === 'edit') {
      const result = commitEdit();
      exitEdit();
      if (result === 'reinserted') {
        showToast({ message: 'Bu not başka bir yerde silinmişti; düzenlemen not olarak yeniden eklendi.', tone: 'info' });
      } else {
        showToast({ message: 'Not güncellendi.', tone: 'success' });
      }
      return;
    }
    const now = Date.now();
    const item: NoteWithMeta = {
      id: `${now}`,
      content: body,
      createdAt: now,
      isPinned: isPinnedDraft,
      ...(heading ? { title: heading } : {}),
      ...(color ? { color } : {}),
    };
    setNotes((prev) => [item, ...prev]);
    setTitle('');
    setContent('');
    setIsPinnedDraft(false);
    setColor(undefined);
    localStorage.removeItem(NOTES_DRAFT_KEY);
    showToast({ message: 'Not eklendi.', tone: 'success' });
  };

  const applyEdit = (result: EditResult) => {
    pendingSelectionRef.current = { start: result.selectionStart, end: result.selectionEnd };
    setContent(result.content);
  };

  const handleFormat = (format: LineFormat | 'bold' | 'italic') => {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? content.length;
    const end = textarea?.selectionEnd ?? content.length;
    if (format === 'bold') applyEdit(wrapSelection(content, start, end, '**'));
    else if (format === 'italic') applyEdit(wrapSelection(content, start, end, '*'));
    else applyEdit(toggleLineFormat(content, start, end, format));
  };

  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submit();
      return;
    }
    if (event.key === 'Escape' && mode.kind === 'edit') {
      event.preventDefault();
      cancelEdit();
    }
  };

  const handleTextareaKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    handleComposerKeyDown(event);
    if (event.defaultPrevented) return;
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    const target = event.currentTarget;
    if (target.selectionStart !== target.selectionEnd) return;
    const result = continueListOnEnter(content, target.selectionStart);
    if (!result) return;
    event.preventDefault();
    applyEdit(result);
  };

  const scrollToComposer = () => composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  /** Loads a note into the composer (the previous edit must already be handled). */
  const startEditing = (note: NoteWithMeta) => {
    setMode({ kind: 'edit', id: note.id, baseCreatedAt: note.createdAt, baseUpdatedAt: note.updatedAt });
    setTitle(note.title || '');
    setContent(note.content);
    setIsPinnedDraft(Boolean(note.isPinned));
    // Keep unknown color ids (e.g. added by a newer client) so saving never drops them.
    setColor(typeof note.color === 'string' && note.color ? note.color : undefined);
    scrollToComposer();
  };

  /** Saves the in-progress edit (if it has text) before switching away; toasts only when something was saved. */
  const commitEditWithToast = () => {
    const previousTitle = title.trim() || editingNote?.title || 'Önceki not';
    const result = commitEdit();
    if (result === 'reinserted') {
      showToast({ message: `"${previousTitle}" başka bir yerde silinmişti; düzenlemen not olarak yeniden eklendi.`, tone: 'info' });
    } else if (result === 'updated') {
      showToast({ message: `"${previousTitle}" kaydedildi.`, tone: 'success' });
    } else {
      showToast({ message: 'Önceki düzenleme boş olduğu için kaydedilmedi.', tone: 'info' });
    }
  };

  const editNote = (note: NoteWithMeta) => {
    if (mode.kind === 'edit' && mode.id === note.id) {
      scrollToComposer();
      return;
    }
    if (mode.kind === 'edit' && isEditDirty) {
      // A restored buffer may be stale: only auto-save when the note still exists and nobody else changed it.
      if (!editingNote || changedElsewhere) {
        setConfirmState({ kind: 'switch', targetId: note.id });
        return;
      }
      commitEditWithToast();
    } else if (mode.kind === 'new' && (title.trim() || content.trim())) {
      showToast({ message: 'Yeni not taslağın saklandı; düzenlemeyi bitirince geri gelecek.' });
    }
    startEditing(note);
  };

  const resolveSwitch = (keepMine: boolean) => {
    if (confirmState?.kind !== 'switch') return;
    const target = notesRef.current.find((item) => item.id === confirmState.targetId);
    setConfirmState(null);
    if (keepMine) commitEditWithToast();
    else showToast({ message: 'Önceki düzenleme atıldı.' });
    if (target) {
      startEditing(target);
    } else {
      exitEdit();
      showToast({ message: 'Açmak istediğin not artık listede yok.', tone: 'error' });
    }
  };

  const cancelEdit = () => {
    if (isEditDirty) {
      setConfirmState({ kind: 'discard' });
      return;
    }
    exitEdit();
  };

  const moveToTrash = (id: string) => {
    const target = notes.find((note) => note.id === id);
    if (!target) return;
    const now = Date.now();
    let trashedNote: NoteWithMeta = target;
    if (mode.kind === 'edit' && mode.id === id) {
      // Keep whatever was typed: the trashed copy carries the unsaved edit, so "Geri al" brings it back.
      if (isEditDirty && (title.trim() || content.trim())) {
        trashedNote = applyComposerFields(target, { title, content, isPinned: isPinnedDraft, color }, now);
      }
      exitEdit();
    }
    const trashId = `trash-${target.id}-${now}`;
    setTrash((currentTrash) => [{ id: trashId, note: normalizeNote(trashedNote), deletedAt: now }, ...currentTrash]);
    setNotes((prev) => prev.filter((note) => note.id !== id));
    showToast({
      message: `"${getNoteDisplayTitle(trashedNote)}" çöp kutusuna taşındı.`,
      action: {
        label: 'Geri al',
        onAction: () => {
          // Works on storage, so it also works after leaving or remounting the page.
          if (!restoreTrashedNoteInStorage(trashId)) {
            showToast({ message: 'Not artık çöp kutusunda değil; geri alınamadı.', tone: 'error' });
          }
        },
      },
    });
  };

  const restoreNote = (trashId: string) => {
    const restored = restoreTrashedNoteInStorage(trashId);
    showToast(restored
      ? { message: `"${getNoteDisplayTitle(restored)}" geri yüklendi.`, tone: 'success' }
      : { message: 'Not çöp kutusunda bulunamadı.', tone: 'error' });
  };

  const confirmAction = () => {
    if (!confirmState) return;
    if (confirmState.kind === 'switch') {
      resolveSwitch(true);
      return;
    }
    if (confirmState.kind === 'one') {
      const { trashId } = confirmState;
      setTrash((prev) => prev.filter((trashItem) => trashItem.id !== trashId));
      showToast({ message: 'Not kalıcı olarak silindi.' });
    } else if (confirmState.kind === 'all') {
      setTrash([]);
      showToast({ message: 'Çöp kutusu boşaltıldı.' });
    } else {
      exitEdit();
      showToast({ message: 'Değişiklikler atıldı.' });
    }
    setConfirmState(null);
  };

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const togglePin = (id: string) => {
    setNotes((prev) => prev.map((item) => (item.id === id ? { ...item, isPinned: !item.isPinned } : item)));
    if (mode.kind === 'edit' && mode.id === id) setIsPinnedDraft((prev) => !prev);
  };

  const toggleTaskInNote = (id: string, line: number) => {
    const now = Date.now();
    setNotes((prev) => prev.map((item) => {
      if (item.id !== id) return item;
      const nextContent = toggleTaskLine(item.content, line);
      return nextContent === item.content ? item : { ...item, content: nextContent, updatedAt: now };
    }));
  };

  const copyNote = async (note: NoteWithMeta) => {
    try {
      await copyText(buildSingleNoteText(note));
      showToast({ message: 'Not panoya kopyalandı.', tone: 'success' });
    } catch {
      showToast({ message: 'Not kopyalanamadı.', tone: 'error' });
    }
  };

  const exportAll = (format: 'md' | 'txt') => {
    if (!notes.length) {
      showToast({ message: 'Dışa aktarılacak not yok.' });
      return;
    }
    downloadTextFile(getExportFileName(format), buildNotesExport(notes, format));
    showToast({ message: `${notes.length} not .${format} olarak indirildi.`, tone: 'success' });
  };

  const query = search.trim().toLocaleLowerCase('tr-TR');
  const filtered = sortNotes(
    query
      ? notes.filter((item) => (item.title || '').toLocaleLowerCase('tr-TR').includes(query) || item.content.toLocaleLowerCase('tr-TR').includes(query))
      : notes,
    sortMode,
  );

  const pinnedNotesCount = notes.filter((item) => item.isPinned).length;
  const canSubmit = Boolean(content.trim() || title.trim());
  const colorHex = getNoteColorHex(color);

  return (
    <section className="notes-page">
      <div className="notes-summary-grid">
        <div className="notes-summary-card accent">
          <span>Toplam not</span>
          <strong>{notes.length}</strong>
          <small>Aktif çalışma alanındaki kayıtlar</small>
        </div>
        <div className="notes-summary-card">
          <span>Sabitlenen</span>
          <strong>{pinnedNotesCount}</strong>
          <small>Üstte tutulan hızlı erişim notları</small>
        </div>
        <div className="notes-summary-card">
          <span>Çöp kutusu</span>
          <strong>{trash.length}</strong>
          <small>30 gün dolmadan geri alınabilir</small>
        </div>
      </div>

      <div className={mode.kind === 'edit' ? 'card notes-composer-card editing' : 'card notes-composer-card'} ref={composerRef}>
        <div className="notes-composer-head">
          <div className="notes-composer-heading">
            <span className={mode.kind === 'edit' ? 'notes-mode-badge editing' : 'notes-mode-badge'}>
              {mode.kind === 'edit' ? (isEditDirty ? 'Düzenleniyor · kaydedilmedi' : 'Düzenleniyor') : 'Yeni not'}
            </span>
            <h3>{mode.kind === 'edit' ? getNoteDisplayTitle(editingNote || { title, content }) : 'Yeni not oluştur'}</h3>
          </div>
          {mode.kind === 'edit' && editingNote ? (
            <div className="notes-edit-meta">
              Oluşturma: {formatNoteDate(editingNote.createdAt)}
              {editingNote.updatedAt ? <><br />Düzenleme: {formatNoteDate(editingNote.updatedAt)}</> : null}
            </div>
          ) : null}
        </div>
        {mode.kind === 'edit' && !editingNote ? (
          <p className="notes-composer-warning" role="status">Bu not artık listede yok (başka bir yerde silinmiş olabilir). Kaydedersen yeniden eklenir.</p>
        ) : null}
        {changedElsewhere ? (
          <p className="notes-composer-warning" role="status">Bu not sen düzenlerken başka bir cihazda da değişti. Kaydedersen buradaki metin geçerli olur.</p>
        ) : null}
        <div className="notes-editor-grid">
          <div className="notes-editor-fields">
            <input className="text-input notes-title-input" value={title} onChange={(event) => setTitle(event.target.value)} onKeyDown={handleComposerKeyDown} placeholder="Başlık (opsiyonel)" aria-label="Not başlığı" />
            <div className="notes-format-bar" role="toolbar" aria-label="Biçimlendirme">
              {FORMAT_BUTTONS.map((button) => (
                <button
                  key={button.format}
                  type="button"
                  className={`notes-format-btn format-${button.format}`}
                  title={button.title}
                  aria-label={button.title}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => handleFormat(button.format)}
                >
                  {button.label}
                </button>
              ))}
            </div>
            <textarea
              ref={textareaRef}
              className="editor short-editor notes-editor-area"
              value={content}
              onChange={(event) => setContent(event.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder={'Not içeriği…\n- [ ] yapılacak iş\n**kalın**, *italik*, # başlık'}
              aria-label="Not içeriği"
            />
            <div className="notes-composer-options">
              <div className="notes-color-row" role="radiogroup" aria-label="Renk etiketi">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!colorHex}
                  className={!colorHex ? 'notes-color-swatch none active' : 'notes-color-swatch none'}
                  onClick={() => setColor(undefined)}
                  title="Renk yok"
                  aria-label="Renk yok"
                />
                {NOTE_COLORS.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    role="radio"
                    aria-checked={color === entry.id}
                    className={color === entry.id ? 'notes-color-swatch active' : 'notes-color-swatch'}
                    style={{ '--swatch': entry.hex } as CSSProperties}
                    onClick={() => setColor(entry.id)}
                    title={entry.label}
                    aria-label={`Renk: ${entry.label}`}
                  />
                ))}
              </div>
              <label className={isPinnedDraft ? 'notes-pin-toggle active' : 'notes-pin-toggle'}>
                <input type="checkbox" checked={isPinnedDraft} onChange={(event) => setIsPinnedDraft(event.target.checked)} />
                <span className="notes-pin-icon"><ToolIcon name="pin" className="tool-icon" /></span>
                <span>{mode.kind === 'edit' ? 'Sabit tut' : 'Sabitle'}</span>
              </label>
            </div>
            <div className="card-actions notes-composer-actions">
              <button className="primary-btn" onClick={submit} disabled={!canSubmit}>{mode.kind === 'edit' ? 'Kaydet' : 'Not Ekle'}</button>
              {mode.kind === 'edit' ? (
                <button className="secondary-btn" onClick={cancelEdit}>Vazgeç</button>
              ) : null}
              <span className="notes-composer-hint muted">Ctrl+Enter ile kaydet</span>
            </div>
          </div>
          <div className="notes-editor-preview" aria-label="Önizleme">
            <span className="sidebar-section-label">Önizleme</span>
            {isPinnedDraft ? <div className="note-pin-badge"><ToolIcon name="pin" className="tool-icon" /> <span>Sabit</span></div> : null}
            <strong>{title.trim() || (content.trim() ? '' : 'Başlıksız not')}</strong>
            <NoteMarkdown
              content={content}
              emptyText="Not içeriği burada görünecek."
              onToggleTask={(line) => setContent((prev) => toggleTaskLine(prev, line))}
            />
          </div>
        </div>
      </div>

      <div className="card notes-list-card">
        <div className="notes-list-head">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="notes" className="tool-icon" /></span><span>Notlar</span></h3>
          <div className="notes-export-actions">
            <button type="button" className="secondary-btn notes-small-btn" onClick={() => exportAll('md')} title="Tüm notları Markdown (.md) olarak indir">Dışa aktar .md</button>
            <button type="button" className="secondary-btn notes-small-btn" onClick={() => exportAll('txt')} title="Tüm notları düz metin (.txt) olarak indir">.txt</button>
          </div>
        </div>
        <div className="notes-list-toolbar">
          <input className="text-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Notlarda ara..." aria-label="Notlarda ara" />
          <select className="text-input notes-sort-select" value={sortMode} onChange={(event) => setSortMode(event.target.value as NoteSortMode)} aria-label="Sıralama">
            {NOTE_SORT_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </div>
        {query ? <p className="muted notes-result-count">{filtered.length} / {notes.length} not gösteriliyor</p> : null}
        <div className="notes-list-grid">
          {filtered.map((note) => {
            const long = isLongNote(note.content);
            const expanded = expandedIds.has(note.id);
            const isEditing = editingId === note.id;
            const stats = getTaskStats(note.content);
            const hex = getNoteColorHex(note.color);
            const className = ['notes-card', note.isPinned ? 'pinned' : '', isEditing ? 'active-edit' : '', hex ? 'has-color' : ''].filter(Boolean).join(' ');
            return (
              <article key={note.id} className={className} style={hex ? ({ '--note-color': hex } as CSSProperties) : undefined}>
                <header className="notes-card-head">
                  <div className="notes-card-title">
                    {note.title ? <strong>{note.title}</strong> : null}
                  </div>
                  <div className="notes-card-badges">
                    {stats.total ? <span className={stats.done === stats.total ? 'notes-task-chip done' : 'notes-task-chip'}>☑ {stats.done}/{stats.total}</span> : null}
                    {note.isPinned ? <span className="note-pin-badge"><ToolIcon name="pin" className="tool-icon" /> <span>Sabit</span></span> : null}
                  </div>
                </header>
                {note.content.trim() ? (
                  <NoteMarkdown
                    content={note.content}
                    className={long && !expanded ? 'clamped' : undefined}
                    onToggleTask={isEditing ? undefined : (line) => toggleTaskInNote(note.id, line)}
                  />
                ) : null}
                {long ? (
                  <button type="button" className="link-btn note-expand-btn" onClick={() => toggleExpanded(note.id)} aria-expanded={expanded}>
                    {expanded ? 'Daha az göster' : 'Devamını göster'}
                  </button>
                ) : null}
                <footer className="notes-card-foot">
                  <span className="notes-card-date" title={`Oluşturma: ${formatNoteDate(note.createdAt)}${note.updatedAt ? ` · Düzenleme: ${formatNoteDate(note.updatedAt)}` : ''}`}>
                    {note.updatedAt ? 'Düzenlendi ' : ''}{formatRelativeTime(getNoteActivityAt(note))}
                  </span>
                  <div className="notes-card-actions">
                    <button type="button" className="notes-action-btn" onClick={() => togglePin(note.id)} aria-pressed={Boolean(note.isPinned)}>
                      {note.isPinned ? 'Sabiti kaldır' : 'Sabitle'}
                    </button>
                    <button type="button" className="notes-action-btn" onClick={() => editNote(note)}>{isEditing ? 'Düzenleniyor' : 'Düzenle'}</button>
                    <button type="button" className="notes-action-btn" onClick={() => void copyNote(note)}>Kopyala</button>
                    <button type="button" className="notes-action-btn danger" onClick={() => moveToTrash(note.id)}>Sil</button>
                  </div>
                </footer>
              </article>
            );
          })}
          {filtered.length === 0 ? (
            <div className="empty-state compact">{query ? 'Aramana uyan not bulunamadı.' : 'Henüz not yok. İlk notunu yukarıdan ekleyebilirsin.'}</div>
          ) : null}
        </div>
      </div>

      <div className="card notes-trash-card">
        <div className="notes-trash-head">
          <div className="card-title-row" style={{ margin: 0 }}>
            <span className="card-title-icon"><ToolIcon name="trash" className="tool-icon" /></span>
            <span>Çöp Kutusu{trash.length > 0 ? ` (${trash.length})` : ''}</span>
          </div>
          <button className="secondary-btn notes-small-btn" onClick={() => setTrashOpen((prev) => !prev)} aria-expanded={trashOpen}>
            {trashOpen ? 'Kapat' : 'Aç'}
          </button>
        </div>
        <p className="muted notes-trash-hint">Silinen notlar 30 gün burada kalır; geri yüklenen not eski yerine ve sabit durumuyla döner.</p>

        {trashOpen ? (
          <>
            <div className="list-wrap">
              {trash.length === 0 ? <p className="muted">Çöp kutusu boş.</p> : trash.map((item) => (
                <div key={item.id} className="list-item note-trash-item">
                  <div className="note-card-body">
                    <strong>{getNoteDisplayTitle(item.note)}</strong>
                    <div className="muted">Silinme: {formatNoteDate(item.deletedAt)}</div>
                    {item.note.content ? <div className="note-card-content clamped">{item.note.content}</div> : null}
                  </div>
                  <div className="row wrap">
                    <button className="secondary-btn" onClick={() => restoreNote(item.id)}>Geri Yükle</button>
                    <button className="danger-btn" onClick={() => setConfirmState({ kind: 'one', trashId: item.id })}>
                      Kalıcı Sil
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {trash.length > 0 ? (
              <button className="danger-btn full" onClick={() => setConfirmState({ kind: 'all' })}>
                Çöp Kutusunu Boşalt
              </button>
            ) : null}
          </>
        ) : null}
      </div>

      <Modal
        open={confirmState !== null}
        title={
          confirmState?.kind === 'all'
            ? 'Çöp kutusunu boşalt'
            : confirmState?.kind === 'discard'
              ? 'Değişiklikler atılsın mı?'
              : confirmState?.kind === 'switch'
                ? 'Kaydedilmemiş düzenleme'
                : 'Notu kalıcı olarak sil'
        }
        onClose={() => setConfirmState(null)}
        actions={
          confirmState?.kind === 'switch' ? (
            <>
              <button type="button" className="secondary-btn" onClick={() => setConfirmState(null)}>Vazgeç</button>
              <button type="button" className="danger-btn" onClick={() => resolveSwitch(false)}>Düzenlemeyi At</button>
              <button type="button" className="primary-btn" onClick={() => resolveSwitch(true)}>Benimkini Kaydet</button>
            </>
          ) : (
            <>
              <button type="button" className="secondary-btn" onClick={() => setConfirmState(null)}>Vazgeç</button>
              <button type="button" className="danger-btn" onClick={confirmAction}>
                {confirmState?.kind === 'discard' ? 'Değişiklikleri At' : 'Kalıcı Olarak Sil'}
              </button>
            </>
          )
        }
      >
        <p className="muted">
          {confirmState?.kind === 'all'
            ? `Çöp kutusundaki ${trash.length} not kalıcı olarak silinecek. Bu işlem geri alınamaz.`
            : confirmState?.kind === 'discard'
              ? 'Bu notta kaydedilmemiş değişiklikler var. Atarsan not son kaydedilen haliyle kalır.'
              : confirmState?.kind === 'switch'
                ? editingNote
                  ? 'Düzenlediğin not sen düzenlerken başka bir yerde değişti. Kaydedersen buradaki metin diğer değişikliklerin üzerine yazılır; atarsan not diğer yerdeki haliyle kalır.'
                  : 'Düzenlediğin not başka bir yerde silinmiş. Kaydedersen düzenlemen not olarak yeniden eklenir; atarsan düzenleme kaybolur.'
                : 'Bu not kalıcı olarak silinecek. Bu işlem geri alınamaz.'}
        </p>
      </Modal>
    </section>
  );
}
