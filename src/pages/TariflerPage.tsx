import { useEffect, useMemo, useRef, useState } from 'react';
import { loadJson } from '../app/shared';
import { isStoredArrayUnreadable, mutateStoredArray, usePersistOnChange } from '../app/storageGuard';
import { notifyStorageRestored, useStorageRestoreListener } from '../app/storageRestoreEvent';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { Field, FinanceCard, Note } from './finance/FinanceUi';
import {
  MAX_MINUTES,
  MAX_SERVINGS,
  MAX_TITLE_LENGTH,
  RECIPES_KEY,
  RECIPE_CATEGORIES,
  SCALE_PRESETS,
  countByCategory,
  createRecipeId,
  filterRecipes,
  formatFactor,
  formatMinutes,
  ingredientsToText,
  isRecipeCategory,
  isSafeHttpsUrl,
  normalizeRecipes,
  parseIngredientLines,
  parseStepsText,
  parseTagsText,
  parseWholeNumber,
  recipeCategoryLabel,
  recipeCategoryOf,
  scaleIngredients,
  shoppableIngredients,
  stepsToText,
  tidyUrlInput,
  totalMinutes,
  urlHost,
  type Recipe,
  type RecipeCategory,
  type RecipeIngredient,
  type RecipeSort,
} from './kitchen/recipesCore';
import {
  SHOPPING_KEY,
  addEntriesToList,
  createShoppingList,
  formatAmount,
  formatEntryText,
  normalizeShoppingLists,
  parseEntryText,
  roundQuantity,
  uniqueListName,
  type ShoppingList,
} from './kitchen/shoppingCore';

// '@Recipes:items' (synced) = Recipe[] — see kitchen/recipesCore.ts. "Malzemeleri alışveriş listesine
// ekle" edits '@Shopping:lists' in storage (read → append → write, never over unreadable data).

const loadRecipes = () => normalizeRecipes(loadJson<unknown>(RECIPES_KEY, []));
const isRecipesUnreadable = () => isStoredArrayUnreadable(RECIPES_KEY);

