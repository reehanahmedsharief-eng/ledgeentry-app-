import { useEffect, useRef, useState } from 'react';

export type GuideAccessory = 'glasses' | 'rays' | 'halo' | 'flame' | 'leaf' | 'star' | 'crown' | 'sparkle';

export type GuideStyle = {
  id: string;
  name: string;
  body: string;
  dark: string;
  belly: string;
  accent: string;
  accessory: GuideAccessory;
};

export const GUIDE_STYLES: GuideStyle[] = [
  { id: 'sage', name: 'Sage', body: '#6C7CE0', dark: '#4551B0', belly: '#B7C0FF', accent: '#D9B679', accessory: 'glasses' },
  { id: 'joy', name: 'Joy', body: '#E0A96C', dark: '#BC7F3A', belly: '#FFDCB0', accent: '#8B98F0', accessory: 'rays' },
  { id: 'grace', name: 'Grace', body: '#4FC4AE', dark: '#339584', belly: '#A8F0E4', accent: '#FFF0B8', accessory: 'halo' },
  { id: 'zion', name: 'Zion', body: '#E07A6C', dark: '#B94F40', belly: '#FFC6BB', accent: '#F2C98B', accessory: 'flame' },
  { id: 'fern', name: 'Fern', body: '#6FBF73', dark: '#3F8A44', belly: '#C2EDC4', accent: '#FFE08A', accessory: 'leaf' },
  { id: 'nova', name: 'Nova', body: '#A879E6', dark: '#7A4BC2', belly: '#DCC8FF', accent: '#FFE9A8', accessory: 'star' },
  { id: 'rex', name: 'Rex', body: '#D9B679', dark: '#A9853F', belly: '#F0DFB8', accent: '#FFD24D', accessory: 'crown' },
  { id: 'echo', name: 'Echo', body: '#66B6E8', dark: '#3A83B4', belly: '#C2E4FA', accent: '#8B98F0', accessory: 'sparkle' },
  { id: 'rose', name: 'Rose', body: '#F06C9B', dark: '#C24A75', belly: '#FFC9DD', accent: '#FFE3A3', accessory: 'star' },
  { id: 'blossom', name: 'Blossom', body: '#F2A0C0', dark: '#C96F93', belly: '#FFDCE9', accent: '#9CD6FF', accessory: 'halo' },
  { id: 'mint', name: 'Mint', body: '#5FD0B0', dark: '#2E9C7F', belly: '#C8F5E6', accent: '#FFE08A', accessory: 'leaf' },
  { id: 'coral', name: 'Coral', body: '#FF8A7A', dark: '#D05A4C', belly: '#FFD2C9', accent: '#8B98F0', accessory: 'rays' },
  { id: 'lavender', name: 'Lavender', body: '#C08CF0', dark: '#8E5AC2', belly: '#E9D6FF', accent: '#FFE9A8', accessory: 'sparkle' },
  { id: 'ocean', name: 'Ocean', body: '#4FA8E0', dark: '#2C7BB0', belly: '#C6E7FA', accent: '#FFD24D', accessory: 'glasses' },
  { id: 'onyx', name: 'Onyx', body: '#2B2F3A', dark: '#11141B', belly: '#4A5060', accent: '#E8ECF2', accessory: 'sparkle' },
  { id: 'pearl', name: 'Pearl', body: '#F4F6FA', dark: '#8A93A6', belly: '#FFFFFF', accent: '#9AA5B8', accessory: 'halo' },
];

export function guideStyle(id: string): GuideStyle {
  return GUIDE_STYLES.find((s) => s.id === id) ?? GUIDE_STYLES[0];
}

