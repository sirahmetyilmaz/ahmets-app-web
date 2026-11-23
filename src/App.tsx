import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';

import { ProtectedLayout } from './components/ProtectedLayout';
import { LegalPage } from './pages/LegalPage';
import { LoginPage } from './pages/LoginPage';

export default function App() {
  const { pathname } = useLocation();

  // Protected pages set their own titles in ProtectedLayout.
  useEffect(() => {
    if (pathname === '/login') document.title = "Giriş · Ahmet's Web";
  }, [pathname]);

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/gizlilik" element={<LegalPage kind="privacy" />} />
      <Route path="/kosullar" element={<LegalPage kind="terms" />} />
      <Route path="/*" element={<ProtectedLayout />} />
    </Routes>
  );
}
