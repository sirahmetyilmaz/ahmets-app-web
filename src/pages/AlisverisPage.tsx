import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react';
import { copyText, loadJson } from '../app/shared';
import { isStoredArrayUnreadable, mutateStoredArray, usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { Field, FinanceCard, Note } from './finance/FinanceUi';
import {
  MAX_LIST_NAME_LENGTH,
  MAX_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  SHOPPING_GROUPS,
  SHOPPING_KEY,
  SHOPPING_UNITS,
  addEntriesToList,
  buildShareText,
  countPending,
  createShoppingList,
  detectShoppingGroup,
  formatAmount,
  formatQuantity,
  groupShoppingItems,
  isShoppingGroupId,
  normalizeShoppingLists,
  normalizeUnit,
  parseEntryLines,
  parseEntryText,
  parseQuantity,
  shoppingGroupLabel,
  uniqueListName,
  type ShoppingItem,
  type ShoppingList,
} from './kitchen/shoppingCore';

// '@Shopping:lists' (synced, own account only) = ShoppingList[] — see kitchen/shoppingCore.ts.

const loadLists = () => normalizeShoppingLists(loadJson<unknown>(SHOPPING_KEY, []));
const isListsUnreadable = () => isStoredArrayUnreadable(SHOPPING_KEY);

const PRESET_NAMES = ['Market', 'Pazar', 'Ev'];

export function AlisverisPage() {
  const { showToast } = useToast();
  const [unreadable, setUnreadable] = useState(isListsUnreadable);
  const [lists, setLists] = useState<ShoppingList[]>(loadLists);
  const [activeId, setActiveId] = useState<string | null>(() => lists[0]?.id ?? null);
  const [nameDialog, setNameDialog] = useState<{ list: ShoppingList | null } | null>(null);
  const [itemDialog, setItemDialog] = useState<ShoppingItem | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ShoppingList | null>(null);
  const [draft, setDraft] = useState('');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Only user changes are written (opening the page never writes) and never over unreadable data.
  const markSaved = usePersistOnChange(SHOPPING_KEY, lists, unreadable);

  useStorageRestoreListener([SHOPPING_KEY], () => {
    const next = loadLists();
    markSaved(next);
    setUnreadable(isListsUnreadable());
    setLists(next);
  });

  const active = lists.find((list) => list.id === activeId) || lists[0] || null;

  /** Live state while mounted; a late "Geri al" whose page is gone edits storage instead. */
  const applyUpdate = (producer: (current: ShoppingList[]) => ShoppingList[]) => {
    if (mountedRef.current) {
      setLists(producer);
      return;
    }
    const ok = mutateStoredArray<unknown>(SHOPPING_KEY, (stored) => producer(normalizeShoppingLists(stored)));
    if (!ok) {
      showToast({ message: 'Kayıtlı alışveriş listeleri okunamadı; geri alınamadı.', tone: 'error' });
      return;
    }
    notifyStorageRestored(SHOPPING_KEY);
  };

  const updateList = (id: string, producer: (list: ShoppingList) => ShoppingList) => {
    setLists((current) => current.map((list) => (list.id === id ? producer(list) : list)));
  };

  const createList = (name: string) => {
    const list = createShoppingList(uniqueListName(lists, name));
    setLists((current) => [...current, list]);
    setActiveId(list.id);
    return list;
  };

  const addFromText = (text: string) => {
    if (!active || unreadable) return false;
    const entries = text.includes('\n') ? parseEntryLines(text) : [parseEntryText(text)].filter((entry) => entry !== null);
    if (!entries.length) return false;
    const result = addEntriesToList(active, entries);
    updateList(active.id, () => result.list);
    if (entries.length === 1) {
      const name = result.names[0];
      showToast({ message: result.merged ? `${name} listede vardı; miktar güncellendi.` : `${name} eklendi.`, tone: 'success', durationMs: 1800 });
    } else {
      showToast({ message: `${result.added} ürün eklendi${result.merged ? `, ${result.merged} ürün birleştirildi` : ''}.`, tone: 'success' });
    }
    return true;
  };

  const submitDraft = () => {
    if (!draft.trim()) return;
    if (addFromText(draft)) setDraft('');
    else showToast({ message: 'Ürün adı okunamadı.', tone: 'error' });
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData('text');
    if (!text.includes('\n')) return;
    event.preventDefault();
    addFromText(`${draft}\n${text}`);
    setDraft('');
  };

  const toggleItem = (listId: string, itemId: string) => {
    updateList(listId, (list) => ({ ...list, items: list.items.map((item) => (item.id === itemId ? { ...item, checked: !item.checked } : item)), updatedAt: Date.now() }));
  };

  const removeItems = (listId: string, ids: Set<string>, message: string) => {
    const list = lists.find((entry) => entry.id === listId);
    if (!list) return;
    const removed = list.items.map((item, index) => ({ item, index })).filter(({ item }) => ids.has(item.id));
    if (!removed.length) return;
    updateList(listId, (current) => ({ ...current, items: current.items.filter((item) => !ids.has(item.id)), updatedAt: Date.now() }));
    showToast({
      message,
      action: {
        label: 'Geri al',
        onAction: () =>
          applyUpdate((current) =>
            current.map((entry) => {
              if (entry.id !== listId) return entry;
              const existing = new Set(entry.items.map((item) => item.id));
              const items = [...entry.items];
              removed.forEach(({ item, index }) => {
                if (!existing.has(item.id)) items.splice(Math.min(index, items.length), 0, item);
              });
              return { ...entry, items };
            }),
          ),
      },
    });
  };

  const deleteList = (list: ShoppingList) => {
    const index = lists.findIndex((entry) => entry.id === list.id);
    if (index < 0) return;
    const removed = lists[index];
    setLists((current) => current.filter((entry) => entry.id !== list.id));
    if (active?.id === list.id) setActiveId(lists.find((entry) => entry.id !== list.id)?.id ?? null);
    showToast({
      message: `“${removed.name}” listesi silindi.`,
      action: {
        label: 'Geri al',
        onAction: () => {
          applyUpdate((current) => (current.some((entry) => entry.id === removed.id) ? current : [...current.slice(0, index), removed, ...current.slice(index)]));
          if (mountedRef.current) setActiveId(removed.id);
        },
      },
    });
  };

  const copyList = async (list: ShoppingList) => {
    if (!countPending(list)) {
      showToast({ message: 'Listede alınacak ürün yok.', tone: 'info' });
      return;
    }
    try {
      await copyText(buildShareText(list));
      showToast({ message: 'Liste panoya kopyalandı; WhatsApp’a yapıştırabilirsin.', tone: 'success' });
    } catch {
      showToast({ message: 'Panoya kopyalanamadı. Tarayıcı izin vermedi.', tone: 'error' });
    }
  };

  const pending = useMemo(() => (active ? active.items.filter((item) => !item.checked) : []), [active]);
  const done = useMemo(() => (active ? active.items.filter((item) => item.checked) : []), [active]);
  const groups = useMemo(() => groupShoppingItems(pending), [pending]);

  return (
    <section className="finance-page kitchen-page">
      {unreadable ? (
        <Note tone="bad">Kayıtlı alışveriş listeleri okunamadı. Verini korumak için bu sayfadaki değişiklikler kaydedilmiyor; senkronu bekle ya da Yedekler sayfasından geri yükle.</Note>
      ) : null}

      <FinanceCard
        title="Listelerim"
        icon="cart"
        actions={<button type="button" className="primary-btn home-btn slim" onClick={() => setNameDialog({ list: null })} disabled={unreadable}>+ Yeni liste</button>}
      >
        {lists.length === 0 ? (
          <div className="home-empty-state">
            <strong>Henüz listen yok</strong>
            <span>Market, pazar ya da ev için ayrı listeler tut; ürünleri “2 kg domates” gibi yazıp Enter’a bas, bitince listeyi panoya kopyalayıp WhatsApp’tan gönder.</span>
            <div className="home-pill-row">
              {PRESET_NAMES.map((name) => (
                <button key={name} type="button" className="home-pill" onClick={() => createList(name)} disabled={unreadable}>+ {name}</button>
              ))}
            </div>
          </div>
        ) : (
          <div className="home-pill-row" role="tablist" aria-label="Alışveriş listeleri">
            {lists.map((list) => {
              const count = countPending(list);
              const selected = list.id === active?.id;
              return (
                <button key={list.id} type="button" role="tab" aria-selected={selected} className={`home-pill kitchen-list-pill${selected ? ' active' : ''}`} onClick={() => setActiveId(list.id)}>
                  <span className="kitchen-pill-text">{list.name}</span>
                  {count ? <span className="home-filter-count">{count}</span> : null}
                </button>
              );
            })}
          </div>
        )}
      </FinanceCard>

      {active ? (
        <FinanceCard
          title={active.name}
          icon="check"
          actions={(
            <button type="button" className="primary-btn home-btn slim" onClick={() => void copyList(active)}>
              Panoya kopyala
            </button>
          )}
        >
          <form
            className="kitchen-add-row"
            onSubmit={(event) => {
              event.preventDefault();
              submitDraft();
            }}
          >
            <input
              className="text-input home-input"
              value={draft}
              maxLength={300}
              onChange={(event) => setDraft(event.target.value)}
              onPaste={onPaste}
              placeholder="Örn: 2 kg domates"
              aria-label={`${active.name} listesine ürün ekle`}
              disabled={unreadable}
              enterKeyHint="done"
            />
            <button type="submit" className="primary-btn home-btn" disabled={unreadable || !draft.trim()}>Ekle</button>
          </form>
          <p className="finance-muted">Miktarı başa ya da sona yazabilirsin (“1,5 lt süt”, “limon 3”). Not için parantez: “ekmek (tam buğday)”. Birden çok satırı yapıştırırsan hepsi eklenir.</p>

          {pending.length === 0 ? (
            <p className="home-empty-line">{active.items.length ? 'Hepsi alındı.' : 'Liste boş. Yukarıdan ürün ekle.'}</p>
          ) : (
            <div className="kitchen-groups">
              {groups.map((group) => (
                <div key={group.group} className="kitchen-group">
                  <h3 className="kitchen-group-title">{shoppingGroupLabel(group.group)}</h3>
                  <ul className="kitchen-items">
                    {group.items.map((item) => (
                      <ShoppingRow
                        key={item.id}
                        item={item}
                        disabled={unreadable}
                        onToggle={() => toggleItem(active.id, item.id)}
                        onEdit={() => setItemDialog(item)}
                        onDelete={() => removeItems(active.id, new Set([item.id]), `${item.name} silindi.`)}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {done.length ? (
            <div className="kitchen-group kitchen-done">
              <div className="kitchen-done-head">
                <h3 className="kitchen-group-title">Alındı ({done.length})</h3>
                <button type="button" className="home-text-btn" disabled={unreadable} onClick={() => removeItems(active.id, new Set(done.map((item) => item.id)), `${done.length} işaretli ürün temizlendi.`)}>
                  İşaretlileri temizle
                </button>
              </div>
              <ul className="kitchen-items">
                {done.map((item) => (
                  <ShoppingRow
                    key={item.id}
                    item={item}
                    disabled={unreadable}
                    onToggle={() => toggleItem(active.id, item.id)}
                    onEdit={() => setItemDialog(item)}
                    onDelete={() => removeItems(active.id, new Set([item.id]), `${item.name} silindi.`)}
                  />
                ))}
              </ul>
            </div>
          ) : null}

          <div className="kitchen-list-actions">
            <button type="button" className="home-text-btn" onClick={() => setNameDialog({ list: active })} disabled={unreadable}>Listeyi yeniden adlandır</button>
            <button
              type="button"
              className="home-text-btn danger-text"
              disabled={unreadable}
              onClick={() => (active.items.length ? setConfirmDelete(active) : deleteList(active))}
            >
              Listeyi sil
            </button>
          </div>
        </FinanceCard>
      ) : null}

      <p className="finance-disclaimer">Listeler yalnızca senin hesabında saklanır; paylaşmak için “Panoya kopyala” ile metni istediğin yere yapıştır.</p>

      <Modal
        open={confirmDelete !== null}
        title="Liste silinsin mi?"
        onClose={() => setConfirmDelete(null)}
        actions={(
          <>
            <button type="button" className="secondary-btn home-btn" onClick={() => setConfirmDelete(null)}>Vazgeç</button>
            <button
              type="button"
              className="danger-btn home-btn"
              onClick={() => {
                if (confirmDelete) deleteList(confirmDelete);
                setConfirmDelete(null);
              }}
            >
              Sil
            </button>
          </>
        )}
      >
        <p>“{confirmDelete?.name}” listesi ve içindeki {confirmDelete?.items.length} ürün silinecek. Hemen ardından “Geri al” ile geri alabilirsin.</p>
      </Modal>

      {nameDialog ? (
        <ListNameDialog
          initial={nameDialog.list}
          onClose={() => setNameDialog(null)}
          onSave={(name) => {
            if (nameDialog.list) {
              const id = nameDialog.list.id;
              updateList(id, (list) => ({ ...list, name, updatedAt: Date.now() }));
              showToast({ message: 'Liste adı güncellendi.', tone: 'success' });
            } else {
              const list = createList(name);
              showToast({ message: `“${list.name}” listesi oluşturuldu.`, tone: 'success' });
            }
            setNameDialog(null);
          }}
        />
      ) : null}

      {itemDialog && active ? (
        <ItemDialog
          item={itemDialog}
          onClose={() => setItemDialog(null)}
          onSave={(item) => {
            updateList(active.id, (list) => ({ ...list, items: list.items.map((entry) => (entry.id === item.id ? item : entry)), updatedAt: Date.now() }));
            setItemDialog(null);
            showToast({ message: 'Ürün güncellendi.', tone: 'success' });
          }}
        />
      ) : null}
    </section>
  );
}

function ShoppingRow({ item, disabled, onToggle, onEdit, onDelete }: { item: ShoppingItem; disabled: boolean; onToggle: () => void; onEdit: () => void; onDelete: () => void }) {
  const amount = formatAmount(item);
  return (
    <li className={`kitchen-item${item.checked ? ' checked' : ''}`}>
      <label className="kitchen-check">
        <input type="checkbox" checked={item.checked} onChange={onToggle} disabled={disabled} />
        <span className="kitchen-item-text">
          {amount ? <strong className="kitchen-amount">{amount}</strong> : null} <span>{item.name}</span>
          {item.note ? <small>{item.note}</small> : null}
        </span>
      </label>
      <div className="kitchen-item-actions">
        <button type="button" className="home-text-btn" onClick={onEdit} disabled={disabled} aria-label={`${item.name} düzenle`}>Düzenle</button>
        <button type="button" className="home-text-btn danger-text" onClick={onDelete} disabled={disabled} aria-label={`${item.name} sil`}>Sil</button>
      </div>
    </li>
  );
}

function ListNameDialog({ initial, onClose, onSave }: { initial: ShoppingList | null; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(initial?.name || '');
  const [submitted, setSubmitted] = useState(false);
  const error = !name.trim() ? 'Liste adı gerekli.' : undefined;
  const submit = () => {
    setSubmitted(true);
    if (error) return;
    onSave(name.trim().slice(0, MAX_LIST_NAME_LENGTH));
  };
  return (
    <Modal
      open
      title={initial ? 'Listeyi yeniden adlandır' : 'Yeni liste'}
      onClose={onClose}
      actions={(
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={submit}>{initial ? 'Kaydet' : 'Oluştur'}</button>
        </>
      )}
    >
      <form className="finance-form-grid" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <Field label="Liste adı" error={submitted ? error : undefined}>
          <input className="text-input home-input" value={name} maxLength={MAX_LIST_NAME_LENGTH} onChange={(event) => setName(event.target.value)} placeholder="Örn: Market, Pazar, Ev" autoFocus />
        </Field>
        {!initial ? (
          <div className="home-pill-row">
            {PRESET_NAMES.map((preset) => <button key={preset} type="button" className="home-pill" onClick={() => setName(preset)}>{preset}</button>)}
          </div>
        ) : null}
      </form>
    </Modal>
  );
}

function ItemDialog({ item, onClose, onSave }: { item: ShoppingItem; onClose: () => void; onSave: (item: ShoppingItem) => void }) {
  const [name, setName] = useState(item.name);
  const [quantity, setQuantity] = useState(item.quantity !== undefined ? formatQuantity(item.quantity, item.unit).replace(/\./g, '') : '');
  const [unit, setUnit] = useState(item.unit || '');
  const [note, setNote] = useState(item.note || '');
  const [group, setGroup] = useState<string>(isShoppingGroupId(item.group) ? item.group : 'auto');
  const [submitted, setSubmitted] = useState(false);
  const quantityValue = quantity.trim() ? parseQuantity(quantity) : null;
  const nameError = !name.trim() ? 'Ürün adı gerekli.' : undefined;
  const quantityError = quantity.trim() && (quantityValue === null || quantityValue <= 0 || quantityValue > 100000) ? 'Geçerli bir miktar gir (örn. 2, 1,5 ya da 1/2).' : undefined;
  const unitListId = `kitchen-units-${item.id}`;

  const submit = () => {
    setSubmitted(true);
    if (nameError || quantityError) return;
    const next: ShoppingItem = { ...item, name: name.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_LENGTH) };
    if (quantityValue !== null) next.quantity = quantityValue;
    else delete next.quantity;
    if (next.quantityMax !== undefined && (next.quantity === undefined || next.quantityMax <= next.quantity || next.quantity !== item.quantity)) delete next.quantityMax;
    const cleanUnit = normalizeUnit(unit);
    if (cleanUnit && next.quantity !== undefined) next.unit = cleanUnit;
    else delete next.unit;
    const cleanNote = note.trim().slice(0, MAX_NOTE_LENGTH);
    if (cleanNote) next.note = cleanNote;
    else delete next.note;
    if (isShoppingGroupId(group)) next.group = group;
    else delete next.group;
    onSave(next);
  };

  return (
    <Modal
      open
      title="Ürünü düzenle"
      onClose={onClose}
      disableBackdropClose
      actions={(
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={submit}>Kaydet</button>
        </>
      )}
    >
      <form className="finance-form-grid two" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <Field label="Ürün" wide error={submitted ? nameError : undefined}>
          <input className="text-input home-input" value={name} maxLength={MAX_NAME_LENGTH} onChange={(event) => setName(event.target.value)} autoFocus />
        </Field>
        <Field label="Miktar (opsiyonel)" error={quantityError}>
          <input className="text-input home-input" value={quantity} inputMode="decimal" maxLength={12} onChange={(event) => setQuantity(event.target.value)} placeholder="Örn: 2 ya da 1,5" />
        </Field>
        <Field label="Birim (opsiyonel)" hint={!quantity.trim() && unit.trim() ? 'Birim, miktar girilince kaydedilir.' : undefined}>
          <input className="text-input home-input" value={unit} maxLength={24} list={unitListId} onChange={(event) => setUnit(event.target.value)} placeholder="kg, adet, paket…" />
          <datalist id={unitListId}>
            {SHOPPING_UNITS.map((option) => <option key={option} value={option} />)}
          </datalist>
        </Field>
        <Field label="Not (opsiyonel)" wide>
          <input className="text-input home-input" value={note} maxLength={MAX_NOTE_LENGTH} onChange={(event) => setNote(event.target.value)} placeholder="Örn: tam buğday, indirimdeyse 2 tane" />
        </Field>
        <Field label="Reyon" wide>
          <select className="text-input home-input" value={group} onChange={(event) => setGroup(event.target.value)}>
            <option value="auto">Otomatik ({shoppingGroupLabel(detectShoppingGroup(name || item.name))})</option>
            {SHOPPING_GROUPS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </Field>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}