function Accessory({ style }: { style: GuideStyle }) {
  switch (style.accessory) {
    case 'rays':
      return (
        <g stroke={style.accent} strokeWidth="2.6" strokeLinecap="round" opacity="0.95">
          <path d="M32 2.5 V6" />
          <path d="M21 6 L24 9" />
          <path d="M43 6 L40 9" />
          <path d="M14 15 L18 17" />
          <path d="M50 15 L46 17" />
        </g>
      );
    case 'flame':
      return <path d="M32 3 C35.5 7.5 30 10.5 33 14 C29.5 13 27 10 28.5 6.5 C29.5 4.5 30.5 3.5 32 3 Z" fill={style.accent} opacity="0.95" />;
    case 'leaf':
      return (
        <g>
          <path d="M33 10 C39 5 42 3.5 43 3 C43.5 7.5 39.5 12 34 11.4 Z" fill={style.accent} />
          <path d="M32 13 Q33.5 8 36 5" stroke={style.dark} strokeWidth="1.8" fill="none" strokeLinecap="round" />
        </g>
      );
    case 'star':
      return <path d="M32 0 L33.53 3.9 L37.71 4.15 L34.47 6.8 L35.53 10.85 L32 8.6 L28.47 10.85 L29.53 6.8 L26.29 4.15 L30.47 3.9 Z" fill={style.accent} opacity="0.95" />;
    case 'crown':
      return (
        <g>
          <path d="M23 16 L23 7.5 L28 11 L32 5.5 L36 11 L41 7.5 L41 16 Z" fill={style.accent} stroke={style.dark} strokeWidth="1.1" strokeLinejoin="round" />
          <circle cx="32" cy="4.4" r="1.7" fill={style.accent} />
        </g>
      );
    case 'sparkle':
      return (
        <g fill={style.accent}>
          <path d="M29 2 L30.3 6.2 L34.5 7.5 L30.3 8.8 L29 13 L27.7 8.8 L23.5 7.5 L27.7 6.2 Z" />
          <path d="M40 11 L40.8 13.7 L43.5 14.5 L40.8 15.3 L40 18 L39.2 15.3 L36.5 14.5 L39.2 13.7 Z" opacity="0.85" />
        </g>
      );
    default:
      return null;
  }
}

export function GuideAvatarView({ style, size = 64, speaking = false }: { style: GuideStyle; size?: number; speaking?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 72" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <ellipse cx="32" cy="68" rx="15" ry="3.4" fill="#000000" opacity="0.3" />
      {style.accessory === 'halo' && (
        <ellipse cx="32" cy="11" rx="12.5" ry="4" fill="none" stroke={style.accent} strokeWidth="3" opacity="0.95" />
      )}
      <rect x="11" y="12" width="42" height="49" rx="20" fill={style.body} />
      <rect x="11" y="12" width="42" height="49" rx="20" fill="none" stroke={style.dark} strokeWidth="2" opacity="0.5" />
      <ellipse cx="32" cy="42" rx="15" ry="14" fill={style.belly} opacity="0.45" />
      {style.accessory !== 'glasses' && style.accessory !== 'halo' && <Accessory style={style} />}
      {style.accessory === 'glasses' && (
        <g stroke="#232A3D" strokeWidth="2" fill="none" opacity="0.85">
          <circle cx="25" cy="30.5" r="4.6" />
          <circle cx="39" cy="30.5" r="4.6" />
          <path d="M29.6 30.5 H34.4" />
        </g>
      )}
      <g className="ga-eyes">
        <ellipse cx="24.5" cy="30.5" rx="3.1" ry="4.2" fill="#141A2A" />
        <ellipse cx="39.5" cy="30.5" rx="3.1" ry="4.2" fill="#141A2A" />
        <circle cx="25.6" cy="29" r="1.1" fill="#FFFFFF" />
        <circle cx="40.6" cy="29" r="1.1" fill="#FFFFFF" />
      </g>
      <circle cx="18.5" cy="37" r="2.8" fill="#FFFFFF" opacity="0.28" />
      <circle cx="45.5" cy="37" r="2.8" fill="#FFFFFF" opacity="0.28" />
      {speaking
        ? <ellipse cx="32" cy="40" rx="3.2" ry="2.6" fill="#141A2A" />
        : <path d="M26,39 Q32,44.5 38,39" stroke="#141A2A" strokeWidth="2.3" fill="none" strokeLinecap="round" />}
      <path d="M12.5,41 q-6,2.5 -7,9" stroke={style.dark} strokeWidth="5" strokeLinecap="round" />
      <g className="ga-wave">
        <path d="M51.5,41 q7,-3 6.5,-11" stroke={style.dark} strokeWidth="5" strokeLinecap="round" />
        <circle cx="58" cy="29.5" r="3.4" fill={style.dark} />
      </g>
    </svg>
  );
}

export type GuidePos = { x: number; y: number };