const loadShoppingLists = () => normalizeShoppingLists(loadJson<unknown>(SHOPPING_KEY, []));

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function TariflerPage() {
  const { showToast } = useToast();
  const [unreadable, setUnreadable] = useState(isRecipesUnreadable);
  const [recipes, setRecipes] = useState<Recipe[]>(loadRecipes);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<RecipeCategory | 'all'>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sort, setSort] = useState<RecipeSort>('recent');
  const [viewId, setViewId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ recipe: Recipe | null } | null>(null);
  const [shopping, setShopping] = useState<{ recipe: Recipe; factor: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Recipe | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const markSaved = usePersistOnChange(RECIPES_KEY, recipes, unreadable);

  useStorageRestoreListener([RECIPES_KEY], () => {
    const next = loadRecipes();
    markSaved(next);
    setUnreadable(isRecipesUnreadable());
    setRecipes(next);
  });

  const applyUpdate = (producer: (current: Recipe[]) => Recipe[]) => {
    if (mountedRef.current) {
      setRecipes(producer);
      return;
    }
    const ok = mutateStoredArray<unknown>(RECIPES_KEY, (stored) => producer(normalizeRecipes(stored)));
    if (!ok) {
      showToast({ message: 'Kayıtlı tarifler okunamadı; geri alınamadı.', tone: 'error' });
      return;
    }
    notifyStorageRestored(RECIPES_KEY);
  };

  const counts = useMemo(() => countByCategory(recipes), [recipes]);
  const favoriteCount = useMemo(() => recipes.filter((recipe) => recipe.favorite).length, [recipes]);
  const visible = useMemo(() => filterRecipes(recipes, { query, category, favoritesOnly, sort }), [recipes, query, category, favoritesOnly, sort]);
  const viewed = viewId ? recipes.find((recipe) => recipe.id === viewId) || null : null;

  const saveRecipe = (recipe: Recipe, isNew: boolean) => {
    setRecipes((current) => (current.some((item) => item.id === recipe.id) ? current.map((item) => (item.id === recipe.id ? recipe : item)) : [recipe, ...current]));
    setEditing(null);
    setViewId(recipe.id);
    showToast({ message: isNew ? `“${recipe.title}” eklendi.` : 'Tarif güncellendi.', tone: 'success' });
  };

  const toggleFavorite = (id: string) => {
    setRecipes((current) => current.map((item) => (item.id === id ? { ...item, favorite: !item.favorite } : item)));
  };

  const deleteRecipe = (recipe: Recipe) => {
    const index = recipes.findIndex((item) => item.id === recipe.id);
    if (index < 0) return;
    setRecipes((current) => current.filter((item) => item.id !== recipe.id));
    setViewId(null);
    showToast({
      message: `“${recipe.title}” silindi.`,
      action: {
        label: 'Geri al',
        onAction: () => applyUpdate((current) => (current.some((item) => item.id === recipe.id) ? current : [...current.slice(0, index), recipe, ...current.slice(index)])),
      },
    });
  };

  const clearFilters = () => {
    setQuery('');
    setCategory('all');
    setFavoritesOnly(false);
  };

  return (
    <section className="finance-page kitchen-page">
      {unreadable ? (
        <Note tone="bad">Kayıtlı tarifler okunamadı. Verini korumak için bu sayfadaki değişiklikler kaydedilmiyor; senkronu bekle ya da Yedekler sayfasından geri yükle.</Note>
      ) : null}

      <FinanceCard
        title="Tarif defteri"
        icon="recipe"
        actions={<button type="button" className="primary-btn home-btn slim" onClick={() => setEditing({ recipe: null })} disabled={unreadable}>+ Tarif ekle</button>}
      >
        {recipes.length ? (
          <>
            <div className="kitchen-search-row">
              <input className="text-input home-input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tarif, malzeme ya da etiket ara" aria-label="Tariflerde ara" />
              <select className="text-input home-input" value={sort} onChange={(event) => setSort(event.target.value as RecipeSort)} aria-label="Sıralama">
                <option value="recent">Son düzenlenen</option>
                <option value="title">Ada göre</option>
                <option value="quick">En hızlı</option>
              </select>
            </div>
            <div className="home-pill-row" role="group" aria-label="Kategori">
              <button type="button" className={`home-pill${category === 'all' ? ' active' : ''}`} aria-pressed={category === 'all'} onClick={() => setCategory('all')}>Tümü <span className="home-filter-count">{recipes.length}</span></button>
              {RECIPE_CATEGORIES.filter((item) => counts[item.id] > 0 || category === item.id).map((item) => (
                <button key={item.id} type="button" className={`home-pill${category === item.id ? ' active' : ''}`} aria-pressed={category === item.id} onClick={() => setCategory(item.id)}>
                  {item.label} <span className="home-filter-count">{counts[item.id]}</span>
                </button>
              ))}
              <button type="button" className={`home-pill${favoritesOnly ? ' active' : ''}`} aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly((value) => !value)}>★ Favoriler <span className="home-filter-count">{favoriteCount}</span></button>
            </div>
          </>
        ) : null}

        {recipes.length === 0 ? (
          <div className="home-empty-state">
            <strong>Tarif defterin boş</strong>
            <span>Sevdiğin tarifleri malzemeleri ve adımlarıyla kaydet. Porsiyonu büyütüp küçültebilir, malzemeleri tek dokunuşla alışveriş listene ekleyebilirsin.</span>
            <div><button type="button" className="primary-btn home-btn" onClick={() => setEditing({ recipe: null })} disabled={unreadable}>İlk tarifi ekle</button></div>
          </div>
        ) : visible.length === 0 ? (
          <p className="home-empty-line">
            Aramana uygun tarif yok.
            <button type="button" className="home-text-btn" onClick={clearFilters}>Filtreleri temizle</button>
          </p>
        ) : (
          <ul className="kitchen-recipe-grid">
            {visible.map((recipe) => (
              <RecipeCard key={recipe.id} recipe={recipe} disabled={unreadable} onOpen={() => setViewId(recipe.id)} onToggleFavorite={() => toggleFavorite(recipe.id)} />
            ))}
          </ul>
        )}
      </FinanceCard>

      {viewed ? (
        <RecipeDetail
          recipe={viewed}
          disabled={unreadable}
          onClose={() => setViewId(null)}
          onEdit={() => setEditing({ recipe: viewed })}
          onDelete={() => setConfirmDelete(viewed)}
          onToggleFavorite={() => toggleFavorite(viewed.id)}
          onAddToShopping={(factor) => setShopping({ recipe: viewed, factor })}
        />
      ) : null}

      {editing ? <RecipeDialog initial={editing.recipe} onClose={() => setEditing(null)} onSave={(recipe) => saveRecipe(recipe, !editing.recipe)} /> : null}

      {shopping ? <AddToShoppingDialog recipe={shopping.recipe} factor={shopping.factor} onClose={() => setShopping(null)} /> : null}

      <Modal
        open={confirmDelete !== null}
        title="Tarif silinsin mi?"
        onClose={() => setConfirmDelete(null)}
        actions={(
          <>
            <button type="button" className="secondary-btn home-btn" onClick={() => setConfirmDelete(null)}>Vazgeç</button>
            <button
              type="button"
              className="danger-btn home-btn"
              onClick={() => {
                if (confirmDelete) deleteRecipe(confirmDelete);
                setConfirmDelete(null);
              }}
            >
              Sil
            </button>
          </>
        )}
      >
        <p>“{confirmDelete?.title}” silinecek. Hemen ardından “Geri al” ile geri alabilirsin.</p>
      </Modal>
    </section>
  );
}

