import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../authContext';
import { useToast } from '../components/Toast';
import { HOME_USER_NAME_KEY, mapFirebaseAuthError, ToolIcon, WEATHER_CITY_KEY, WEATHER_DISTRICT_KEY, WEATHER_NEIGHBORHOOD_KEY } from '../app/shared';
import { moveFavoriteSlug, quickTools, toggleFavoriteSlug, toolSlug, useQuickAccess } from '../quickAccess';

/** One settings card with a title and an optional short description. */
function SettingsCard({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section className="st-card" aria-labelledby={id}>
      <header className="st-card-head">
        <h2 id={id}>{title}</h2>
        {description ? <p>{description}</p> : null}
      </header>
      <div className="st-list">{children}</div>
    </section>
  );
}

/** A row: label + value on the left, actions on the right (wraps under on phones). */
function SettingsRow({ label, value, children }: { label: string; value?: ReactNode; children?: ReactNode }) {
  return (
    <div className="st-item">
      <div className="st-item-text">
        <span className="st-item-label">{label}</span>
        {value !== undefined ? <span className="st-item-value">{value}</span> : null}
      </div>
      {children ? <div className="st-item-actions">{children}</div> : null}
    </div>
  );
}

/** Hesap: same handlers/messages as the former header dialogs and the verify banner. */
function AccountSettings() {
  const { user, logout, resetPassword, updateProfileName, emailVerified, sendVerificationEmail, refreshEmailVerification } = useAuth();
  const { showToast } = useToast();
  const savedName = localStorage.getItem(HOME_USER_NAME_KEY) || user?.displayName || '';
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(savedName);
  const [nameError, setNameError] = useState('');
  const [nameSaving, setNameSaving] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [passwordSending, setPasswordSending] = useState(false);

  const saveName = async (event: FormEvent) => {
    event.preventDefault();
    if (nameSaving) return;
    const normalizedName = nameDraft.trim().replace(/\s+/g, ' ');
    if (!normalizedName) {
      setNameError('Ad alanı boş olamaz.');
      return;
    }
    setNameSaving(true);
    setNameError('');
    try {
      await updateProfileName(normalizedName);
      setNameDraft(normalizedName);
      setEditingName(false);
      showToast({ message: 'Adınız güncellendi.', tone: 'success' });
    } catch (error: unknown) {
      setNameError(error instanceof Error ? error.message : 'Adınız güncellenemedi.');
    } finally {
      setNameSaving(false);
    }
  };

  const sendReset = async () => {
    const email = user?.email?.trim();
    if (!email) {
      showToast({ message: 'Şifre değiştirme bağlantısı için oturum e-postası bulunamadı.', tone: 'error' });
      return;
    }
    if (passwordSending || !window.confirm(`Şifre değiştirme bağlantısı ${email} adresine gönderilsin mi?`)) return;
    setPasswordSending(true);
    try {
      await resetPassword(email);
      showToast({ message: 'Şifre değiştirme bağlantısı e-posta adresinize gönderildi.', tone: 'success' });
    } catch (error: unknown) {
      showToast({ message: mapFirebaseAuthError(error), tone: 'error' });
    } finally {
      setPasswordSending(false);
    }
  };

  const sendVerification = () => {
    setVerifyBusy(true);
    sendVerificationEmail()
      .then(() => showToast({ message: 'Doğrulama e-postası gönderildi. Gelen kutunu (ve spam klasörünü) kontrol et.', tone: 'success' }))
      .catch((error: unknown) => showToast({ message: mapFirebaseAuthError(error), tone: 'error' }))
      .finally(() => setVerifyBusy(false));
  };

  const refreshVerification = () => {
    setVerifyBusy(true);
    refreshEmailVerification()
      .then((verified) => showToast({ message: verified ? 'E-posta doğrulandı, teşekkürler!' : 'Henüz doğrulanmamış görünüyor; e-postadaki bağlantıya tıkladın mı?', tone: verified ? 'success' : 'info' }))
      .catch(() => showToast({ message: 'Kontrol edilemedi; internet bağlantını kontrol et.', tone: 'error' }))
      .finally(() => setVerifyBusy(false));
  };

  const handleLogout = async () => {
    if (!window.confirm('Çıkış yapılsın mı?')) return;
    try {
      await logout();
    } catch (error) {
      showToast({ message: error instanceof Error ? error.message : 'Çıkış yapılamadı.', tone: 'error' });
    }
  };

  return (
    <SettingsCard id="st-account" title="Hesap">
      {editingName ? (
        <form className="st-item st-name-form" onSubmit={(event) => void saveName(event)}>
          <label className="st-item-text" htmlFor="st-name">
            <span className="st-item-label">Ad</span>
            <span className="st-item-value">Ana sayfada görünür</span>
          </label>
          <div className="st-item-actions st-grow">
            <input
              id="st-name"
              className="text-input st-input"
              value={nameDraft}
              maxLength={60}
              autoComplete="name"
              autoFocus
              aria-invalid={nameError ? true : undefined}
              onChange={(event) => {
                setNameDraft(event.target.value);
                if (nameError) setNameError('');
              }}
            />
            <button type="button" className="st-btn" disabled={nameSaving} onClick={() => { setEditingName(false); setNameDraft(savedName); setNameError(''); }}>Vazgeç</button>
            <button type="submit" className="st-btn st-btn-primary" disabled={nameSaving}>{nameSaving ? 'Kaydediliyor...' : 'Kaydet'}</button>
          </div>
          {nameError ? <p className="st-error" role="alert">{nameError}</p> : null}
        </form>
      ) : (
        <SettingsRow label="Ad" value={savedName || 'Belirlenmedi'}>
          <button type="button" className="st-btn" onClick={() => { setNameDraft(savedName); setEditingName(true); }}>Düzenle</button>
        </SettingsRow>
      )}

      <SettingsRow
        label="E-posta"
        value={(
          <>
            {user?.email || 'Oturum açık'}
            <span className={emailVerified ? 'st-badge ok' : 'st-badge warn'}>{emailVerified ? 'Doğrulandı' : 'Doğrulanmadı'}</span>
          </>
        )}
      >
        {!emailVerified && user?.email ? (
          <>
            <button type="button" className="st-btn" disabled={verifyBusy} onClick={sendVerification}>Doğrulama gönder</button>
            <button type="button" className="st-btn" disabled={verifyBusy} onClick={refreshVerification}>Doğruladım</button>
          </>
        ) : null}
      </SettingsRow>

      <SettingsRow label="Şifre" value="E-postana değiştirme bağlantısı gönderilir">
        <button type="button" className="st-btn" disabled={passwordSending} onClick={() => void sendReset()}>{passwordSending ? 'Gönderiliyor...' : 'Şifreyi değiştir'}</button>
      </SettingsRow>

      <SettingsRow label="Oturum" value="Bu tarayıcıdan çıkış yap">
        <button type="button" className="st-btn st-btn-danger" onClick={() => void handleLogout()}>Çıkış yap</button>
      </SettingsRow>
    </SettingsCard>
  );
}

