import { useEffect, useMemo, useRef, useState } from 'react';
import {
  loadJson,
  ORTALAMA_FINAL_YUZDE_KEY,
  ORTALAMA_MIN_FINAL_GRADE_KEY,
  ORTALAMA_PASSING_AVERAGE_KEY,
  ORTALAMA_VIZE_YUZDE_KEY,
  saveJson,
} from '../app/shared';
import { formatNumberTr } from '../app/numberFormat';
import { AgnoPanel, BandEditor } from './finance/AgnoPanel';
import { Explain, Field, FinanceCard, Kpi, Note } from './finance/FinanceUi';
import {
  buildRequirementTable,
  evaluateCourse,
  getBands,
  letterForScore,
  normalizeAgnoState,
  parseGradeNumber,
  requiredFinalForPass,
  validateCourseSettings,
  type AgnoState,
  type CourseSettings,
  type Requirement,
} from './finance/gradeMath';

const AGNO_KEY = '@OrtalamaApp:agno';
const TAB_KEY = 'ahmetWeb:ortalamaTab';

const readSetting = (key: string, fallback: string) => {
  const value = localStorage.getItem(key);
  return value === null ? fallback : value;
};

/** Persists a synced setting only when the text is valid (invalid text stays local to the form). */
function usePersistedSetting(key: string, text: string, valid: boolean) {
  useEffect(() => {
    if (!valid) return;
    const value = text.trim();
    if (localStorage.getItem(key) !== value) localStorage.setItem(key, value);
  }, [key, text, valid]);
}

export const formatGrade = (value: number) => formatNumberTr(value, 2);

export function describeRequirement(requirement: Requirement): { value: string; note: string; tone?: 'good' | 'bad' } {
  if (requirement.status === 'noFinalWeight') return { value: '--', note: 'Final ağırlığı 0; finalle değişmez.' };
  if (requirement.status === 'impossible') return { value: 'Mümkün değil', note: `Finalden 100 alsan bile ortalama ${formatGrade(requirement.maxAverage)} olur.`, tone: 'bad' };
  if (requirement.status === 'already') {
    return requirement.onlyMinFinal
      ? { value: formatGrade(requirement.value as number), note: 'Ortalama koşulu zaten sağlanıyor; yalnızca minimum final gerekli.', tone: 'good' }
      : { value: '0', note: 'Final 0 yeter — zaten geçiyorsun.', tone: 'good' };
  }
  return { value: formatGrade(requirement.value as number), note: requirement.onlyMinFinal ? 'Minimum final notu belirleyici.' : 'En az bu not (yukarı yuvarlandı).' };
}

export function OrtalamaPage() {
  const [tab, setTab] = useState<'course' | 'agno'>(() => {
    try {
      return sessionStorage.getItem(TAB_KEY) === 'agno' ? 'agno' : 'course';
    } catch {
      return 'course';
    }
  });
  const [agno, setAgno] = useState<AgnoState>(() => normalizeAgnoState(loadJson<unknown>(AGNO_KEY, {})));
  const firstSaveRef = useRef(true);

  useEffect(() => {
    try {
      sessionStorage.setItem(TAB_KEY, tab);
    } catch {
      // ignore
    }
  }, [tab]);

  // Only user edits are written; opening the page never rewrites (and re-syncs) the stored value.
  useEffect(() => {
    if (firstSaveRef.current) {
      firstSaveRef.current = false;
      return;
    }
    saveJson(AGNO_KEY, agno);
  }, [agno]);

  return (
    <section className="finance-page">
      <div className="home-pill-row finance-tabs" role="tablist" aria-label="Ortalama araçları">
        <button type="button" role="tab" aria-selected={tab === 'course'} className={`home-pill${tab === 'course' ? ' active' : ''}`} onClick={() => setTab('course')}>Ders ortalaması</button>
        <button type="button" role="tab" aria-selected={tab === 'agno'} className={`home-pill${tab === 'agno' ? ' active' : ''}`} onClick={() => setTab('agno')}>AGNO (dönem / genel)</button>
      </div>
      {tab === 'course' ? <CourseCalculator agno={agno} onAgnoChange={setAgno} /> : <AgnoPanel state={agno} onChange={setAgno} />}
    </section>
  );
}

