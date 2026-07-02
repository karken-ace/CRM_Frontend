import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useLayoutMode, landingPathFor, type LayoutMode } from '../contexts/LayoutModeContext';

interface Props {
  /** `light` — horizontal pill for the complex topbar.
   *  `dark`  — vertical stack for the simple 72px sidebar / universal sidebar
   *  footer (where a horizontal pill would overflow or get clipped). */
  variant?: 'light' | 'dark';
  className?: string;
}

interface ModeDef {
  mode: LayoutMode;
  /** Short label for the dark vertical pill (must fit ~56px wide). */
  short: string;
  /** Long label for the light horizontal pill. */
  long: string;
}

const MODES: ModeDef[] = [
  { mode: 'simple',    short: 'Dash',  long: 'Dashboard' },
  { mode: 'complex',   short: 'Pro',   long: 'Pro' },
  { mode: 'universal', short: 'Multi', long: 'Multi-account' },
];

/** Three-way toggle: Simple (Dashboard) · Complex (Pro) · Universal (Multi).
 *  Persists the choice to localStorage and navigates to the canonical entry
 *  point for the chosen mode. */
const LayoutModeToggle: React.FC<Props> = ({ variant = 'light', className = '' }) => {
  const { mode, setMode } = useLayoutMode();
  const navigate = useNavigate();

  const switchTo = (next: LayoutMode) => {
    if (next === mode) return;
    setMode(next);
    navigate(landingPathFor(next));
  };

  const isDark = variant === 'dark';

  if (isDark) {
    return (
      <div
        className={className}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 3,
          background: 'rgba(255,255,255,0.06)',
          borderRadius: 9,
          padding: 3,
          width: 56,
        }}
        role="group"
        aria-label="Layout mode"
      >
        {MODES.map(m => (
          <button
            key={m.mode}
            type="button"
            onClick={() => switchTo(m.mode)}
            aria-pressed={mode === m.mode}
            style={{
              ...darkBtnBase,
              ...(mode === m.mode
                ? { background: '#fff', color: '#111' }
                : { color: 'rgba(255,255,255,0.55)' }),
            }}
          >
            {m.short}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 2,
        background: '#EFEFED',
        borderRadius: 9,
        padding: 3,
      }}
      role="group"
      aria-label="Layout mode"
    >
      {MODES.map(m => (
        <button
          key={m.mode}
          type="button"
          onClick={() => switchTo(m.mode)}
          aria-pressed={mode === m.mode}
          style={{
            ...lightBtnBase,
            ...(mode === m.mode ? { background: '#111', color: '#fff' } : { color: '#888' }),
          }}
        >
          {m.long}
        </button>
      ))}
    </div>
  );
};

const lightBtnBase: React.CSSProperties = {
  fontSize: 11.5,
  fontWeight: 600,
  padding: '5px 11px',
  borderRadius: 7,
  border: 'none',
  cursor: 'pointer',
  fontFamily: 'inherit',
  transition: 'background 0.13s, color 0.13s',
  background: 'transparent',
  lineHeight: 1,
  whiteSpace: 'nowrap',
};

const darkBtnBase: React.CSSProperties = {
  fontSize: 9.5,
  fontWeight: 700,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  padding: '5px 0',
  width: '100%',
  borderRadius: 7,
  border: 'none',
  cursor: 'pointer',
  fontFamily: 'inherit',
  transition: 'background 0.13s, color 0.13s',
  background: 'transparent',
  lineHeight: 1,
  whiteSpace: 'nowrap',
};

export default LayoutModeToggle;