/** Senkron: same state and actions as the sidebar sync box. */
function SyncSettings() {
  const { syncNow, syncing, lastSyncAt, pendingSyncCount, syncError, isOnline } = useAuth();
  const status = !isOnline ? 'Çevrimdışı' : pendingSyncCount > 0 ? `${pendingSyncCount} değişiklik bekliyor` : 'Bulutla güncel';
  const tone = !isOnline || syncError ? 'warn' : pendingSyncCount > 0 ? 'info' : 'ok';
  return (
    <SettingsCard id="st-sync" title="Senkron">
      <SettingsRow
        label="Durum"
        value={(
          <>
            <span className={`st-badge ${tone}`}>{status}</span>
            {lastSyncAt ? `Son senkron: ${new Date(lastSyncAt).toLocaleString('tr-TR')}` : 'Henüz senkron bilgisi yok'}
          </>
        )}
      >
        <button type="button" className="st-btn st-btn-primary" disabled={syncing} onClick={() => syncNow()}>{syncing ? 'Senkronlanıyor...' : 'Şimdi senkronla'}</button>
      </SettingsRow>
      {syncError ? <p className="st-error" role="alert">{syncError}</p> : null}
      <SettingsRow label="Yedekler" value="Verilerini indir ya da yedekten geri yükle">
        <Link to="/yedekler" className="st-btn">Yedeklere git</Link>
      </SettingsRow>
    </SettingsCard>
  );
}

