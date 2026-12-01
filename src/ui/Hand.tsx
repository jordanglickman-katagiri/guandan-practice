import { useContext, useMemo, useRef } from 'react';
import { LangContext } from './i18n';
import { Card, cardPower, isWild, BIG_JOKER, SMALL_JOKER } from '../engine/cards';
import { analyze } from '../engine/combos';
import { CardView } from './CardView';

/** Default columns: Big Jokers, Small Jokers, wilds, other level cards, A, K … 2. */
export function defaultColumns(hand: Card[], level: number): Card[][] {
  const key = (c: Card) => {
    if (c.rank === BIG_JOKER) return 100;
    if (c.rank === SMALL_JOKER) return 99;
    if (isWild(c, level)) return 98;
    return cardPower(c, level);
  };
  const map = new Map<number, Card[]>();
  for (const c of hand) map.set(key(c), [...(map.get(key(c)) ?? []), c]);
  const suitOrder = { S: 0, H: 1, C: 2, D: 3, J: 4 };
  return [...map.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, cs]) => cs.sort((a, b) => suitOrder[a.suit] - suitOrder[b.suit]));
}

/** Apply a custom arrangement (lists of card ids); cards not in it fall back to default columns. */
export function arrange(hand: Card[], level: number, custom: number[][] | null): Card[][] {
  if (!custom) return defaultColumns(hand, level);
  const byId = new Map(hand.map((c) => [c.id, c]));
  const used = new Set<number>();
  const cols: Card[][] = [];
  for (const g of custom) {
    const cs = g.map((id) => byId.get(id)).filter((c): c is Card => !!c && !used.has(c.id));
    cs.forEach((c) => used.add(c.id));
    if (cs.length) cols.push(cs);
  }
  const rest = hand.filter((c) => !used.has(c.id));
  return [...cols, ...defaultColumns(rest, level)];
}

function bombStamp(cards: Card[], level: number, english: boolean): string | null {
  if (cards.length < 4) return null;
  const a = analyze(cards, level);
  if (a.some((c) => c.type === 'jokerBomb')) return english ? 'Jokers' : '王炸';
  if (a.some((c) => c.type === 'straightFlush')) return english ? 'SF' : '同花顺';
  const b = a.find((c) => c.type === 'bomb');
  return b ? (english ? `${b.size}-bomb` : `${b.size}炸`) : null;
}

interface Props {
  columns: Card[][];
  level: number;
  selected: Set<number>;
  onChange: (next: Set<number>) => void;
  /** If set, only these cards can be selected (tribute / return). */
  allowed?: Set<number> | null;
  width: number;
  height: number;
  cw: number;
  ch: number;
}

export function Hand({ columns, level, selected, onChange, allowed, width, height, cw, ch }: Props) {
  const english = useContext(LangContext) === 'english';
  const drag = useRef<{ mode: boolean; seen: Set<number>; x: number; y: number; timer: number | null; sel: Set<number> } | null>(null);
  const colOf = useMemo(() => {
    const m = new Map<number, number>();
    columns.forEach((col, i) => col.forEach((c) => m.set(c.id, i)));
    return m;
  }, [columns]);

  const n = columns.length || 1;
  const step = Math.min(cw + 4, (width - cw) / Math.max(1, n - 1));
  const total = step * (n - 1) + cw;
  const left0 = Math.max(0, (width - total) / 2);
  const lift = Math.round(ch * 0.22);

  const idAt = (x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y)?.closest('[data-card-id]') as HTMLElement | null;
    if (!el || !el.closest('.hand')) return null;
    return Number(el.dataset.cardId);
  };
  const can = (id: number) => !allowed || allowed.has(id);

  const onDown = (e: React.PointerEvent) => {
    const id = idAt(e.clientX, e.clientY);
    if (id === null || !can(id)) return;
    const sel = new Set(selected);
    const mode = !sel.has(id);
    if (mode) sel.add(id);
    else sel.delete(id);
    const d = { mode, seen: new Set([id]), x: e.clientX, y: e.clientY, timer: null as number | null, sel };
    // Long-press: select the whole column.
    d.timer = window.setTimeout(() => {
      const col = columns[colOf.get(id)!];
      const s = new Set(d.sel);
      col.forEach((c) => can(c.id) && s.add(c.id));
      d.sel = s;
      onChange(s);
      drag.current = null;
    }, 450);
    drag.current = d;
    onChange(sel);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.timer && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) {
      clearTimeout(d.timer);
      d.timer = null;
    }
    const id = idAt(e.clientX, e.clientY);
    if (id === null || d.seen.has(id) || !can(id)) return;
    d.seen.add(id);
    const s = new Set(d.sel);
    if (d.mode) s.add(id);
    else s.delete(id);
    d.sel = s;
    onChange(s);
  };
  const onUp = () => {
    if (drag.current?.timer) clearTimeout(drag.current.timer);
    drag.current = null;
  };

  return (
    <div
      className="hand"
      style={{ width, height }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      {columns.map((col, i) => {
        const avail = height - ch - lift - 6;
        const dy = col.length > 1 ? Math.min(ch * 0.36, avail / (col.length - 1)) : 0;
        const stamp = bombStamp(col, level, english);
        const colH = ch + dy * (col.length - 1);
        const top0 = height - colH - 4;
        return (
          <div key={i} className="hand-col">
            {col.map((c, j) => (
              <div
                key={c.id}
                className="hand-card"
                style={{
                  left: left0 + i * step,
                  top: top0 + j * dy - (selected.has(c.id) ? lift : 0),
                  zIndex: i * 20 + j,
                }}
              >
                <CardView card={c} level={level} selected={selected.has(c.id)} dim={!!allowed && !allowed.has(c.id)} />
              </div>
            ))}
            {stamp && (
              <div className="bomb-stamp" style={{ left: left0 + i * step + 2, top: height - 20, zIndex: i * 20 + 19 }}>
                {stamp}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
