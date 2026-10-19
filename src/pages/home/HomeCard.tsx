import { useId, type ReactNode } from 'react';
import { ToolIcon, type IconName } from '../../app/shared';

type HomeCardProps = {
  title: string;
  icon: IconName;
  className?: string;
  /** Extra controls on the right side of the card header. */
  actions?: ReactNode;
  /** Collapsed state; only applied on phones (the toggle is hidden on wider screens). */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  children: ReactNode;
};

/** Card shell shared by the Anasayfa sections: title row, optional actions and phone-only collapse. */
export function HomeCard({ title, icon, className, actions, collapsed = false, onToggleCollapsed, children }: HomeCardProps) {
  const bodyId = useId();
  const titleId = useId();
  return (
    <div className={`card home-card ${className || ''}`.trim()} role="region" aria-labelledby={titleId}>
      <div className="home-card-head">
        <h2 className="home-card-title" id={titleId}>
          <span className="card-title-icon"><ToolIcon name={icon} className="tool-icon" /></span>
          <span>{title}</span>
        </h2>
        {actions || onToggleCollapsed ? (
          <div className="home-card-head-actions">
            {actions}
            {onToggleCollapsed ? (
              <button
                type="button"
                className="home-collapse-toggle"
                onClick={onToggleCollapsed}
                aria-expanded={!collapsed}
                aria-controls={bodyId}
                aria-label={collapsed ? `${title} bölümünü aç` : `${title} bölümünü daralt`}
              >
                {collapsed ? 'Aç' : 'Daralt'}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div id={bodyId} className={collapsed ? 'home-card-body is-collapsed' : 'home-card-body'}>
        {children}
      </div>
    </div>
  );
}
