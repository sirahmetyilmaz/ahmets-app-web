import type { NoteItem } from '../../app/shared';
import { toPlainPreview } from './noteMarkdown';

/** Optional fields notes may carry (older notes / other clients may not have them). Unknown fields are kept as-is. */
export type NoteWithMeta = NoteItem & { updatedAt?: number; color?: string };

/** Same ids and order as the mobile app (components/screens/notes/noteUtils.ts). */
export const NOTE_COLORS = [
  { id: 'red', label: 'Kırmızı', hex: '#f87171' },
  { id: 'orange', label: 'Turuncu', hex: '#fb923c' },
  { id: 'yellow', label: 'Sarı', hex: '#facc15' },
  { id: 'green', label: 'Yeşil', hex: '#4ade80' },
  { id: 'blue', label: 'Mavi', hex: '#60a5fa' },
  { id: 'purple', label: 'Mor', hex: '#c084fc' },
] as const;

export const getNoteColorHex = (color: unknown) =>
  typeof color === 'string' ? NOTE_COLORS.find((entry) => entry.id === color)?.hex : undefined;

export type NoteSortMode = 'updated' | 'created' | 'title';

export const NOTE_SORT_OPTIONS: { id: NoteSortMode; label: string }[] = [
  { id: 'updated', label: 'Son düzenlenen' },
  { id: 'created', label: 'Oluşturma tarihi' },
  { id: 'title', label: 'Başlık (A-Z)' },
];

// Device-local UI keys (not in SYNC_STORAGE_KEYS, so they never sync).
export const NOTES_SORT_LOCAL_KEY = '@NotDefteriLocal:sort';
export const NOTES_EDIT_BUFFER_LOCAL_KEY = '@NotDefteriLocal:editBuffer';

export const getNoteActivityAt = (note: NoteWithMeta) =>
  typeof note.updatedAt === 'number' && Number.isFinite(note.updatedAt) ? Math.max(note.updatedAt, note.createdAt) : note.createdAt;

export const sortNotes = (notes: NoteWithMeta[], mode: NoteSortMode) =>
  [...notes].sort((a, b) => {
    if (a.isPinned && !b.isPinned) return -1;
    if (!a.isPinned && b.isPinned) return 1;
    if (mode === 'title') {
      const byTitle = (a.title || a.content || '').localeCompare(b.title || b.content || '', 'tr', { sensitivity: 'base' });
      if (byTitle !== 0) return byTitle;
      return b.createdAt - a.createdAt;
    }
    if (mode === 'updated') return getNoteActivityAt(b) - getNoteActivityAt(a);
    return b.createdAt - a.createdAt;
  });

export const getNoteDisplayTitle = (note: Pick<NoteItem, 'title' | 'content'>) => {
  if (note.title?.trim()) return note.title.trim();
  return 'Başlıksız not';
};

const formatDate = (timestamp: number) => new Date(timestamp).toLocaleString('tr-TR', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

/** "az önce", "5 dk önce", "dün 14:30", or a full date. */
export const formatRelativeTime = (timestamp: number, now = Date.now()) => {
  const diff = now - timestamp;
  if (diff < 0) return formatDate(timestamp);
  if (diff < 60_000) return 'az önce';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} dk önce`;
  const date = new Date(timestamp);
  const today = new Date(now);
  const time = date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (date.toDateString() === today.toDateString()) return `bugün ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `dün ${time}`;
  return formatDate(timestamp);
};

export const formatNoteDate = formatDate;

export const buildNotesExport = (notes: NoteWithMeta[], format: 'md' | 'txt') => {
  const ordered = sortNotes(notes, 'updated');
  const exportedAt = formatDate(Date.now());
  const meta = (note: NoteWithMeta) => [
    note.isPinned ? 'Sabit' : null,
    `Oluşturma: ${formatDate(note.createdAt)}`,
    note.updatedAt ? `Düzenleme: ${formatDate(note.updatedAt)}` : null,
  ].filter(Boolean).join(' · ');

  if (format === 'md') {
    const header = `# Notlarım\n\n_${ordered.length} not · Dışa aktarma: ${exportedAt}_\n`;
    const body = ordered.map((note) => `## ${getNoteDisplayTitle(note)}\n\n_${meta(note)}_\n\n${note.content.trim()}\n`).join('\n---\n\n');
    return `${header}\n---\n\n${body}`;
  }
  const header = `NOTLARIM\n${ordered.length} not · Dışa aktarma: ${exportedAt}\n`;
  const body = ordered.map((note) => {
    const title = getNoteDisplayTitle(note);
    return `${title}\n${'='.repeat(Math.min(60, Math.max(3, title.length)))}\n${meta(note)}\n\n${toPlainPreview(note.content)}\n`;
  }).join(`\n${'-'.repeat(40)}\n\n`);
  return `${header}\n${'-'.repeat(40)}\n\n${body}`;
};

export const buildSingleNoteText = (note: Pick<NoteItem, 'title' | 'content'>) => {
  const title = note.title?.trim();
  const content = note.content.trim();
  return title ? (content ? `${title}\n\n${content}` : title) : content;
};

export const getExportFileName = (extension: string) => {
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return `notlar-${stamp}.${extension}`;
};