function CourseCalculator({ agno, onAgnoChange }: { agno: AgnoState; onAgnoChange: (producer: (state: AgnoState) => AgnoState) => void }) {
  const [vize, setVize] = useState('');
  const [final, setFinal] = useState('');
  const [vizeYuzde, setVizeYuzde] = useState(() => readSetting(ORTALAMA_VIZE_YUZDE_KEY, '40'));
  const [finalYuzde, setFinalYuzde] = useState(() => readSetting(ORTALAMA_FINAL_YUZDE_KEY, '60'));
  const [passingAverage, setPassingAverage] = useState(() => readSetting(ORTALAMA_PASSING_AVERAGE_KEY, '60'));
  const [minFinalGrade, setMinFinalGrade] = useState(() => readSetting(ORTALAMA_MIN_FINAL_GRADE_KEY, '50'));

  const validation = validateCourseSettings({ midterm: vizeYuzde, final: finalYuzde, passMark: passingAverage, minFinal: minFinalGrade });
  usePersistedSetting(ORTALAMA_VIZE_YUZDE_KEY, vizeYuzde, validation.midtermPercent !== null);
  usePersistedSetting(ORTALAMA_FINAL_YUZDE_KEY, finalYuzde, validation.finalPercent !== null);
  usePersistedSetting(ORTALAMA_PASSING_AVERAGE_KEY, passingAverage, validation.passMark !== null);
  usePersistedSetting(ORTALAMA_MIN_FINAL_GRADE_KEY, minFinalGrade, validation.minFinal !== undefined);

  const settings: CourseSettings | null =
    validation.midtermPercent !== null && validation.finalPercent !== null && validation.passMark !== null && validation.minFinal !== undefined
      ? { midtermPercent: validation.midtermPercent, finalPercent: validation.finalPercent, passMark: validation.passMark, minFinal: validation.minFinal }
      : null;

  const gradeError = (text: string) => {
    if (!text.trim()) return undefined;
    const value = parseGradeNumber(text);
    return Number.isFinite(value) && value >= 0 && value <= 100 ? undefined : 'Not 0–100 arasında olmalı.';
  };
  const vizeError = gradeError(vize);
  const finalError = gradeError(final);
  const midterm = vize.trim() && !vizeError ? parseGradeNumber(vize) : null;
  const finalValue = final.trim() && !finalError ? parseGradeNumber(final) : null;
  const bands = getBands(agno);

  const evaluation = settings && midterm !== null && finalValue !== null ? evaluateCourse(midterm, finalValue, settings) : null;
  const requirement = settings && midterm !== null ? requiredFinalForPass(midterm, settings) : null;
  const table = useMemo(() => (settings && midterm !== null ? buildRequirementTable(midterm, settings, bands) : []), [settings?.midtermPercent, settings?.finalPercent, settings?.passMark, settings?.minFinal, midterm, bands]);
  const requirementInfo = requirement ? describeRequirement(requirement) : null;
  const letter = evaluation && !evaluation.belowMinFinal ? letterForScore(evaluation.average, bands) : evaluation ? bands[bands.length - 1] : null;

  const failReasons = evaluation && !evaluation.passed
    ? [
        evaluation.belowAverage ? `ortalama ${formatGrade(evaluation.average)}, geçme notu ${formatNumberTr(settings?.passMark ?? 0)} altında` : null,
        evaluation.belowMinFinal ? `final notu minimum ${formatNumberTr(settings?.minFinal ?? 0)} altında` : null,
      ].filter(Boolean)
    : [];

  return (
    <>
      <div className="finance-kpis wide">
        <Kpi label="Ortalama" value={evaluation ? formatGrade(evaluation.average) : '--'} sub={letter ? `Harf: ${letter.letter}` : 'Vize ve finali gir'} tone="accent" />
        <Kpi
          label="Durum"
          value={evaluation ? (evaluation.passed ? 'GEÇTİN' : 'KALDIN') : '--'}
          sub={evaluation ? (evaluation.passed ? 'Tüm koşullar sağlandı' : `Neden: ${failReasons.join(' ve ')}`) : 'Canlı hesaplanır'}
          tone={evaluation ? (evaluation.passed ? 'good' : 'bad') : undefined}
        />
        <Kpi label="Geçmek için final" value={requirementInfo ? requirementInfo.value : '--'} sub={requirementInfo ? requirementInfo.note : 'Vize notunu gir'} tone={requirementInfo?.tone} />
      </div>

      <div className="finance-layout">
        <FinanceCard title="Notlar" icon="calculator">
          <div className="finance-form-grid two">
            <Field label="Vize notu" hint="0–100" error={vizeError}>
              <input className="text-input home-input" inputMode="decimal" value={vize} onChange={(event) => setVize(event.target.value)} placeholder="Örn: 46" />
            </Field>
            <Field label="Final notu" hint="Boş bırakırsan gereken final hesaplanır." error={finalError}>
              <input className="text-input home-input" inputMode="decimal" value={final} onChange={(event) => setFinal(event.target.value)} placeholder="Örn: 66" />
            </Field>
          </div>
          {!settings ? <Note tone="warn">Ağırlık ve geçme ayarlarında hata var; düzeltene kadar hesaplanmaz ve kaydedilmez.</Note> : null}
          {evaluation ? (
            <div className={`finance-verdict ${evaluation.passed ? 'good' : 'bad'}`} role="status">
              <strong>Ortalama {formatGrade(evaluation.average)} — {evaluation.passed ? 'GEÇTİNİZ' : 'KALDINIZ'}</strong>
              {!evaluation.passed ? <span>Neden: {failReasons.join(' ve ')}.</span> : null}
            </div>
          ) : null}
          {table.length ? (
            <div className="finance-table-wrap">
              <table className="finance-table finance-stack-table">
                <caption>Hangi not için finalden kaç almalıyım?</caption>
                <thead><tr><th>Hedef</th><th>Gereken ortalama</th><th>Gereken final</th><th>Not</th></tr></thead>
                <tbody>
                  {table.map((row) => {
                    const info = describeRequirement(row.requirement);
                    return (
                      <tr key={row.key} className={row.kind === 'pass' ? 'active' : undefined}>
                        <th scope="row">{row.kind === 'makeup' ? 'Bütünleme (final yerine)' : row.label}</th>
                        {/* data-label: column name shown in the stacked phone layout (finance.css). */}
                        <td data-label="Gereken ortalama">{formatNumberTr(row.target)}</td>
                        <td data-label="Gereken final"><strong className={info.tone ? `finance-tone-${info.tone}` : undefined}>{info.value}</strong></td>
                        <td className="finance-cell-note">{row.kind === 'makeup' ? 'Bütünleme notu finalin yerine geçer; aynı koşul geçerli.' : info.note}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
          <Explain title="Nasıl hesaplanıyor?">
            <ul className="finance-list">
              <li>Ortalama = vize × vize ağırlığı + final × final ağırlığı (ağırlıklar yüzde; toplamlarının 100 olması gerekmez).</li>
              <li>Gereken final = (geçme notu − vize katkısı) ÷ final ağırlığı, iki ondalığa <strong>yukarı</strong> yuvarlanır.</li>
              <li>Minimum final notu varsa tüm satırlarda en az o kadar gerekir; altında kalan final dersi geçirmez.</li>
              <li>Harf aralıkları aşağıdan düzenlenebilir; AGNO sekmesiyle ortak kullanılır.</li>
            </ul>
          </Explain>
        </FinanceCard>

        <FinanceCard title="Ağırlıklar ve geçme koşulu" icon="spark">
          <div className="finance-form-grid two">
            <Field label="Vize etkisi (%)" error={validation.errors.midterm}>
              <input className="text-input home-input" inputMode="decimal" value={vizeYuzde} onChange={(event) => setVizeYuzde(event.target.value)} placeholder="Örn: 40" />
            </Field>
            <Field label="Final etkisi (%)" error={validation.errors.final}>
              <input className="text-input home-input" inputMode="decimal" value={finalYuzde} onChange={(event) => setFinalYuzde(event.target.value)} placeholder="Örn: 60" />
            </Field>
            <Field label="Geçme notu" hint="0–100" error={validation.errors.passMark}>
              <input className="text-input home-input" inputMode="decimal" value={passingAverage} onChange={(event) => setPassingAverage(event.target.value)} placeholder="Örn: 60" />
            </Field>
            <Field label="Minimum final notu" hint="Opsiyonel; boş = kural yok." error={validation.errors.minFinal}>
              <input className="text-input home-input" inputMode="decimal" value={minFinalGrade} onChange={(event) => setMinFinalGrade(event.target.value)} placeholder="Örn: 50" />
            </Field>
          </div>
          <p className="finance-muted">Ayarlar geçerli olduğunda otomatik kaydedilir ve mobil uygulamayla eşitlenir.</p>
          <Explain title="Harf notu aralıkları">
            <BandEditor state={agno} onChange={onAgnoChange} />
          </Explain>
        </FinanceCard>
      </div>
    </>
  );
}
