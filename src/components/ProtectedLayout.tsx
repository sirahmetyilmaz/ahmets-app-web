import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '../authContext';
import { tools, ToolIcon, HOME_USER_NAME_KEY, mapFirebaseAuthError } from '../app/shared';
import type { ToolDefinition } from '../app/shared';

import { CalendarReminderHost } from './CalendarReminderHost';
import { CommandPalette } from './CommandPalette';
import { Modal } from './Modal';
import { lazyPage, PageFallback, preloadAllPages, RouteErrorBoundary } from './RouteLoading';
import { useToast } from './Toast';

// Route pages are code-split; each loads the first time its route is opened.
const AhmetGptPage = lazyPage(() => import('../pages/AhmetGptPage'), 'AhmetGptPage');
const ArsivPage = lazyPage(() => import('../pages/ArsivPage'), 'ArsivPage');
const BackupsPage = lazyPage(() => import('../pages/BackupsPage'), 'BackupsPage');
const CeviriPage = lazyPage(() => import('../pages/CeviriPage'), 'CeviriPage');
const CekilisPage = lazyPage(() => import('../pages/CekilisPage'), 'CekilisPage');
const HomePage = lazyPage(() => import('../pages/HomePage'), 'HomePage');
const KitaplikPage = lazyPage(() => import('../pages/KitaplikPage'), 'KitaplikPage');
const KrediKartiAsgariPage = lazyPage(() => import('../pages/FinancePages'), 'KrediKartiAsgariPage');
const KrediKartiGecikmePage = lazyPage(() => import('../pages/FinancePages'), 'KrediKartiGecikmePage');
const TaksitliNakitAvansPage = lazyPage(() => import('../pages/FinancePages'), 'TaksitliNakitAvansPage');
const DebtPlannerPage = lazyPage(() => import('../pages/DebtPlannerPage'), 'DebtPlannerPage');
const AltinDovizPage = lazyPage(() => import('../pages/AltinDovizPage'), 'AltinDovizPage');
const MetinAnalizPage = lazyPage(() => import('../pages/MetinAnalizPage'), 'MetinAnalizPage');
const NotDefteriPage = lazyPage(() => import('../pages/NotDefteriPage'), 'NotDefteriPage');
const OrtalamaPage = lazyPage(() => import('../pages/OrtalamaPage'), 'OrtalamaPage');
const SinemaPage = lazyPage(() => import('../pages/SinemaPage'), 'SinemaPage');
const TakvimPage = lazyPage(() => import('../pages/TakvimPage'), 'TakvimPage');
const TtsPage = lazyPage(() => import('../pages/TtsPage'), 'TtsPage');

// Synced storage keys each page reads (key prefixes). Routes not listed remount on any change.
const ROUTE_DATA_KEY_PREFIXES: Record<string, string[]> = {
  '/home': ['@HomeScreen:', '@TakvimScreen:', '@Settings:', '@Sinema:list', '@Kitaplik:books'],
  '/yedekler': [],
  '/takvim': ['@TakvimScreen:', '@Settings:'],
  '/ortalama': ['@OrtalamaApp:'],
  '/tts': ['@TtsScreen:'],
  '/cekilis': ['@Cekilis:', '@Sinema:list'],
  '/sinema': ['@Sinema:'],
  '/kitaplik': ['@Kitaplik:'],
  '/metinanaliz': ['@MetinAnaliz:'],
  '/kredi-karti-asgari': ['@Finance:'],
  '/kredi-karti-gecikme': ['@Finance:'],
  '/taksitli-nakit-avans': ['@Finance:'],
  '/borc-hesaplayici': ['@Finance:debtPlanner'],
  '/altin-doviz': ['@Wallet:'],
  '/ceviri': ['@CeviriScreen:'],
  '/ahmetgpt': ['@AhmetGPT:'],
  '/notdefteri': ['@AhmetApp:notesArray', '@AhmetApp:notesTrash'],
  '/arsiv': ['@Archive:', '@HomeScreen:weeklyChecklist', '@HomeScreen:countdownsArray', '@TakvimScreen:customEvents', '@TakvimScreen:fixedAnnualEvents', '@AhmetApp:notesTrash', '@Kitaplik:books', '@Sinema:list'],
};

// Drafts typed on another device must not remount (and interrupt) the page being edited here.
// The legacy synced current-chat id is no longer used for selection and must not abort a reply.
const REMOUNT_IGNORED_KEYS = new Set(['@HomeScreen:draft', '@AhmetApp:notesDraft', '@TakvimScreen:draft', '@Sinema:draft', '@Kitaplik:draft', '@AhmetGPT:currentChatId']);

