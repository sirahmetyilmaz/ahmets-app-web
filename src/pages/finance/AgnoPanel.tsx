import { useState } from 'react';
import { ToolIcon } from '../../app/shared';
import { formatNumberTr } from '../../app/numberFormat';
import { useToast } from '../../components/Toast';
import { Explain, Field, FinanceCard, Kpi, Note } from './FinanceUi';
import { createId } from './financeMath';
import {
  calcAgno,
  DEFAULT_GRADE_BANDS,
  getBands,
  normalizeBands,
  parseGradeNumber,
  resolveCourseGrade,
  type AgnoCourse,
  type AgnoSemester,
  type AgnoState,
  type GradeBand,
} from './gradeMath';

type Producer = (producer: (state: AgnoState) => AgnoState) => void;

const formatGpa = (value: number | null) => (value === null ? '--' : formatNumberTr(value, 2));

export function AgnoPanel({ state, onChange }: { state: AgnoState; onChange: Producer }) {
  const { showToast } = useToast();
  const agno = calcAgno(state);
  const creditLabel = state.creditType === 'akts' ? 'AKTS' : 'Kredi';
  const [newSemesterName, setNewSemesterName] = useState('');

  const addSemester = () => {
    const name = newSemesterName.trim().slice(0, 80) || `${state.semesters.length + 1}. Dönem`;
    onChange((current) => ({ ...current, semesters: [...current.semesters, { id: createId('sem'), name, courses: [] }] }));
    setNewSemesterName('');
  };

  const updateSemester = (semesterId: string, producer: (semester: AgnoSemester) => AgnoSemester) =>
    onChange((current) => ({ ...current, semesters: current.semesters.map((semester) => (semester.id === semesterId ? producer(semester) : semester)) }));

  const deleteSemester = (semester: AgnoSemester) => {
    const index = state.semesters.findIndex((item) => item.id === semester.id);
    onChange((current) => ({ ...current, semesters: current.semesters.filter((item) => item.id !== semester.id) }));
    showToast({
      message: `“${semester.name}” silindi.`,
      action: {
        label: 'Geri al',
        onAction: () =>
          onChange((current) => {
            if (current.semesters.some((item) => item.id === semester.id)) return current;
            const semesters = [...current.semesters];
            semesters.splice(Math.min(Math.max(index, 0), semesters.length), 0, semester);
            return { ...current, semesters };
          }),
      },
    });
  };

  return (
    <>
      <div className="finance-kpis wide">
        <Kpi label="Genel AGNO" value={formatGpa(agno.cumulative.gpa)} sub={`${formatNumberTr(state.scale)} üzerinden`} tone="accent" />
        <Kpi label={`Toplam ${creditLabel}`} value={formatNumberTr(agno.cumulative.credits)} sub={`${agno.cumulative.counted} ders hesaba katıldı`} />
        <Kpi label="Dönem" value={String(state.semesters.length)} sub={agno.cumulative.skipped ? `${agno.cumulative.skipped} ders notu/kredisi eksik` : 'Tüm dersler geçerli'} tone={agno.cumulative.skipped ? 'warn' : undefined} />
      </div>

      <FinanceCard
        title="Dönemler"
        icon="calculator"
        actions={
          <div className="home-pill-row" role="radiogroup" aria-label="Kredi türü">
            <button type="button" role="radio" aria-checked={state.creditType !== 'akts'} className={`home-pill${state.creditType !== 'akts' ? ' active' : ''}`} onClick={() => onChange((current) => ({ ...current, creditType: 'kredi' }))}>Kredi</button>
            <button type="button" role="radio" aria-checked={state.creditType === 'akts'} className={`home-pill${state.creditType === 'akts' ? ' active' : ''}`} onClick={() => onChange((current) => ({ ...current, creditType: 'akts' }))}>AKTS</button>
          </div>
        }
      >
        <form className="finance-inline-form" onSubmit={(event) => { event.preventDefault(); addSemester(); }}>
          <input className="text-input home-input" value={newSemesterName} maxLength={80} onChange={(event) => setNewSemesterName(event.target.value)} placeholder={`Örn: ${state.semesters.length + 1}. Dönem`} aria-label="Yeni dönem adı" />
          <button type="submit" className="primary-btn home-btn">+ Dönem ekle</button>
        </form>
        {state.semesters.length === 0 ? (
          <div className="home-empty-state">
            <strong>Henüz dönem yok</strong>
            <span>Bir dönem ekle, derslerini kredi/AKTS ve harf ya da sayısal notla gir. Sayısal notlar harf aralıklarına göre çevrilir.</span>
          </div>
        ) : null}
        <Explain title="Harf notu aralıkları ve katsayılar">
          <BandEditor state={state} onChange={onChange} />
        </Explain>
      </FinanceCard>

      {state.semesters.map((semester) => (
        <SemesterCard
          key={semester.id}
          semester={semester}
          bands={agno.bands}
          gpa={agno.semesters.find((item) => item.id === semester.id)?.result}
          creditLabel={creditLabel}
          onChange={(producer) => updateSemester(semester.id, producer)}
          onDelete={() => deleteSemester(semester)}
          onDeletedCourse={(course, restore) => showToast({ message: `“${course.name}” silindi.`, action: { label: 'Geri al', onAction: restore } })}
        />
      ))}
    </>
  );
}

