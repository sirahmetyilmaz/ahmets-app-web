import React, { useEffect, useRef, useState } from 'react';

import {
  NOTES_ARRAY_KEY,
  NOTES_DRAFT_KEY,
  NOTES_TRASH_KEY,
  NOTES_TRASH_RETENTION_MS,
  ToolIcon,
  loadJson,
  loadNoteDraft,
  normalizeNote,
  saveJson,
} from '../app/shared';
import type { DeletedNoteItem, NoteItem } from '../app/shared';

export function NotDefteriPage() {
  const [notes, setNotes] = useState<NoteItem[]>(() => loadJson<Partial<NoteItem>[]>(NOTES_ARRAY_KEY, []).map(normalizeNote));
  const [trash, setTrash] = useState<DeletedNoteItem[]>(() => loadJson<DeletedNoteItem[]>(NOTES_TRASH_KEY, []));
  const [trashOpen, setTrashOpen] = useState(false);
  const [title, setTitle] = useState(() => loadNoteDraft()?.title || '');
  const [content, setContent] = useState(() => loadNoteDraft()?.content || '');
  const [isPinnedDraft, setIsPinnedDraft] = useState(() => loadNoteDraft()?.isPinned || false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const composerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    saveJson(NOTES_ARRAY_KEY, notes);
  }, [notes]);

  useEffect(() => {
    saveJson(NOTES_TRASH_KEY, trash);
  }, [trash]);

  useEffect(() => {
    if (editingId) {
      localStorage.removeItem(NOTES_DRAFT_KEY);
      return;
    }
    if (!title.trim() && !content.trim() && !isPinnedDraft) {
      localStorage.removeItem(NOTES_DRAFT_KEY);
      return;
    }
    saveJson(NOTES_DRAFT_KEY, { title, content, isPinned: isPinnedDraft });
  }, [title, content, isPinnedDraft, editingId]);

  useEffect(() => {
    const now = Date.now();
    setTrash((prev) => prev.filter((item) => item.deletedAt + NOTES_TRASH_RETENTION_MS > now));
  }, []);

  const submit = () => {
    const body = content.trim();
    if (!body) return;
    if (editingId) {
      setNotes((prev) => prev.map((note) => (note.id === editingId ? { ...note, title: title.trim() || undefined, content: body, isPinned: isPinnedDraft } : note)));
      setEditingId(null);
    } else {
      const item: NoteItem = {
        id: `${Date.now()}`,
        title: title.trim() || undefined,
        content: body,
        createdAt: Date.now(),
        isPinned: isPinnedDraft,
      };
      setNotes((prev) => [item, ...prev]);
    }
    setTitle('');
    setContent('');
    setIsPinnedDraft(false);
    localStorage.removeItem(NOTES_DRAFT_KEY);
  };

  const editNote = (note: NoteItem) => {
    setEditingId(note.id);
    setTitle(note.title || '');
    setContent(note.content);
    setIsPinnedDraft(Boolean(note.isPinned));
    composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const moveToTrash = (id: string) => {
    const target = notes.find((note) => note.id === id);
    if (!target) return;
    setTrash((currentTrash) => [{ id: `trash-${target.id}-${Date.now()}`, note: normalizeNote(target), deletedAt: Date.now() }, ...currentTrash]);
    setNotes((prev) => prev.filter((note) => note.id !== id));
  };

  const restoreNote = (trashId: string) => {
    const target = trash.find((item) => item.id === trashId);
    if (!target) return;
    setNotes((prev) => [normalizeNote({ ...target.note, id: `${Date.now()}` }), ...prev]);
    setTrash((prev) => prev.filter((item) => item.id !== trashId));
  };

  const filtered = notes
    .filter((item) => {
      const query = search.trim().toLocaleLowerCase('tr-TR');
      if (!query) return true;
      return (item.title || '').toLocaleLowerCase('tr-TR').includes(query) || item.content.toLocaleLowerCase('tr-TR').includes(query);
    })
    .sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      return b.createdAt - a.createdAt;
    });

  const pinnedNotesCount = notes.filter((item) => item.isPinned).length;
  const editingNote = editingId ? notes.find((item) => item.id === editingId) || null : null;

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

      <div className="card notes-composer-card" ref={composerRef}>
        <div className="notes-composer-head">
          <div>
            <span className={editingId ? 'notes-mode-badge editing' : 'notes-mode-badge'}>{editingId ? 'Düzenleme modu' : 'Yeni not'}</span>
            <h3>{editingId ? (editingNote?.title || 'Başlıksız not') : 'Yeni not oluştur'}</h3>
            <p className="muted">
              {editingId
                ? 'Seçtiğin not doğrudan aşağıdaki editörde güncellenir.'
                : 'Hızlı not eklemek için başlık ve içerik alanını doldur. Yazdıkların taslak olarak korunur.'}
            </p>
          </div>
          {editingId ? <div className="notes-edit-meta">{editingNote ? new Date(editingNote.createdAt).toLocaleString('tr-TR') : ''}</div> : null}
        </div>
        <div className="notes-editor-grid">
          <div className="notes-editor-fields">
            <input className="text-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Başlık (opsiyonel)" />
            <textarea className="editor short-editor notes-editor-area" value={content} onChange={(event) => setContent(event.target.value)} placeholder="Not içeriği" />
            <label className={isPinnedDraft ? 'notes-pin-toggle active' : 'notes-pin-toggle'}>
              <input type="checkbox" checked={isPinnedDraft} onChange={(event) => setIsPinnedDraft(event.target.checked)} />
              <span className="notes-pin-icon"><ToolIcon name="pin" className="tool-icon" /></span>
              <span>{editingId ? 'Bu notu sabit tut' : 'Oluştururken sabitle'}</span>
            </label>
            <div className="card-actions">
              <button className="primary-btn" onClick={submit}>{editingId ? 'Notu Güncelle' : 'Not Ekle'}</button>
              {editingId ? (
                <button className="secondary-btn" onClick={() => { setEditingId(null); setTitle(''); setContent(''); setIsPinnedDraft(false); }}>
                  Düzenlemeyi İptal Et
                </button>
              ) : null}
            </div>
          </div>
          <div className="notes-editor-preview">
            <span className="sidebar-section-label">Canlı önizleme</span>
            {isPinnedDraft ? <div className="note-pin-badge"><ToolIcon name="pin" className="tool-icon" /> <span>Sabitlenecek</span></div> : null}
            <strong>{title.trim() || 'Başlıksız Not'}</strong>
            <p>{content.trim() || 'Not içeriği burada görünecek.'}</p>
          </div>
        </div>
      </div>

      <div className="two-col">
        <div className="card notes-list-card">
          <h3 className="card-title-row"><span className="card-title-icon"><ToolIcon name="notes" className="tool-icon" /></span><span>Notlar</span></h3>
          <input className="text-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Notlarda ara..." />
          <div className="list-wrap">
            {filtered.map((note) => (
              <div key={note.id} className={note.isPinned ? `list-item vertical note-card pinned${editingId === note.id ? ' active-edit' : ''}` : `list-item vertical note-card${editingId === note.id ? ' active-edit' : ''}`}>
                <div>
                  <div className="note-card-head">
                    <strong>{note.title || 'Başlıksız Not'}</strong>
                    {note.isPinned ? <span className="note-pin-badge"><ToolIcon name="pin" className="tool-icon" /> <span>Sabit</span></span> : null}
                  </div>
                  <div className="muted">{new Date(note.createdAt).toLocaleString('tr-TR')}</div>
                  <div>{note.content}</div>
                </div>
                <div className="row">
                  <button className="secondary-btn" onClick={() => setNotes((prev) => prev.map((item) => item.id === note.id ? { ...item, isPinned: !item.isPinned } : item))}>
                    {note.isPinned ? 'Sabiti Kaldır' : 'Sabitle'}
                  </button>
                  <button className="secondary-btn" onClick={() => editNote(note)}>Düzenle</button>
                  <button className="danger-btn" onClick={() => moveToTrash(note.id)}>Sil</button>
                </div>
              </div>
            ))}
            {filtered.length === 0 ? <div className="empty-state compact">Aramana uyan not bulunamadı.</div> : null}
          </div>
        </div>

        <div className="card notes-trash-card">
          <div className="card-title-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="card-title-row" style={{ margin: 0 }}>
              <span className="card-title-icon"><ToolIcon name="trash" className="tool-icon" /></span>
              <span>Çöp Kutusu</span>
            </div>
            <button className="secondary-btn" onClick={() => setTrashOpen((prev) => !prev)}>
              {trashOpen ? 'Kapat' : `Aç${trash.length > 0 ? ` (${trash.length})` : ''}`}
            </button>
          </div>

          {trashOpen ? (
            <>
              <div className="list-wrap">
                {trash.length === 0 ? <p className="muted">Çöp kutusu boş.</p> : trash.map((item) => (
                  <div key={item.id} className="list-item note-trash-item">
                    <div>
                      <strong>{item.note.title || 'Başlıksız Not'}</strong>
                      <div className="muted">{new Date(item.deletedAt).toLocaleString('tr-TR')}</div>
                      <div>{item.note.content}</div>
                    </div>
                    <div className="row">
                      <button className="secondary-btn" onClick={() => restoreNote(item.id)}>Geri Yükle</button>
                      <button
                        className="danger-btn"
                        onClick={() => {
                          if (!window.confirm('Bu notu kalıcı olarak silmek istediğinize emin misiniz?')) return;
                          setTrash((prev) => prev.filter((trashItem) => trashItem.id !== item.id));
                        }}
                      >
                        Kalıcı Sil
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              {trash.length > 0 ? (
                <button
                  className="danger-btn full"
                  onClick={() => {
                    if (!window.confirm('Çöp kutusundaki tüm notları kalıcı olarak silmek istediğinize emin misiniz?')) return;
                    setTrash([]);
                  }}
                >
                  Çöp Kutusunu Boşalt
                </button>
              ) : null}
            </>
          ) : (
            <p className="muted">Çöp kutusu gizli. İstersen açıp içeriğini görebilirsin.</p>
          )}
        </div>
      </div>
    </section>
  );
}