const APP_TITLE = "Ahmet's Web";
// Must match the sidebar/drawer breakpoint in responsive.css.
const COMPACT_LAYOUT_QUERY = '(max-width: 1100px)';
const NAV_GROUPS: NonNullable<ToolDefinition['group']>[] = ['Günlük', 'Medya', 'Dil', 'Hesap', 'Veri'];
const navSections = [
  ...NAV_GROUPS.map((label) => ({ label, items: tools.filter((tool) => tool.group === label) })),
  { label: 'Diğer', items: tools.filter((tool) => !tool.group || !NAV_GROUPS.includes(tool.group)) },
].filter((section) => section.items.length > 0);

const isMacPlatform = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
const matchesCompactLayout = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(COMPACT_LAYOUT_QUERY).matches;
// Shared Modal plus the pages' own inline dialogs (Takvim panels, date pickers, countdown picker).
const isAnyModalOpen = () => Boolean(document.querySelector('.ui-modal-backdrop, .inline-modal-overlay'));

export function ProtectedLayout() {
  const { user, loading, logout, resetPassword, syncNow, syncing, dataChange, updateProfileName, lastSyncAt, pendingSyncCount, syncError, isOnline, emailVerified, sendVerificationEmail, refreshEmailVerification } = useAuth();
  const [verifyBusy, setVerifyBusy] = useState(false);
  const { showToast } = useToast();
  const location = useLocation();
  const [pageRemountKey, setPageRemountKey] = useState(0);
  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;

  // Remount the open page when newer cloud data arrives for keys it uses, so it never edits
  // a stale copy. Changes to unrelated keys leave the page (and any typing) alone.
  useEffect(() => {
    if (!dataChange.version) return;
    const prefixes = ROUTE_DATA_KEY_PREFIXES[pathnameRef.current];
    const relevantKeys = dataChange.keys.filter((key) => !REMOUNT_IGNORED_KEYS.has(key));
    if (!relevantKeys.length) return;
    if (!prefixes || relevantKeys.some((key) => prefixes.some((prefix) => key.startsWith(prefix)))) {
      setPageRemountKey((value) => value + 1);
    }
  }, [dataChange]);
  const currentTool = tools.find((tool) => tool.path === location.pathname) || tools[0];
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  const [isCompact, setIsCompact] = useState(matchesCompactLayout);
  const [navOpen, setNavOpen] = useState(false);
  const drawerActive = isCompact && navOpen;
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerCloseRef = useRef<HTMLButtonElement | null>(null);

  const [paletteOpen, setPaletteOpen] = useState(false);

  const [nameDialogOpen, setNameDialogOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [nameError, setNameError] = useState('');
  const [nameSaving, setNameSaving] = useState(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [passwordSending, setPasswordSending] = useState(false);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (!accountMenuRef.current) return;
      if (accountMenuRef.current.contains(event.target as Node)) return;
      setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, []);

  // Track the compact (drawer) layout; leaving it always closes the drawer.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(COMPACT_LAYOUT_QUERY);
    const handleChange = () => {
      setIsCompact(media.matches);
      if (!media.matches) setNavOpen(false);
    };
    handleChange();
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  // New page: start at the top and close the drawer / account menu (not on first load, so a
  // browser reload keeps its restored scroll position).
  const lastPathnameRef = useRef(location.pathname);
  useEffect(() => {
    if (lastPathnameRef.current === location.pathname) return;
    lastPathnameRef.current = location.pathname;
    window.scrollTo(0, 0);
    setNavOpen(false);
    setAccountMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.title = `${currentTool.title} · ${APP_TITLE}`;
  }, [currentTool.title]);

  // Warm all page chunks shortly after start so pages still open if the connection drops later.
  useEffect(() => {
    const timer = window.setTimeout(preloadAllPages, 4000);
    return () => window.clearTimeout(timer);
  }, []);

  // Drawer open: lock page scroll and move focus into the drawer.
  useEffect(() => {
    if (!drawerActive) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerCloseRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [drawerActive]);

  const closeNav = (returnFocus: boolean) => {
    setNavOpen(false);
    if (returnFocus) window.requestAnimationFrame(() => menuButtonRef.current?.focus());
  };

  const navOpenRef = useRef(navOpen);
  navOpenRef.current = navOpen;
  const accountMenuOpenRef = useRef(accountMenuOpen);
  accountMenuOpenRef.current = accountMenuOpen;

  // Escape closes the drawer / account menu (dialogs handle their own Escape). Ctrl+K / Cmd+K opens the palette.
  useEffect(() => {
    if (!user) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => {
          if (open) return false;
          if (isAnyModalOpen()) return open;
          return true;
        });
        setNavOpen(false);
        setAccountMenuOpen(false);
        return;
      }
      if (event.key !== 'Escape' || isAnyModalOpen()) return;
      if (accountMenuOpenRef.current) {
        setAccountMenuOpen(false);
        return;
      }
      if (navOpenRef.current) {
        setNavOpen(false);
        window.requestAnimationFrame(() => menuButtonRef.current?.focus());
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [user]);

  // Runs after Modal's own focus handling, so the name field gets focus.
  useEffect(() => {
    if (!nameDialogOpen) return;
    nameInputRef.current?.focus();
    nameInputRef.current?.select();
  }, [nameDialogOpen]);

  const openPalette = () => {
    setNavOpen(false);
    setAccountMenuOpen(false);
    setPaletteOpen(true);
  };

  const openPasswordDialog = () => {
    setAccountMenuOpen(false);
    if (!user?.email?.trim()) {
      showToast({ message: 'Şifre değiştirme bağlantısı için oturum e-postası bulunamadı.', tone: 'error' });
      return;
    }
    setPasswordDialogOpen(true);
  };

  const handlePasswordChange = async () => {
    const email = user?.email?.trim();
    if (!email || passwordSending) return;
    setPasswordSending(true);
    try {
      await resetPassword(email);
      setPasswordDialogOpen(false);
      showToast({ message: 'Şifre değiştirme bağlantısı e-posta adresinize gönderildi.', tone: 'success' });
    } catch (error: unknown) {
      showToast({ message: mapFirebaseAuthError(error), tone: 'error' });
    } finally {
      setPasswordSending(false);
    }
  };

  const handleLogout = async () => {
    setAccountMenuOpen(false);
    try {
      await logout();
    } catch (error) {
      showToast({ message: error instanceof Error ? error.message : 'Çıkış yapılamadı.', tone: 'error' });
    }
  };

  const openNameDialog = () => {
    setAccountMenuOpen(false);
    setNameDraft(localStorage.getItem(HOME_USER_NAME_KEY) || user?.displayName || '');
    setNameError('');
    setNameDialogOpen(true);
  };

  const handleProfileNameChange = async (event: FormEvent) => {
    event.preventDefault();
    if (nameSaving) return;
    const normalizedName = nameDraft.trim().replace(/\s+/g, ' ');
    if (!normalizedName) {
      setNameError('Ad alanı boş olamaz.');
      return;
    }

    setNameSaving(true);
    try {
      await updateProfileName(normalizedName);
      setNameDialogOpen(false);
      showToast({ message: 'Adınız güncellendi.', tone: 'success' });
    } catch (error: unknown) {
      setNameError(error instanceof Error ? error.message : 'Adınız güncellenemedi.');
    } finally {
      setNameSaving(false);
    }
  };

  if (loading) {
    return <div className="centered">Yükleniyor...</div>;
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  const syncNeedsAttention = Boolean(syncError) || !isOnline;

  return (
    <div className={drawerActive ? 'app-shell nav-open' : 'app-shell'}>
      <header className="mobile-topbar" inert={drawerActive || undefined}>
        <Link to="/home" className="mobile-topbar-logo" aria-label="Anasayfaya git">
          <span className="sidebar-logo" aria-hidden="true" />
        </Link>
        <div className="mobile-topbar-title">{currentTool.title}</div>
        <button type="button" className="mobile-topbar-btn" aria-label="Araçlarda ara" onClick={openPalette}>
          <ToolIcon name="search" className="tool-icon" />
        </button>
        <button
          ref={menuButtonRef}
          type="button"
          className={syncNeedsAttention ? 'mobile-topbar-btn has-alert' : 'mobile-topbar-btn'}
          aria-label={navOpen ? 'Menüyü kapat' : 'Menüyü aç'}
          aria-expanded={navOpen}
          aria-controls="app-sidebar"
          onClick={() => setNavOpen((open) => !open)}
        >
          <ToolIcon name="menu" className="tool-icon" />
        </button>
      </header>
      {drawerActive ? <div className="sidebar-backdrop" aria-hidden="true" onClick={() => closeNav(true)} /> : null}
      <aside id="app-sidebar" className={navOpen ? 'sidebar open' : 'sidebar'} aria-label="Gezinme menüsü">
        <button ref={drawerCloseRef} type="button" className="sidebar-close-btn" aria-label="Menüyü kapat" onClick={() => closeNav(true)}>
          <ToolIcon name="close" className="tool-icon" />
        </button>
        <div className="brand">
          <Link to="/home" className="brand-home-link" aria-label="Anasayfaya git" onClick={() => setNavOpen(false)}>
            <div className="logo-frame brand-mark">
              <span className="sidebar-logo" role="img" aria-label="Logo" />
            </div>
          </Link>
        </div>
        <button type="button" className="sidebar-search-btn" onClick={openPalette}>
          <ToolIcon name="search" className="tool-icon" />
          <span>Araç ara</span>
          <kbd>{isMacPlatform ? '⌘ K' : 'Ctrl K'}</kbd>
        </button>
        <nav className="sidebar-nav" aria-label="Araçlar">
          {navSections.map((section) => (
            <div key={section.label} className="sidebar-nav-group" role="group" aria-label={section.label}>
              <div className="sidebar-section-label" aria-hidden="true">{section.label}</div>
              {section.items.map((tool) => {
                const active = location.pathname === tool.path;
                return (
                  <Link
                    key={tool.path}
                    to={tool.path}
                    className={active ? 'nav-link active' : 'nav-link'}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setNavOpen(false)}
                  >
                    <span className="nav-link-head">
                      <span className="nav-link-icon"><ToolIcon name={tool.icon} className="tool-icon" /></span>
                      <span className="nav-link-title">{tool.title}</span>
                    </span>
                    <span className="nav-link-description">{tool.description}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="sidebar-actions">
            <button onClick={() => syncNow()} className="secondary-btn" disabled={syncing}>
              {syncing ? 'Senkronlanıyor...' : 'Şimdi Senkronla'}
            </button>
            <Link
              to="/yedekler"
              className={`sync-status-box ${syncError || !isOnline ? 'warning' : ''}`}
              title="Senkron merkezini aç"
              onClick={() => setNavOpen(false)}
            >
              <span className="sync-status-line">
                <span className="sync-status-dot" />
                {isOnline ? (pendingSyncCount > 0 ? `${pendingSyncCount} değişiklik bekliyor` : 'Bulutla güncel') : 'Çevrimdışı'}
              </span>
              <span>{syncError || (lastSyncAt ? `Son senkron: ${new Date(lastSyncAt).toLocaleString('tr-TR')}` : 'Henüz senkron bilgisi yok')}</span>
            </Link>
            <div className="account-menu-wrap" ref={accountMenuRef}>
              <button
                onClick={() => setAccountMenuOpen((prev) => !prev)}
                className={accountMenuOpen ? 'secondary-btn account-menu-trigger open' : 'secondary-btn account-menu-trigger'}
                aria-expanded={accountMenuOpen}
              >
                <span>Hesap</span>
                <span className="account-menu-chevron" aria-hidden="true">▾</span>
              </button>
              {accountMenuOpen ? (
                <div className="account-menu-panel">
                  <div className="account-menu-name">{localStorage.getItem(HOME_USER_NAME_KEY) || user?.displayName || 'Ad belirlenmedi'}</div>
                  <div className="account-menu-email">{user?.email || 'Oturum açık'}</div>
                  <button onClick={openNameDialog} className="account-menu-item">Adı Düzenle</button>
                  <button onClick={openPasswordDialog} className="account-menu-item">Şifre Değiştir</button>
                  <button onClick={() => void handleLogout()} className="account-menu-item danger">Çıkış Yap</button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </aside>
      <main className="content" inert={drawerActive || undefined}>
        <div className="content-inner">
          {location.pathname !== '/home' ? (
            <div className="page-banner">
              <div className="page-banner-icon"><ToolIcon name={currentTool.icon} className="tool-icon" /></div>
              <div>
                <h1 className="page-banner-title">{currentTool.title}</h1>
                <p className="page-banner-copy">{currentTool.description}</p>
              </div>
            </div>
          ) : null}
          {!emailVerified && user.email ? (
            <div className="verify-banner" role="status">
              <span><strong>E-postanı doğrula:</strong> çeviri, AhmetGPT, film arama ve hava durumu için gerekecek ({user.email}).</span>
              <span className="verify-banner-actions">
                <button
                  type="button"
                  className="secondary-btn home-btn slim"
                  disabled={verifyBusy}
                  onClick={() => {
                    setVerifyBusy(true);
                    sendVerificationEmail()
                      .then(() => showToast({ message: 'Doğrulama e-postası gönderildi. Gelen kutunu (ve spam klasörünü) kontrol et.', tone: 'success' }))
                      .catch((error: unknown) => showToast({ message: mapFirebaseAuthError(error), tone: 'error' }))
                      .finally(() => setVerifyBusy(false));
                  }}
                >
                  E-posta gönder
                </button>
                <button
                  type="button"
                  className="home-text-btn"
                  disabled={verifyBusy}
                  onClick={() => {
                    setVerifyBusy(true);
                    refreshEmailVerification()
                      .then((verified) => showToast({ message: verified ? 'E-posta doğrulandı, teşekkürler!' : 'Henüz doğrulanmamış görünüyor; e-postadaki bağlantıya tıkladın mı?', tone: verified ? 'success' : 'info' }))
                      .catch(() => showToast({ message: 'Kontrol edilemedi; internet bağlantını kontrol et.', tone: 'error' }))
                      .finally(() => setVerifyBusy(false));
                  }}
                >
                  Doğruladım
                </button>
              </span>
            </div>
          ) : null}
          <RouteErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<PageFallback />}>
              <Routes key={pageRemountKey}>
                <Route path="/" element={<Navigate to="/home" replace />} />
                <Route path="/home" element={<HomePage />} />
                <Route path="/yedekler" element={<BackupsPage />} />
                <Route path="/takvim" element={<TakvimPage />} />
                <Route path="/arsiv" element={<ArsivPage />} />
                <Route path="/ortalama" element={<OrtalamaPage />} />
                <Route path="/tts" element={<TtsPage />} />
                <Route path="/cekilis" element={<CekilisPage />} />
                <Route path="/sinema" element={<SinemaPage />} />
                <Route path="/kitaplik" element={<KitaplikPage />} />
                <Route path="/metinanaliz" element={<MetinAnalizPage />} />
                <Route path="/kredi-karti-asgari" element={<KrediKartiAsgariPage />} />
                <Route path="/kredi-karti-gecikme" element={<KrediKartiGecikmePage />} />
                <Route path="/taksitli-nakit-avans" element={<TaksitliNakitAvansPage />} />
                <Route path="/borc-hesaplayici" element={<DebtPlannerPage />} />
                <Route path="/altin-doviz" element={<AltinDovizPage />} />
                <Route path="/ceviri" element={<CeviriPage />} />
                <Route path="/ahmetgpt" element={<AhmetGptPage />} />
                <Route path="/notdefteri" element={<NotDefteriPage />} />
                <Route path="*" element={<Navigate to="/home" replace />} />
              </Routes>
            </Suspense>
          </RouteErrorBoundary>
        </div>
      </main>

      <CalendarReminderHost />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />

      <Modal
        open={nameDialogOpen}
        title="Adı Düzenle"
        onClose={() => {
          if (!nameSaving) setNameDialogOpen(false);
        }}
        disableBackdropClose
      >
        <form id="profile-name-form" className="account-dialog-form" onSubmit={(event) => void handleProfileNameChange(event)}>
          <label className="account-dialog-field">
            <span>Ana sayfada görünecek adınız</span>
            <input
              ref={nameInputRef}
              type="text"
              className="text-input"
              value={nameDraft}
              maxLength={60}
              autoComplete="name"
              onChange={(event) => {
                setNameDraft(event.target.value);
                if (nameError) setNameError('');
              }}
              aria-invalid={nameError ? true : undefined}
            />
          </label>
          {nameError ? <p className="account-dialog-error" role="alert">{nameError}</p> : null}
          <div className="ui-modal-actions">
            <button type="button" className="secondary-btn" onClick={() => setNameDialogOpen(false)} disabled={nameSaving}>Vazgeç</button>
            <button type="submit" className="primary-btn" disabled={nameSaving}>{nameSaving ? 'Kaydediliyor...' : 'Kaydet'}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={passwordDialogOpen}
        title="Şifre Değiştir"
        onClose={() => {
          if (!passwordSending) setPasswordDialogOpen(false);
        }}
        actions={
          <>
            <button type="button" className="secondary-btn" onClick={() => setPasswordDialogOpen(false)} disabled={passwordSending}>Vazgeç</button>
            <button type="button" className="primary-btn" onClick={() => void handlePasswordChange()} disabled={passwordSending}>
              {passwordSending ? 'Gönderiliyor...' : 'Bağlantıyı Gönder'}
            </button>
          </>
        }
      >
        <p className="muted">
          Şifre değiştirme bağlantısı <strong>{user.email}</strong> adresine gönderilecek. E-postadaki bağlantıyla yeni şifreni belirleyebilirsin.
        </p>
      </Modal>
    </div>
  );
}