function SemesterCard({
  semester,
  bands,
  gpa,
  creditLabel,
  onChange,
  onDelete,
  onDeletedCourse,
}: {
  semester: AgnoSemester;
  bands: GradeBand[];
  gpa: ReturnType<typeof calcAgno>['semesters'][number]['result'] | undefined;
  creditLabel: string;
  onChange: (producer: (semester: AgnoSemester) => AgnoSemester) => void;
  onDelete: () => void;
  onDeletedCourse: (course: AgnoCourse, restore: () => void) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(semester.name);
  const [editing, setEditing] = useState<AgnoCourse | null>(null);

  const saveCourse = (course: AgnoCourse) => {
    onChange((current) => {
      const exists = current.courses.some((item) => item.id === course.id);
      return { ...current, courses: exists ? current.courses.map((item) => (item.id === course.id ? course : item)) : [...current.courses, course] };
    });
    setEditing(null);
  };

  const deleteCourse = (course: AgnoCourse) => {
    const index = semester.courses.findIndex((item) => item.id === course.id);
    onChange((current) => ({ ...current, courses: current.courses.filter((item) => item.id !== course.id) }));
    onDeletedCourse(course, () =>
      onChange((current) => {
        if (current.courses.some((item) => item.id === course.id)) return current;
        const courses = [...current.courses];
        courses.splice(Math.min(Math.max(index, 0), courses.length), 0, course);
        return { ...current, courses };
      })
    );
  };

  return (
    <FinanceCard
      title={semester.name}
      icon="books"
      actions={
        <>
          <span className="finance-chip ok">Dönem ortalaması {formatGpa(gpa?.gpa ?? null)}</span>
          <button type="button" className="secondary-btn home-btn slim" onClick={() => { setNameDraft(semester.name); setRenaming((value) => !value); }}>Adı değiştir</button>
          <button type="button" className="home-icon-btn subtle-danger" onClick={onDelete} aria-label={`${semester.name} dönemini sil`}><ToolIcon name="trash" className="tool-icon" /></button>
        </>
      }
    >
      {renaming ? (
        <form
          className="finance-inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            const name = nameDraft.trim().slice(0, 80);
            if (name) onChange((current) => ({ ...current, name }));
            setRenaming(false);
          }}
        >
          <input className="text-input home-input" value={nameDraft} maxLength={80} onChange={(event) => setNameDraft(event.target.value)} aria-label="Dönem adı" autoFocus />
          <button type="submit" className="primary-btn home-btn">Kaydet</button>
        </form>
      ) : null}

      {semester.courses.length ? (
        <div className="finance-table-wrap">
          <table className="finance-table finance-stack-table">
            <thead><tr><th>Ders</th><th>{creditLabel}</th><th>Not</th><th>Harf</th><th>Katsayı</th><th><span className="sr-only">İşlem</span></th></tr></thead>
            <tbody>
              {semester.courses.map((course) => {
                const resolved = resolveCourseGrade(course.grade, bands);
                const invalid = !resolved || !(course.credit > 0);
                return (
                  <tr key={course.id} className={invalid ? 'warn' : undefined}>
                    <th scope="row">{course.name}</th>
                    {/* data-label: column name shown in the stacked phone layout (finance.css). */}
                    <td data-label={creditLabel}>{formatNumberTr(course.credit)}</td>
                    <td data-label="Not">{course.grade || '—'}</td>
                    <td data-label="Harf">{resolved ? resolved.letter : '—'}</td>
                    <td data-label="Katsayı">{resolved ? formatNumberTr(resolved.point, 2) : invalid ? 'Hesaba katılmadı' : '—'}</td>
                    <td className="finance-line-actions">
                      <button type="button" className="home-text-btn" onClick={() => setEditing(course)}>Düzenle</button>
                      <button type="button" className="home-text-btn danger-text" onClick={() => deleteCourse(course)}>Sil</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="home-empty-line">Bu dönemde ders yok.</p>
      )}
      {gpa ? (
        <p className="finance-muted">
          Toplam {creditLabel.toLowerCase()} {formatNumberTr(gpa.credits)} · ağırlıklı puan {formatNumberTr(gpa.qualityPoints, 2)}
          {gpa.skipped ? ` · ${gpa.skipped} ders notu veya kredisi geçersiz olduğu için hesaba katılmadı` : ''}
        </p>
      ) : null}
      <CourseForm key={editing ? editing.id : 'new'} initial={editing} creditLabel={creditLabel} bands={bands} onSave={saveCourse} onCancel={editing ? () => setEditing(null) : undefined} />
    </FinanceCard>
  );
}

function CourseForm({ initial, creditLabel, bands, onSave, onCancel }: { initial: AgnoCourse | null; creditLabel: string; bands: GradeBand[]; onSave: (course: AgnoCourse) => void; onCancel?: () => void }) {
  const [name, setName] = useState(initial?.name || '');
  const [credit, setCredit] = useState(initial ? formatNumberTr(initial.credit) : '');
  const [grade, setGrade] = useState(initial?.grade || '');
  const [submitted, setSubmitted] = useState(false);
  const creditValue = parseGradeNumber(credit);
  const creditError = !credit.trim() ? 'Gerekli.' : !Number.isFinite(creditValue) || creditValue <= 0 || creditValue > 100 ? '0’dan büyük bir sayı girin.' : undefined;
  const resolved = resolveCourseGrade(grade, bands);
  const gradeError = !grade.trim() ? 'Gerekli.' : !resolved ? `Harf (${bands.map((band) => band.letter).join(', ')}) veya 0–100 not girin.` : undefined;
  const nameError = !name.trim() ? 'Gerekli.' : undefined;

  const submit = () => {
    setSubmitted(true);
    if (creditError || gradeError || nameError) return;
    onSave({ ...(initial || {}), id: initial?.id || createId('course'), name: name.trim().slice(0, 80), credit: creditValue, grade: grade.trim().toUpperCase() === resolved?.letter ? resolved.letter : grade.trim() });
    if (!initial) {
      setName('');
      setCredit('');
      setGrade('');
      setSubmitted(false);
    }
  };

  return (
    <form className="finance-expense-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <strong>{initial ? 'Dersi düzenle' : 'Ders ekle'}</strong>
      <div className="finance-form-grid three">
        <Field label="Ders adı" error={submitted ? nameError : undefined}>
          <input className="text-input home-input" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Örn: Matematik I" />
        </Field>
        <Field label={creditLabel} error={submitted || credit ? creditError : undefined}>
          <input className="text-input home-input" inputMode="decimal" value={credit} onChange={(event) => setCredit(event.target.value)} placeholder="Örn: 4" />
        </Field>
        <Field label="Not (harf ya da 0–100)" hint={resolved && resolved.fromScore !== null ? `${resolved.letter} (${formatNumberTr(resolved.point, 2)})` : undefined} error={submitted || grade ? gradeError : undefined}>
          <input className="text-input home-input" value={grade} maxLength={12} onChange={(event) => setGrade(event.target.value)} placeholder="Örn: BA veya 87" autoCapitalize="characters" />
        </Field>
      </div>
      <div className="home-form-actions">
        <button type="submit" className="primary-btn home-btn">{initial ? 'Kaydet' : 'Ekle'}</button>
        {onCancel ? <button type="button" className="secondary-btn home-btn" onClick={onCancel}>Vazgeç</button> : null}
      </div>
    </form>
  );
}

type BandDraft = { letter: string; min: string; point: string };

const toDraft = (bands: GradeBand[]): BandDraft[] => bands.map((band) => ({ letter: band.letter, min: formatNumberTr(band.min), point: formatNumberTr(band.point, 2) }));

/** Editable letter-band table stored in '@OrtalamaApp:agno'.bands; only a valid table is saved. */
export function BandEditor({ state, onChange }: { state: AgnoState; onChange: Producer }) {
  const bands = getBands(state);
  const [rows, setRows] = useState<BandDraft[]>(() => toDraft(bands));
  const parsed = normalizeBands(
    rows.map((row) => ({ letter: row.letter, min: parseGradeNumber(row.min), point: parseGradeNumber(row.point) })),
    state.scale,
  );
  const isCustom = Boolean(state.bands);
  const changed = JSON.stringify(parsed) !== JSON.stringify(bands);

  const updateRow = (index: number, field: keyof BandDraft, value: string) => setRows((current) => current.map((row, rowIndex) => (rowIndex === index ? { ...row, [field]: value } : row)));

  return (
    <div className="finance-band-editor">
      <div className="finance-table-wrap">
        <table className="finance-table compact">
          <thead><tr><th>Harf</th><th>En düşük not</th><th>Katsayı</th><th><span className="sr-only">İşlem</span></th></tr></thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <td><input className="text-input home-input tiny" value={row.letter} maxLength={4} onChange={(event) => updateRow(index, 'letter', event.target.value)} aria-label={`${index + 1}. harf`} /></td>
                <td><input className="text-input home-input tiny" inputMode="decimal" value={row.min} onChange={(event) => updateRow(index, 'min', event.target.value)} aria-label={`${row.letter} en düşük not`} /></td>
                <td><input className="text-input home-input tiny" inputMode="decimal" value={row.point} onChange={(event) => updateRow(index, 'point', event.target.value)} aria-label={`${row.letter} katsayı`} /></td>
                <td><button type="button" className="home-text-btn danger-text" onClick={() => setRows((current) => current.filter((_, rowIndex) => rowIndex !== index))} disabled={rows.length <= 2}>Sil</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!parsed ? <Note tone="warn">Tablo geçersiz: harfler benzersiz olmalı, notlar 0–100 arasında ve farklı olmalı, en düşük satır 0 olmalı.</Note> : null}
      <div className="home-form-actions">
        <button type="button" className="secondary-btn home-btn slim" onClick={() => setRows((current) => [...current, { letter: '', min: '', point: '' }])}>+ Satır</button>
        <button type="button" className="primary-btn home-btn slim" disabled={!parsed || !changed} onClick={() => parsed && onChange((current) => ({ ...current, bands: parsed }))}>Aralıkları kaydet</button>
        <button
          type="button"
          className="secondary-btn home-btn slim"
          disabled={!isCustom}
          onClick={() => {
            setRows(toDraft(DEFAULT_GRADE_BANDS));
            onChange((current) => {
              const next = { ...current };
              delete next.bands;
              return next;
            });
          }}
        >
          Varsayılana dön
        </button>
      </div>
      <p className="finance-muted">Varsayılan: AA 90 (4,0) · BA 85 (3,5) · BB 80 (3,0) · CB 75 (2,5) · CC 70 (2,0) · DC 65 (1,5) · DD 60 (1,0) · FD 50 (0,5) · FF 0. Üniversitenin yönetmeliğine göre düzenle.</p>
    </div>
  );
}
