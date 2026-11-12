import type { DragEvent, KeyboardEvent } from 'react';
import type { WeeklyChecklistItem } from '../../app/shared';
import { formatChecklistDuration, formatChecklistRemainingTime, getChecklistCategoryTone } from '../HomePageModel';

type HomeChecklistRowProps = {
  item: WeeklyChecklistItem;
  /** "today": compact row in the Bugün card (no menu); "full": the Checklist card row. */
  variant: 'full' | 'today';
  isEditing: boolean;
  isOverdue: boolean;
  isDeferred: boolean;
  isTodayActive: boolean;
  onToggleDone: () => void;
  onEdit: () => void;
  onToggleToday?: () => void;
  onToggleDefer?: () => void;
  onDelete?: () => void;
  canReorder?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  menuOpen?: boolean;
  onToggleMenu?: () => void;
  onCloseMenu?: () => void;
  draggable?: boolean;
  dragging?: boolean;
  onDragStart?: (event: DragEvent<HTMLLIElement>) => void;
  onDragEnd?: () => void;
  onDragOver?: (event: DragEvent<HTMLLIElement>) => void;
  onDrop?: () => void;
};

export function HomeChecklistRow(props: HomeChecklistRowProps) {
  const {
    item, variant, isEditing, isOverdue, isDeferred, isTodayActive, onToggleDone, onEdit, onToggleToday, onToggleDefer, onDelete,
    canReorder, canMoveUp, canMoveDown, onMoveUp, onMoveDown, menuOpen, onToggleMenu, onCloseMenu,
    draggable, dragging, onDragStart, onDragEnd, onDragOver, onDrop,
  } = props;
  const tone = item.category ? getChecklistCategoryTone(item.category) : null;
  const remaining = item.durationMinutes && !item.done ? formatChecklistRemainingTime(item, 'tr') : '';
  const isFull = variant === 'full';
  const className = [
    'home-task-row',
    variant === 'today' ? 'compact' : '',
    variant === 'full' && draggable ? 'has-drag' : '',
    item.done ? 'done' : '',
    isOverdue ? 'overdue' : '',
    isEditing ? 'editing' : '',
    dragging ? 'dragging' : '',
    menuOpen ? 'menu-open' : '',
  ].filter(Boolean).join(' ');

  const runMenuAction = (action?: () => void) => {
    onCloseMenu?.();
    action?.();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLLIElement>) => {
    if (event.key === 'Escape' && menuOpen) {
      event.stopPropagation();
      onCloseMenu?.();
    }
  };

  return (
    <li
      className={className}
      draggable={draggable || undefined}
      onDragStart={draggable ? onDragStart : undefined}
      onDragEnd={draggable ? onDragEnd : undefined}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onKeyDown={handleKeyDown}
    >
      {isFull && draggable ? <span className="home-task-drag" aria-hidden="true" title="Sürükleyerek taşı">⋮⋮</span> : null}
      <label className="home-task-check" title={item.done ? 'Tamamlanmadı olarak işaretle' : 'Tamamlandı olarak işaretle'}>
        <input
          type="checkbox"
          checked={item.done}
          onChange={onToggleDone}
          aria-label={`"${item.text}" ${item.done ? 'tamamlandı (geri almak için işaretini kaldır)' : 'tamamlandı olarak işaretle'}`}
        />
      </label>
      {/* Tapping the text ticks / unticks the item, like the checkbox (Düzenle is an explicit action). */}
      <button
        type="button"
        className="home-task-text"
        onClick={onToggleDone}
        aria-pressed={item.done}
        title={item.done ? 'Tamamlanmadı olarak işaretle' : 'Tamamlandı olarak işaretle'}
      >
        <span className="home-task-title">{item.text}</span>
        {item.note ? <span className="home-task-note">{item.note}</span> : null}
      </button>
      <div className="home-task-meta">
        {item.category && tone ? (
          <span className="chip home-chip" style={{ background: tone.backgroundColor, borderColor: tone.borderColor, color: tone.textColor }}>{item.category}</span>
        ) : null}
        {isFull && item.durationMinutes && !remaining ? <span className="chip home-chip">{formatChecklistDuration(item.durationMinutes)}</span> : null}
        {remaining ? <span className={isOverdue ? 'chip home-chip home-chip-overdue' : 'chip home-chip home-chip-remaining'}>{remaining}</span> : null}
        {isFull && isDeferred ? <span className="chip home-chip home-chip-deferred">Yarına taşındı</span> : null}
      </div>
      {!isFull ? (
        <div className="home-task-actions">
          <button
            type="button"
            className="home-icon-btn home-task-edit"
            onClick={onEdit}
            aria-label={`"${item.text}" maddesini düzenle`}
            title="Düzenle"
          >
            <span aria-hidden="true">✎</span>
          </button>
        </div>
      ) : null}
      {isFull ? (
        <div className="home-task-actions">
          {item.done ? (
            <button type="button" className="home-today-toggle neutral" onClick={onToggleDone}>Tamamlanmadı</button>
          ) : null}
          {!item.done && onToggleToday ? (
            <button
              type="button"
              className={isTodayActive ? 'home-today-toggle active' : 'home-today-toggle'}
              aria-pressed={isTodayActive}
              onClick={onToggleToday}
            >
              {isTodayActive ? 'Bugünden çıkar' : 'Bugün'}
            </button>
          ) : null}
          <button
            type="button"
            className={menuOpen ? 'home-icon-btn active' : 'home-icon-btn'}
            aria-label={`"${item.text}" için diğer işlemler`}
            aria-expanded={Boolean(menuOpen)}
            onClick={onToggleMenu}
          >
            ⋯
          </button>
        </div>
      ) : null}
      {isFull && menuOpen ? (
        <div className="home-task-menu" role="group" aria-label={`"${item.text}" işlemleri`}>
          {!item.done && onToggleDefer ? (
            <button type="button" className="home-menu-btn" onClick={() => runMenuAction(onToggleDefer)}>
              {isDeferred ? 'Ertelemeyi kaldır' : 'Yarına taşı'}
            </button>
          ) : null}
          {canReorder ? (
            <>
              {/* Menu stays open so the item can be moved several steps in a row. */}
              <button type="button" className="home-menu-btn" onClick={onMoveUp} disabled={!canMoveUp}>Yukarı taşı</button>
              <button type="button" className="home-menu-btn" onClick={onMoveDown} disabled={!canMoveDown}>Aşağı taşı</button>
            </>
          ) : null}
          <button type="button" className="home-menu-btn" onClick={() => runMenuAction(onEdit)}>Düzenle</button>
          <button type="button" className="home-menu-btn danger-text" onClick={() => runMenuAction(onDelete)}>Sil</button>
        </div>
      ) : null}
    </li>
  );
}