function RecipeImage({ url, className }: { url?: string; className: string }) {
  const [failed, setFailed] = useState(false);
  if (!isSafeHttpsUrl(url) || failed) return null;
  return <img className={className} src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

function recipeMeta(recipe: Recipe) {
  const parts = [recipeCategoryLabel(recipeCategoryOf(recipe))];
  const minutes = totalMinutes(recipe);
  if (minutes) parts.push(formatMinutes(minutes));
  if (recipe.servings) parts.push(`${recipe.servings} kişilik`);
  return parts.join(' · ');
}

function RecipeCard({ recipe, disabled, onOpen, onToggleFavorite }: { recipe: Recipe; disabled: boolean; onOpen: () => void; onToggleFavorite: () => void }) {
  return (
    <li className="kitchen-recipe-card">
      <button type="button" className="kitchen-recipe-open" onClick={onOpen}>
        <RecipeImage url={recipe.imageUrl} className="kitchen-recipe-thumb" />
        <span className="kitchen-recipe-body">
          <strong>{recipe.title}</strong>
          <span className="finance-muted">{recipeMeta(recipe)}</span>
          {recipe.tags.length ? <span className="kitchen-tags">{recipe.tags.slice(0, 4).map((tag) => <span key={tag} className="finance-chip">{tag}</span>)}</span> : null}
        </span>
      </button>
      <button
        type="button"
        className={`kitchen-fav${recipe.favorite ? ' active' : ''}`}
        onClick={onToggleFavorite}
        disabled={disabled}
        aria-pressed={recipe.favorite}
        aria-label={recipe.favorite ? `${recipe.title}: favorilerden çıkar` : `${recipe.title}: favorilere ekle`}
      >
        {recipe.favorite ? '★' : '☆'}
      </button>
    </li>
  );
}

function IngredientLine({ item }: { item: RecipeIngredient }) {
  if (item.heading) return <li className="kitchen-ingredient-heading">{item.name}</li>;
  const amount = formatAmount(item);
  return (
    <li>
      {amount ? <strong className="kitchen-amount">{amount}</strong> : null} {item.name}
      {item.note ? <span className="finance-muted"> ({item.note})</span> : null}
    </li>
  );
}

function RecipeDetail({ recipe, disabled, onClose, onEdit, onDelete, onToggleFavorite, onAddToShopping }: {
  recipe: Recipe;
  disabled: boolean;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggleFavorite: () => void;
  onAddToShopping: (factor: number) => void;
}) {
  const [factor, setFactor] = useState(1);
  const ingredients = useMemo(() => scaleIngredients(recipe.ingredients, factor, roundQuantity), [recipe.ingredients, factor]);
  const hasQuantities = recipe.ingredients.some((item) => item.quantity !== undefined);
  const source = isSafeHttpsUrl(recipe.sourceUrl) ? recipe.sourceUrl : null;
  return (
    <Modal
      open
      title={recipe.title}
      onClose={onClose}
      className="kitchen-modal-wide"
      actions={(
        <>
          <button type="button" className="danger-btn home-btn" onClick={onDelete} disabled={disabled}>Sil</button>
          <button type="button" className="secondary-btn home-btn" onClick={onEdit} disabled={disabled}>Düzenle</button>
        </>
      )}
    >
      <div className="kitchen-detail">
        <RecipeImage url={recipe.imageUrl} className="kitchen-detail-image" />
        <div className="kitchen-detail-meta">
          <span className="finance-muted">
            {recipeMeta(recipe)}
            {recipe.prepMinutes || recipe.cookMinutes ? ` (hazırlık ${formatMinutes(recipe.prepMinutes || 0) || '—'}, pişirme ${formatMinutes(recipe.cookMinutes || 0) || '—'})` : ''}
          </span>
          <button type="button" className={`home-pill${recipe.favorite ? ' active' : ''}`} onClick={onToggleFavorite} disabled={disabled} aria-pressed={recipe.favorite}>
            {recipe.favorite ? '★ Favori' : '☆ Favorilere ekle'}
          </button>
        </div>
        {recipe.tags.length ? <div className="kitchen-tags">{recipe.tags.map((tag) => <span key={tag} className="finance-chip">{tag}</span>)}</div> : null}

        <div className="kitchen-detail-section">
          <div className="kitchen-section-head">
            <h4>Malzemeler</h4>
            {hasQuantities ? (
              <div className="home-pill-row" role="group" aria-label="Porsiyon">
                {SCALE_PRESETS.map((preset) => (
                  <button key={preset} type="button" className={`home-pill${factor === preset ? ' active' : ''}`} aria-pressed={factor === preset} onClick={() => setFactor(preset)}>
                    {formatFactor(preset)}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {factor !== 1 && recipe.servings ? <p className="finance-muted">{recipe.servings} kişilik tarif → yaklaşık {Math.round(recipe.servings * factor * 10) / 10} kişilik miktarlar.</p> : null}
          {ingredients.length ? (
            <ul className="kitchen-ingredients">{ingredients.map((item) => <IngredientLine key={item.id} item={item} />)}</ul>
          ) : (
            <p className="finance-muted">Malzeme eklenmemiş.</p>
          )}
          {shoppableIngredients(recipe.ingredients).length ? (
            <div>
              <button type="button" className="primary-btn home-btn" onClick={() => onAddToShopping(factor)}>Malzemeleri alışveriş listesine ekle</button>
            </div>
          ) : null}
        </div>

        <div className="kitchen-detail-section">
          <h4>Yapılışı</h4>
          {recipe.steps.length ? (
            <ol className="kitchen-steps">{recipe.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
          ) : (
            <p className="finance-muted">Adım eklenmemiş.</p>
          )}
        </div>

        {recipe.notes ? (
          <div className="kitchen-detail-section">
            <h4>Notlar</h4>
            <p className="kitchen-notes">{recipe.notes}</p>
          </div>
        ) : null}

        {source ? (
          <a className="home-text-btn" href={source} target="_blank" rel="noopener noreferrer nofollow">Kaynağı aç ({urlHost(source)}) ↗</a>
        ) : null}
      </div>
    </Modal>
  );
}

function RecipeDialog({ initial, onClose, onSave }: { initial: Recipe | null; onClose: () => void; onSave: (recipe: Recipe) => void }) {
  const [title, setTitle] = useState(initial?.title || '');
  const [category, setCategory] = useState<string>(initial ? recipeCategoryOf(initial) : 'main');
  const [servings, setServings] = useState(initial?.servings ? String(initial.servings) : '');
  const [prep, setPrep] = useState(initial?.prepMinutes ? String(initial.prepMinutes) : '');
  const [cook, setCook] = useState(initial?.cookMinutes ? String(initial.cookMinutes) : '');
  const [ingredientsText, setIngredientsText] = useState(initial ? ingredientsToText(initial.ingredients, formatEntryText) : '');
  const [stepsText, setStepsText] = useState(initial ? stepsToText(initial.steps) : '');
  const [tagsText, setTagsText] = useState(initial ? initial.tags.join(', ') : '');
  const [notes, setNotes] = useState(initial?.notes || '');
  const [imageUrl, setImageUrl] = useState(initial?.imageUrl || '');
  const [sourceUrl, setSourceUrl] = useState(initial?.sourceUrl || '');
  const [favorite, setFavorite] = useState(initial?.favorite || false);
  const [submitted, setSubmitted] = useState(false);

  const titleError = !title.trim() ? 'Tarif adı gerekli.' : undefined;
  const servingsError = servings.trim() && parseWholeNumber(servings, MAX_SERVINGS) === undefined ? `1 ile ${MAX_SERVINGS} arasında bir sayı gir.` : undefined;
  const prepError = prep.trim() && parseWholeNumber(prep, MAX_MINUTES) === undefined ? 'Dakika olarak tam sayı gir.' : undefined;
  const cookError = cook.trim() && parseWholeNumber(cook, MAX_MINUTES) === undefined ? 'Dakika olarak tam sayı gir.' : undefined;
  const tidyImage = tidyUrlInput(imageUrl);
  const tidySource = tidyUrlInput(sourceUrl);
  const imageError = tidyImage && !isSafeHttpsUrl(tidyImage) ? 'Yalnızca https:// ile başlayan geçerli bir bağlantı.' : undefined;
  const sourceError = tidySource && !isSafeHttpsUrl(tidySource) ? 'Yalnızca https:// ile başlayan geçerli bir bağlantı.' : undefined;
  const parsedCount = useMemo(() => parseIngredientLines(ingredientsText, parseEntryText).filter((item) => !item.heading).length, [ingredientsText]);

  const submit = () => {
    setSubmitted(true);
    if (titleError || servingsError || prepError || cookError || imageError || sourceError) return;
    const now = Date.now();
    const recipe: Recipe & Record<string, unknown> = {
      ...(initial || {}),
      id: initial?.id || createRecipeId(),
      title: title.trim().replace(/\s+/g, ' ').slice(0, MAX_TITLE_LENGTH),
      // An unknown stored category stays unless the user picked another one.
      category: initial && !isRecipeCategory(initial.category) && category === 'other' ? initial.category : category,
      ingredients: parseIngredientLines(ingredientsText, parseEntryText, initial?.ingredients),
      steps: parseStepsText(stepsText),
      tags: parseTagsText(tagsText),
      favorite,
      createdAt: initial?.createdAt || now,
      updatedAt: now,
    };
    const setOptional = (field: string, value: unknown) => {
      if (value === undefined || value === '') delete recipe[field];
      else recipe[field] = value;
    };
    setOptional('servings', parseWholeNumber(servings, MAX_SERVINGS));
    setOptional('prepMinutes', parseWholeNumber(prep, MAX_MINUTES));
    setOptional('cookMinutes', parseWholeNumber(cook, MAX_MINUTES));
    setOptional('notes', notes.trim() ? notes.trim().slice(0, 5000) : undefined);
    setOptional('imageUrl', tidyImage || undefined);
    setOptional('sourceUrl', tidySource || undefined);
    onSave(recipe);
  };

  return (
    <Modal
      open
      title={initial ? 'Tarifi düzenle' : 'Yeni tarif'}
      onClose={onClose}
      disableBackdropClose
      className="kitchen-modal-wide"
      actions={(
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={submit}>{initial ? 'Kaydet' : 'Ekle'}</button>
        </>
      )}
    >
      <form className="finance-form-grid two" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <Field label="Tarif adı" wide error={submitted ? titleError : undefined}>
          <input className="text-input home-input" value={title} maxLength={MAX_TITLE_LENGTH} onChange={(event) => setTitle(event.target.value)} placeholder="Örn: Mercimek çorbası" autoFocus />
        </Field>
        <Field label="Kategori">
          <select className="text-input home-input" value={category} onChange={(event) => setCategory(event.target.value)}>
            {RECIPE_CATEGORIES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </Field>
        <Field label="Kaç kişilik (opsiyonel)" error={servingsError}>
          <input className="text-input home-input" value={servings} inputMode="numeric" maxLength={3} onChange={(event) => setServings(event.target.value)} placeholder="Örn: 4" />
        </Field>
        <Field label="Hazırlık (dk)" error={prepError}>
          <input className="text-input home-input" value={prep} inputMode="numeric" maxLength={5} onChange={(event) => setPrep(event.target.value)} placeholder="Örn: 15" />
        </Field>
        <Field label="Pişirme (dk)" error={cookError}>
          <input className="text-input home-input" value={cook} inputMode="numeric" maxLength={5} onChange={(event) => setCook(event.target.value)} placeholder="Örn: 30" />
        </Field>
        <Field label="Malzemeler (her satıra bir tane)" wide hint={`“2 su bardağı un”, “1 adet soğan (ince doğranmış)”. “Sosu için:” gibi iki noktayla biten satır başlık olur.${parsedCount ? ` · ${parsedCount} malzeme` : ''}`}>
          <textarea className="text-input home-input home-textarea kitchen-textarea" value={ingredientsText} onChange={(event) => setIngredientsText(event.target.value)} rows={6} placeholder={'1 su bardağı kırmızı mercimek\n1 adet soğan\n1 yemek kaşığı tereyağı\nTuz'} />
        </Field>
        <Field label="Yapılışı (her satıra bir adım)" wide hint="Başındaki “1.” gibi numaralar otomatik kaldırılır.">
          <textarea className="text-input home-input home-textarea kitchen-textarea" value={stepsText} onChange={(event) => setStepsText(event.target.value)} rows={6} placeholder={'Soğanı tereyağında kavur.\nMercimeği ve suyu ekleyip 25 dk pişir.\nBlenderdan geçir.'} />
        </Field>
        <Field label="Etiketler (virgülle)" wide>
          <input className="text-input home-input" value={tagsText} onChange={(event) => setTagsText(event.target.value)} placeholder="Örn: kolay, vejetaryen, misafir" />
        </Field>
        <Field label="Notlar (opsiyonel)" wide>
          <textarea className="text-input home-input home-textarea" value={notes} maxLength={5000} onChange={(event) => setNotes(event.target.value)} rows={3} />
        </Field>
        <Field label="Görsel bağlantısı (https, opsiyonel)" error={imageError}>
          <input className="text-input home-input" value={imageUrl} inputMode="url" maxLength={2000} onChange={(event) => setImageUrl(event.target.value)} placeholder="https://…" />
        </Field>
        <Field label="Kaynak bağlantısı (https, opsiyonel)" error={sourceError}>
          <input className="text-input home-input" value={sourceUrl} inputMode="url" maxLength={2000} onChange={(event) => setSourceUrl(event.target.value)} placeholder="https://…" />
        </Field>
        <label className="kitchen-check finance-field wide">
          <input type="checkbox" checked={favorite} onChange={(event) => setFavorite(event.target.checked)} />
          <span>Favorilere ekle</span>
        </label>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

function AddToShoppingDialog({ recipe, factor, onClose }: { recipe: Recipe; factor: number; onClose: () => void }) {
  const { showToast } = useToast();
  const [unreadable] = useState(() => isStoredArrayUnreadable(SHOPPING_KEY));
  const [lists] = useState<ShoppingList[]>(loadShoppingLists);
  const [target, setTarget] = useState<string>(() => lists[0]?.id || 'new');
  const [newName, setNewName] = useState(lists.length ? '' : 'Market');
  const ingredients = useMemo(() => shoppableIngredients(scaleIngredients(recipe.ingredients, factor, roundQuantity)), [recipe.ingredients, factor]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(ingredients.map((item) => item.id)));
  const [error, setError] = useState('');

  const submit = () => {
    const chosen = ingredients.filter((item) => selected.has(item.id));
    if (!chosen.length) {
      setError('En az bir malzeme seç.');
      return;
    }
    if (target === 'new' && !newName.trim()) {
      setError('Yeni listeye bir ad ver.');
      return;
    }
    const entries = chosen.map((item) => ({ name: item.name, quantity: item.quantity, quantityMax: item.quantityMax, unit: item.unit, note: item.note }));
    let outcome: { listName: string; added: number; merged: number } | null = null;
    let missing = false;
    // Read the stored value now (not the copy from when the dialog opened), append, write.
    const ok = mutateStoredArray<unknown>(SHOPPING_KEY, (stored) => {
      const current = normalizeShoppingLists(stored);
      const existing = target === 'new' ? null : current.find((list) => list.id === target) || null;
      if (target !== 'new' && !existing) {
        missing = true;
        return stored;
      }
      const base = existing || createShoppingList(uniqueListName(current, newName));
      const result = addEntriesToList(base, entries);
      outcome = { listName: base.name, added: result.added, merged: result.merged };
      if (!existing) return [...stored, result.list];
      const rawIndex = stored.findIndex((entry) => isRecord(entry) && (entry.id === existing.id || String(entry.id) === existing.id));
      if (rawIndex >= 0) return stored.map((entry, index) => (index === rawIndex ? result.list : entry));
      return current.map((list) => (list.id === existing.id ? result.list : list));
    });
    if (!ok) {
      setError('Kayıtlı alışveriş listeleri okunamadı; verini korumak için hiçbir şey yazılmadı.');
      return;
    }
    if (missing || !outcome) {
      setError('Seçtiğin liste artık yok (başka cihazda silinmiş olabilir). Pencereyi kapatıp yeniden dene.');
      return;
    }
    notifyStorageRestored(SHOPPING_KEY);
    const done = outcome as { listName: string; added: number; merged: number };
    showToast({
      message: `“${done.listName}” listesine ${done.added} malzeme eklendi${done.merged ? `, ${done.merged} malzeme birleştirildi` : ''}.`,
      tone: 'success',
    });
    onClose();
  };

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <Modal
      open
      title="Alışveriş listesine ekle"
      onClose={onClose}
      actions={(
        <>
          <button type="button" className="secondary-btn home-btn" onClick={onClose}>Vazgeç</button>
          <button type="button" className="primary-btn home-btn" onClick={submit} disabled={unreadable}>Ekle ({selected.size})</button>
        </>
      )}
    >
      {unreadable ? (
        <Note tone="bad">Kayıtlı alışveriş listeleri okunamadı. Verini korumak için ekleme yapılamıyor.</Note>
      ) : (
        <div className="finance-form-grid">
          <div className="finance-field">
            <span className="finance-field-label">Hangi liste?</span>
            <div className="home-pill-row" role="radiogroup" aria-label="Alışveriş listesi">
              {lists.map((list) => (
                <button key={list.id} type="button" role="radio" aria-checked={target === list.id} className={`home-pill kitchen-list-pill${target === list.id ? ' active' : ''}`} onClick={() => setTarget(list.id)}>
                  <span className="kitchen-pill-text">{list.name}</span>
                </button>
              ))}
              <button type="button" role="radio" aria-checked={target === 'new'} className={`home-pill${target === 'new' ? ' active' : ''}`} onClick={() => setTarget('new')}>+ Yeni liste</button>
            </div>
            {target === 'new' ? (
              <input className="text-input home-input" value={newName} maxLength={40} onChange={(event) => setNewName(event.target.value)} placeholder="Liste adı, örn: Market" aria-label="Yeni liste adı" />
            ) : null}
          </div>
          <div className="finance-field">
            <span className="finance-field-label">
              Malzemeler{factor !== 1 ? ` (${formatFactor(factor)})` : ''}
              {' '}
              <button type="button" className="home-text-btn" onClick={() => setSelected(selected.size === ingredients.length ? new Set() : new Set(ingredients.map((item) => item.id)))}>
                {selected.size === ingredients.length ? 'Hiçbirini seçme' : 'Tümünü seç'}
              </button>
            </span>
            <ul className="kitchen-items">
              {ingredients.map((item) => (
                <li key={item.id} className="kitchen-item">
                  <label className="kitchen-check">
                    <input type="checkbox" checked={selected.has(item.id)} onChange={() => toggle(item.id)} />
                    <span className="kitchen-item-text">{formatEntryText(item)}{item.note ? <small>{item.note}</small> : null}</span>
                  </label>
                </li>
              ))}
            </ul>
            <span className="finance-field-hint">Evde olanların işaretini kaldır. Listede aynı adlı ürün varsa miktarlar birleştirilir.</span>
          </div>
          {error ? <Note tone="bad">{error}</Note> : null}
        </div>
      )}
    </Modal>
  );
}