export type GuideCorner = 'tl' | 'tr' | 'bl' | 'br';

export const GUIDE_CORNERS: { key: GuideCorner; pos: GuidePos }[] = [
  { key: 'tl', pos: { x: 0.13, y: 0.16 } },
  { key: 'tr', pos: { x: 0.87, y: 0.16 } },
  { key: 'bl', pos: { x: 0.13, y: 0.79 } },
  { key: 'br', pos: { x: 0.87, y: 0.79 } },
];

export function nearestGuideCorner(p: GuidePos): { key: GuideCorner; pos: GuidePos } {
  let best = GUIDE_CORNERS[0];
  let bestD = Infinity;
  for (const c of GUIDE_CORNERS) {
    const d = (c.pos.x - p.x) ** 2 + (c.pos.y - p.y) ** 2;
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

export function FloatingGuide({
  style, name, onOpen, bubble, onDismissBubble, pos, onPos, hidden,
}: {
  style: GuideStyle; name: string; onOpen: () => void;
  bubble: string | null; onDismissBubble: () => void;
  pos: GuidePos; onPos: (p: GuidePos) => void; hidden?: boolean;
}) {
  const drag = useRef<{ active: boolean; moved: boolean; sx: number; sy: number; ox: number; oy: number; last: GuidePos }>({ active: false, moved: false, sx: 0, sy: 0, ox: 0, oy: 0, last: { x: 0, y: 0 } });
  const [dragging, setDragging] = useState(false);
  const [moved, setMoved] = useState(false);
  const [hover, setHover] = useState<GuideCorner | null>(null);

  useEffect(() => {
    if (!bubble) return;
    const t = window.setTimeout(onDismissBubble, 8000);
    return () => window.clearTimeout(t);
  }, [bubble, onDismissBubble]);

  const down = (e: React.PointerEvent<HTMLButtonElement>) => {
    drag.current = { active: true, moved: false, sx: e.clientX, sy: e.clientY, ox: pos.x, oy: pos.y, last: pos };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
    setDragging(true);
    setMoved(false);
    setHover(null);
  };
  const move = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d.active) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (Math.abs(dx) + Math.abs(dy) > 6 && !d.moved) { d.moved = true; setMoved(true); }
    const next = {
      x: Math.min(0.94, Math.max(0.06, d.ox + dx / window.innerWidth)),
      y: Math.min(0.88, Math.max(0.08, d.oy + dy / window.innerHeight)),
    };
    d.last = next;
    onPos(next);
    if (d.moved) setHover(nearestGuideCorner(next).key);
  };
  const up = () => {
    const d = drag.current;
    const moved = d.moved;
    d.active = false;
    setDragging(false);
    setMoved(false);
    setHover(null);
    if (moved) onPos(nearestGuideCorner(d.last).pos);
    else onOpen();
  };

  if (hidden) return null;

  const restPos = nearestGuideCorner(pos).pos;
  const viewPos = dragging ? pos : restPos;
  const cornerKey = nearestGuideCorner(viewPos).key;

  return (
    <>
      {dragging && moved && (
        <div className="fg-hints" aria-hidden="true">
          {GUIDE_CORNERS.map((c) => (
            <span
              key={c.key}
              className={`fg-hint ${hover === c.key ? 'active' : ''}`}
              style={{ left: `${(c.pos.x * 100).toFixed(2)}%`, top: `${(c.pos.y * 100).toFixed(2)}%` }}
            />
          ))}
        </div>
      )}
      <div
        className={`fg-root ${dragging ? 'fg-drag' : ''}`}
        style={{ left: `${(viewPos.x * 100).toFixed(2)}%`, top: `${(viewPos.y * 100).toFixed(2)}%` }}
      >
        {bubble && (
          <button className={`fg-bubble ${cornerKey}`} onClick={() => { onDismissBubble(); onOpen(); }}>
            <span className="fg-bubble-name">{name}</span>
            {bubble}
          </button>
        )}
        <button
          className={`fg-avatar ${dragging ? 'dragging' : ''}`}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          aria-label={`${name}, your guide`}
        >
          <span className="ga-bob"><GuideAvatarView style={style} size={58} speaking={!!bubble} /></span>
        </button>
      </div>
    </>
  );
}
