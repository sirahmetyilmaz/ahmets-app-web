import { Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router';
import { useAuth } from '../authContext';
import { tools, ToolIcon, HOME_USER_NAME_KEY, mapFirebaseAuthError } from '../app/shared';
import type { ToolDefinition } from '../app/shared';

import { recordRecentTool, toggleFavoriteSlug, toolSlug, useQuickAccess } from '../quickAccess';
import { CalendarReminderHost } from './CalendarReminderHost';
import { CommandPalette } from './CommandPalette';
import { lazyPage, PageFallback, preloadAllPages, RouteErrorBoundary } from './RouteLoading';
import { useToast } from './Toast';

// Route pages are code-split; each loads the first time its route is opened.
const AyarlarPage = lazyPage(() => import('../pages/AyarlarPage'), 'AyarlarPage');
const AhmetGptPage =lazyPage(() => import('../pages/AhmetGptPage'), 'AhmetGptPage');
const ArsivPage = lazyPage(() => import('../pages/ArsivPage'), 'ArsivPage');
const BackupsPage = lazyPage(() => import('../pages/BackupsPage'), 'BackupsPage');
const CeviriPage = lazyPage(() => import('../pages/CeviriPage'), 'CeviriPage');
const CekilisPage = lazyPage(() => import('../pages/CekilisPage'), 'CekilisPage');
const HomePage = lazyPage(() => import('../pages/HomePage'), 'HomePage');
const KitaplikPage = lazyPage(() => import('../pages/KitaplikPage'), 'KitaplikPage');
const OyunlarPage = lazyPage(() => import('../pages/OyunlarPage'), 'OyunlarPage');
const KrediKartiAsgariPage = lazyPage(() => import('../pages/FinancePages'), 'KrediKartiAsgariPage');
const KrediKartiGecikmePage = lazyPage(() => import('../pages/FinancePages'), 'KrediKartiGecikmePage');
const TaksitliNakitAvansPage = lazyPage(() => import('../pages/FinancePages'), 'TaksitliNakitAvansPage');
const DebtPlannerPage = lazyPage(() => import('../pages/DebtPlannerPage'), 'DebtPlannerPage');
const AltinDovizPage = lazyPage(() => import('../pages/AltinDovizPage'), 'AltinDovizPage');
const BorsaPage = lazyPage(() => import('../pages/BorsaPage'), 'BorsaPage');
const ParaPage = lazyPage(() => import('../pages/ParaPage'), 'ParaPage');
const YatirimPage = lazyPage(() => import('../pages/YatirimPage'), 'YatirimPage');
const AliskanliklarPage = lazyPage(() => import('../pages/AliskanliklarPage'), 'AliskanliklarPage');
const HatirlaticilarPage = lazyPage(() => import('../pages/HatirlaticilarPage'), 'HatirlaticilarPage');
const TariflerPage = lazyPage(() => import('../pages/TariflerPage'), 'TariflerPage');
const AlisverisPage = lazyPage(() => import('../pages/AlisverisPage'), 'AlisverisPage');
const SeyahatPage = lazyPage(() => import('../pages/SeyahatPage'), 'SeyahatPage');
const HediyelerPage = lazyPage(() => import('../pages/HediyelerPage'), 'HediyelerPage');
const MetinAnalizPage = lazyPage(() => import('../pages/MetinAnalizPage'), 'MetinAnalizPage');
const NotDefteriPage = lazyPage(() => import('../pages/NotDefteriPage'), 'NotDefteriPage');
const OrtalamaPage = lazyPage(() => import('../pages/OrtalamaPage'), 'OrtalamaPage');
const SinemaPage = lazyPage(() => import('../pages/SinemaPage'), 'SinemaPage');
const TakvimPage = lazyPage(() => import('../pages/TakvimPage'), 'TakvimPage');
const TtsPage = lazyPage(() => import('../pages/TtsPage'), 'TtsPage');

// Synced storage keys each page reads (key prefixes). Routes not listed remount on any change.
const ROUTE_DATA_KEY_PREFIXES: Record<string, string[]> = {
  '/home': ['@HomeScreen:', '@TakvimScreen:', '@Settings:', '@Sinema:list', '@Kitaplik:books', '@Habits:', '@Reminders:', '@Money:'],
  '/yedekler': [],
  '/ayarlar': [],
  '/takvim': ['@TakvimScreen:', '@Settings:'],
  '/ortalama': ['@OrtalamaApp:'],
  '/tts': ['@TtsScreen:'],
  '/cekilis': ['@Cekilis:', '@Sinema:list'],
  '/sinema': ['@Sinema:'],
  '/kitaplik': ['@Kitaplik:'],
  '/oyunlar': ['@Games:'],
  '/metinanaliz': ['@MetinAnaliz:'],
  '/kredi-karti-asgari': ['@Finance:'],
  '/kredi-karti-gecikme': ['@Finance:'],
  '/taksitli-nakit-avans': ['@Finance:'],
  '/borc-hesaplayici': ['@Finance:debtPlanner', '@Money:'],
  '/altin-doviz': ['@Wallet:'],
  '/borsa': ['@Stocks:'],
  '/para': ['@Money:', '@Finance:debtPlanner'],
  '/yatirim': [],
  '/aliskanliklar': ['@Habits:'],
  '/hatirlaticilar': ['@Reminders:'],
  '/tarifler': ['@Recipes:', '@Shopping:'],
  '/alisveris': ['@Shopping:', '@Recipes:'],
  '/seyahat': ['@Travel:'],
  '/hediyeler': ['@Gifts:', '@TakvimScreen:fixedAnnualEvents'],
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
const NAV_GROUPS: NonNullable<ToolDefinition['group']>[] = ['Günlük', 'Yaşam', 'Medya', 'Dil', 'Hesap', 'Veri'];
const navSections = [
  ...NAV_GROUPS.map((label) => ({ label, items: tools.filter((tool) => tool.group === label) })),
  { label: 'Diğer', items: tools.filter((tool) => !tool.group || !NAV_GROUPS.includes(tool.group)) },
].filter((section) => section.items.length > 0);

// Each group's colour token (base.css). Drives the section dot and the item icons.
const GROUP_COLOR_VAR: Record<string, string> = {
  'Günlük': 'var(--g-gunluk)',
  'Yaşam': 'var(--g-yasam)',
  'Medya': 'var(--g-medya)',
  'Dil': 'var(--g-dil)',
  'Hesap': 'var(--g-hesap)',
  'Veri': 'var(--g-veri)',
};
const groupStyle = (group?: string) => ({ '--g': (group && GROUP_COLOR_VAR[group]) || 'var(--accent)' }) as CSSProperties;

// Desktop-only rail mode. A device-local UI preference (never synced); written only when the user toggles it.
const SIDEBAR_COLLAPSED_KEY = 'ui:sidebarCollapsed';
const readSidebarCollapsed = () => {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
};

const isMacPlatform = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
const matchesCompactLayout = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(COMPACT_LAYOUT_QUERY).matches;
// Shared Modal plus the pages' own inline dialogs (Takvim panels, date pickers, countdown picker).
const isAnyModalOpen = () => Boolean(document.querySelector('.ui-modal-backdrop, .inline-modal-overlay'));

export function ProtectedLayout() {
  const { user, loading, logout, syncNow, syncing, dataChange, lastSyncAt, pendingSyncCount, syncError, isOnline, emailVerified, sendVerificationEmail, refreshEmailVerification } = useAuth();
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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
  // The drawer (compact layout) always shows the full menu.
  const railMode = sidebarCollapsed && !isCompact;
  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((value) => {
      const next = !value;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // Storage blocked: the toggle still works for this visit.
      }
      return next;
    });
  };
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerCloseRef = useRef<HTMLButtonElement | null>(null);

  const [paletteOpen, setPaletteOpen] = useState(false);

  // Sidebar: favourites on top (user order); each group sorted by most recently used (device-local list).
  // The order only changes when the recent list changes, i.e. after a route change, never mid-click.
  const { favoriteTools, favoriteSet, recentSlugs } = useQuickAccess();
  const recentRank = new Map(recentSlugs.map((slug, index) => [slug, index]));
  const sortedNavSections = navSections.map((section) => ({
    ...section,
    items: section.items
      .map((tool, index) => ({ tool, index, rank: tool.path === '/home' ? -1 : (recentRank.get(toolSlug(tool.path)) ?? Infinity) }))
      .sort((a, b) => (a.rank === b.rank ? a.index - b.index : a.rank - b.rank))
      .map((entry) => entry.tool),
  }));
  const renderNavItem = (tool: ToolDefinition) => {
    const active = location.pathname === tool.path;
    const slug = toolSlug(tool.path);
    const canPin = tool.path !== '/home';
    const pinned = favoriteSet.has(slug);
    return (
      <div key={tool.path} className="nav-item" style={groupStyle(tool.group)}>
        <Link
          to={tool.path}
          className={active ? 'nav-link active' : 'nav-link'}
          aria-current={active ? 'page' : undefined}
          aria-label={railMode ? tool.title : undefined}
          title={railMode ? tool.title : tool.description}
          onClick={() => setNavOpen(false)}
        >
          <span className="nav-link-icon"><ToolIcon name={tool.icon} className="tool-icon" /></span>
          <span className="nav-link-title">{tool.title}</span>
        </Link>
        {canPin ? (
          <button
            type="button"
            className={pinned ? 'nav-star active' : 'nav-star'}
            aria-pressed={pinned}
            aria-label={pinned ? `${tool.title} favorilerden kaldır` : `${tool.title} favorilere ekle`}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              toggleFavoriteSlug(slug);
            }}
          >
            {pinned ? '★' : '☆'}
          </button>
        ) : null}
      </div>
    );
  };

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
  // Recently used tools: device-local, never synced.
  useEffect(() => {
    recordRecentTool(location.pathname);
  }, [location.pathname]);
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

  const openPalette = () => {
    setNavOpen(false);
    setAccountMenuOpen(false);
    setPaletteOpen(true);
  };

  const handleLogout = async () => {
    setAccountMenuOpen(false);
    try {
      await logout();
    } catch (error) {
      showToast({ message: error instanceof Error ? error.message : 'Çıkış yapılamadı.', tone: 'error' });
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
    <div className={`app-shell${drawerActive ? ' nav-open' : ''}${railMode ? ' sidebar-collapsed' : ''}`}>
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
      <aside id="app-sidebar" className={`sidebar${navOpen ? ' open' : ''}${railMode ? ' collapsed' : ''}`} aria-label="Gezinme menüsü">
        <button ref={drawerCloseRef} type="button" className="sidebar-close-btn" aria-label="Menüyü kapat" onClick={() => closeNav(true)}>
          <ToolIcon name="close" className="tool-icon" />
        </button>
        <div className="brand">
          <Link to="/home" className="brand-home-link" aria-label="Anasayfaya git" onClick={() => setNavOpen(false)}>
            <span className="logo-frame brand-mark">
              <span className="sidebar-logo" role="img" aria-label="Logo" />
            </span>
            <span className="brand-name">{APP_TITLE}</span>
          </Link>
          <button
            type="button"
            className="sidebar-collapse-btn"
            aria-label={railMode ? 'Menüyü genişlet' : 'Menüyü daralt'}
            title={railMode ? 'Menüyü genişlet' : 'Menüyü daralt'}
            aria-pressed={railMode}
            onClick={toggleSidebarCollapsed}
          >
            <span aria-hidden="true">{railMode ? '»' : '«'}</span>
          </button>
        </div>
        <button type="button" className="sidebar-search-btn" onClick={openPalette} aria-label="Araç ara" title={railMode ? 'Araç ara' : undefined}>
          <ToolIcon name="search" className="tool-icon" />
          <span>Araç ara</span>
          <kbd>{isMacPlatform ? '⌘ K' : 'Ctrl K'}</kbd>
        </button>
        <nav className="sidebar-nav" aria-label="Araçlar">
          {favoriteTools.length > 0 ? (
            <div className="sidebar-nav-group" role="group" aria-label="Favoriler">
              <div className="sidebar-section-label" aria-hidden="true">
                <span className="sidebar-section-dot" />
                <span className="sidebar-section-text">Favoriler</span>
              </div>
              {favoriteTools.map(renderNavItem)}
            </div>
          ) : null}
          {sortedNavSections.map((section) => (
            <div key={section.label} className="sidebar-nav-group" role="group" aria-label={section.label} style={groupStyle(section.label)}>
              <div className="sidebar-section-label" aria-hidden="true">
                <span className="sidebar-section-dot" />
                <span className="sidebar-section-text">{section.label}</span>
              </div>
              {section.items.map(renderNavItem)}
            </div>
          ))}
        </nav>
        {railMode ? (
          <div className="sidebar-mini-footer">
            <Link
              to="/yedekler"
              className={syncNeedsAttention ? 'sidebar-mini-btn warning' : 'sidebar-mini-btn'}
              aria-label={isOnline ? (pendingSyncCount > 0 ? `${pendingSyncCount} değişiklik bekliyor` : 'Bulutla güncel') : 'Çevrimdışı'}
              title={isOnline ? (pendingSyncCount > 0 ? `${pendingSyncCount} değişiklik bekliyor` : 'Bulutla güncel') : 'Çevrimdışı'}
            >
              <ToolIcon name="cloud" className="tool-icon" />
              <span className="sync-status-dot" />
            </Link>
            <Link to="/ayarlar" className="sidebar-mini-btn" aria-label="Ayarlar" title="Ayarlar">
              <ToolIcon name="settings" className="tool-icon" />
            </Link>
          </div>
        ) : null}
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
                  <Link to="/ayarlar" className="account-menu-item" onClick={() => { setAccountMenuOpen(false); setNavOpen(false); }}>Ayarlar</Link>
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
            <div className="page-banner" style={groupStyle(currentTool.group)}>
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
                <Route path="/ayarlar" element={<AyarlarPage />} />
                <Route path="/takvim" element={<TakvimPage />} />
                <Route path="/arsiv" element={<ArsivPage />} />
                <Route path="/ortalama" element={<OrtalamaPage />} />
                <Route path="/tts" element={<TtsPage />} />
                <Route path="/cekilis" element={<CekilisPage />} />
                <Route path="/sinema" element={<SinemaPage />} />
                <Route path="/kitaplik" element={<KitaplikPage />} />
                <Route path="/oyunlar" element={<OyunlarPage />} />
                <Route path="/metinanaliz" element={<MetinAnalizPage />} />
                <Route path="/kredi-karti-asgari" element={<KrediKartiAsgariPage />} />
                <Route path="/kredi-karti-gecikme" element={<KrediKartiGecikmePage />} />
                <Route path="/taksitli-nakit-avans" element={<TaksitliNakitAvansPage />} />
                <Route path="/borc-hesaplayici" element={<DebtPlannerPage />} />
                <Route path="/altin-doviz" element={<AltinDovizPage />} />
                <Route path="/borsa" element={<BorsaPage />} />
                <Route path="/para" element={<ParaPage />} />
                <Route path="/yatirim" element={<YatirimPage />} />
                <Route path="/aliskanliklar" element={<AliskanliklarPage />} />
                <Route path="/hatirlaticilar" element={<HatirlaticilarPage />} />
                <Route path="/tarifler" element={<TariflerPage />} />
                <Route path="/alisveris" element={<AlisverisPage />} />
                <Route path="/seyahat" element={<SeyahatPage />} />
                <Route path="/hediyeler" element={<HediyelerPage />} />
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

    </div>
  );
}
