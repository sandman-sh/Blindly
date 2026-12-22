import React from 'react';

export const AVATAR_DEFS = [
  { id: 0, name: 'Sage', bg: '#0f6b4b', fg: '#e5f2ec', accent: '#c26227' },
  { id: 1, name: 'Copper', bg: '#c26227', fg: '#fdf2eb', accent: '#111311' },
  { id: 2, name: 'Obsidian', bg: '#161917', fg: '#4fd1a5', accent: '#e2874c' },
  { id: 3, name: 'Slate', bg: '#334155', fg: '#f1f5f9', accent: '#38bdf8' },
  { id: 4, name: 'Amber', bg: '#92400e', fg: '#fef3c7', accent: '#fbbf24' },
  { id: 5, name: 'Pine', bg: '#14532d', fg: '#dcfce7', accent: '#86efac' },
  { id: 6, name: 'Plum', bg: '#581c87', fg: '#f3e8ff', accent: '#e879f9' },
  { id: 7, name: 'Crimson', bg: '#7f1d1d', fg: '#fee2e2', accent: '#fb923c' },
] as const;

export const EMOTE_DEFS = [
  { id: 1, emoji: '🔥', label: 'Bullish' },
  { id: 2, emoji: '💀', label: 'Rekt' },
  { id: 3, emoji: '👀', label: 'Watching' },
  { id: 4, emoji: '🎯', label: 'Sniped' },
  { id: 5, emoji: '🛡️', label: 'Shielded' },
  { id: 6, emoji: '🚀', label: 'Send it' },
] as const;

interface AvatarProps {
  avatarId: number;
  size?: number;
  pubkey?: string;
  activeEmote?: number;
  showEmote?: boolean;
}

export const PlayerAvatar: React.FC<AvatarProps> = ({
  avatarId,
  size = 34,
  pubkey,
  activeEmote = 0,
  showEmote = false,
}) => {
  const idx = ((avatarId || 0) % AVATAR_DEFS.length + AVATAR_DEFS.length) % AVATAR_DEFS.length;
  const def = AVATAR_DEFS[idx];
  const emoteObj = EMOTE_DEFS.find((e) => e.id === activeEmote);
  // Deterministic minimal geometric visor/shape pattern from pubkey
  const hash = pubkey ? pubkey.charCodeAt(0) + pubkey.charCodeAt(pubkey.length - 1) : idx * 3;
  const variant = hash % 4;

  return (
    <span style={{ position: 'relative', display: 'inline-flex', width: size, height: size, flexShrink: 0 }}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        style={{ borderRadius: '50%', boxShadow: '0 2px 6px rgba(0,0,0,0.14)' }}
        aria-label={`${def.name} avatar`}
      >
        <circle cx="20" cy="20" r="20" fill={def.bg} />
        {variant === 0 && (
          <>
            <circle cx="20" cy="16" r="7" fill={def.fg} />
            <path d="M8 35c1.8-6.5 6.8-10 12-10s10.2 3.5 12 10" fill={def.fg} />
            <rect x="14" y="14" width="12" height="3.2" rx="1.6" fill={def.accent} />
          </>
        )}
        {variant === 1 && (
          <>
            <rect x="13" y="10" width="14" height="12" rx="5" fill={def.fg} />
            <path d="M9 36c1.5-6.5 5.8-10 11-10s9.5 3.5 11 10" fill={def.fg} />
            <circle cx="17" cy="16" r="1.8" fill={def.bg} />
            <circle cx="23" cy="16" r="1.8" fill={def.bg} />
            <circle cx="28" cy="11" r="3" fill={def.accent} />
          </>
        )}
        {variant === 2 && (
          <>
            <polygon points="20,7 31,17 20,27 9,17" fill={def.fg} />
            <path d="M10 35c2-5.5 6-8.5 10-8.5s8 3 10 8.5" fill={def.accent} />
            <circle cx="20" cy="17" r="3.2" fill={def.bg} />
          </>
        )}
        {variant === 3 && (
          <>
            <circle cx="20" cy="16" r="7.5" fill={def.fg} />
            <rect x="18" y="9" width="4" height="14" rx="2" fill={def.accent} />
            <path d="M9 35c1.8-6 6.2-9 11-9s9.2 3 11 9" fill={def.fg} />
          </>
        )}
      </svg>

      {showEmote && emoteObj && (
        <span className="dc-emote-bubble" role="status" aria-label={emoteObj.label}>
          {emoteObj.emoji}
        </span>
      )}
    </span>
  );
};
