import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  LEGAL_CONTROLLER, LEGAL_UPDATED_AT, PRIVACY_SECTIONS, TERMS_SECTIONS,
} from '../legal/legalTexts';
import type { LegalSection } from '../legal/legalTexts';

type LegalKind = 'privacy' | 'terms';

const TITLES: Record<LegalKind, string> = {
  privacy: 'Aydınlatma Metni ve Gizlilik Politikası',
  terms: 'Kullanım Koşulları',
};

/** Public page (reachable without login) for the legal texts. */
export function LegalPage({ kind }: { kind: LegalKind }) {
  const sections: LegalSection[] = kind === 'privacy' ? PRIVACY_SECTIONS : TERMS_SECTIONS;
  const title = TITLES[kind];

  useEffect(() => {
    document.title = `${title} · Ahmet's Web`;
    window.scrollTo(0, 0);
  }, [title]);

  return (
    <div className="legal-wrap">
      <article className="legal-card">
        <nav className="legal-nav">
          <Link to="/home" className="link-btn">← Uygulamaya dön</Link>
          <span className="legal-switch">
            <Link to="/gizlilik" className={kind === 'privacy' ? 'active' : ''}>Gizlilik</Link>
            <Link to="/kosullar" className={kind === 'terms' ? 'active' : ''}>Koşullar</Link>
          </span>
        </nav>
        <h1>{title}</h1>
        <p className="legal-meta">Son güncelleme: {LEGAL_UPDATED_AT} · İletişim: <a href={`mailto:${LEGAL_CONTROLLER.email}`}>{LEGAL_CONTROLLER.email}</a></p>
        {sections.map((section) => (
          <section key={section.title} className="legal-section">
            <h2>{section.title}</h2>
            {section.paragraphs?.map((p) => <p key={p}>{p}</p>)}
            {section.bullets ? <ul>{section.bullets.map((b) => <li key={b}>{b}</li>)}</ul> : null}
            {section.after?.map((p) => <p key={p}>{p}</p>)}
          </section>
        ))}
      </article>
    </div>
  );
}