/** Kişisel: weather location is edited on the home weather card (geocoding lives there); birthday lives in the calendar. */
function PersonalSettings() {
  const place = [WEATHER_NEIGHBORHOOD_KEY, WEATHER_DISTRICT_KEY, WEATHER_CITY_KEY]
    .map((key) => (localStorage.getItem(key) || '').trim())
    .filter(Boolean)
    .join(', ');
  return (
    <SettingsCard id="st-personal" title="Kişisel">
      <SettingsRow label="Hava durumu konumu" value={place || 'Belirlenmedi'}>
        <Link to="/home" className="st-btn">Anasayfada değiştir</Link>
      </SettingsRow>
      <SettingsRow label="Doğum günün" value="Takvimde “Benim doğum günüm” olarak tutulur">
        <Link to="/takvim" className="st-btn">Takvimde düzenle</Link>
      </SettingsRow>
    </SettingsCard>
  );
}

/** Hızlı erişim: ordered favourites (shown at the top of the sidebar) and an all-tools picker with star toggles. */
function QuickAccessSettings() {
  const { favoriteTools, favoriteSet } = useQuickAccess();

  return (
    <SettingsCard id="st-quick" title="Hızlı erişim" description="Favoriler sol menünün en üstünde bu sırayla görünür. Menüdeki ☆ ile de ekleyip kaldırabilirsin.">
      <div className="st-block">
        <h3 className="st-subtitle">Favoriler</h3>
        {favoriteTools.length === 0 ? (
          <p className="st-empty">Henüz favori yok. Aşağıdan ☆ ile ekle.</p>
        ) : (
          <ul className="qa-favs">
            {favoriteTools.map((tool, index) => {
              const slug = toolSlug(tool.path);
              return (
                <li key={slug} className="qa-row">
                  <Link to={tool.path} className="qa-link">
                    <ToolIcon name={tool.icon} className="tool-icon" />
                    <span>{tool.title}</span>
                  </Link>
                  <button type="button" className="qa-btn" disabled={index === 0} aria-label={`${tool.title} yukarı taşı`} onClick={() => moveFavoriteSlug(slug, -1)}>↑</button>
                  <button type="button" className="qa-btn" disabled={index === favoriteTools.length - 1} aria-label={`${tool.title} aşağı taşı`} onClick={() => moveFavoriteSlug(slug, 1)}>↓</button>
                  <button type="button" className="qa-btn" aria-label={`${tool.title} favorilerden kaldır`} onClick={() => toggleFavoriteSlug(slug)}>✕</button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="st-block">
        <h3 className="st-subtitle">Tüm araçlar</h3>
        <div className="qa-all">
          {quickTools.map((tool) => {
            const slug = toolSlug(tool.path);
            const pinned = favoriteSet.has(slug);
            return (
              <button
                key={slug}
                type="button"
                className={pinned ? 'qa-pick active' : 'qa-pick'}
                aria-pressed={pinned}
                aria-label={pinned ? `${tool.title} favorilerden kaldır` : `${tool.title} favorilere ekle`}
                onClick={() => toggleFavoriteSlug(slug)}
              >
                <ToolIcon name={tool.icon} className="tool-icon" />
                <span>{tool.title}</span>
                <span className="qa-pick-star" aria-hidden="true">{pinned ? '★' : '☆'}</span>
              </button>
            );
          })}
        </div>
      </div>
    </SettingsCard>
  );
}

export function AyarlarPage() {
  return (
    <div className="settings-page">
      <AccountSettings />
      <SyncSettings />
      <PersonalSettings />
      <QuickAccessSettings />
    </div>
  );
}
