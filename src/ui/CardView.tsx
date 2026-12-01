import { memo } from 'react';
import { Card, SUIT_SYMBOL, rankLabel, BIG_JOKER, SMALL_JOKER, isWild } from '../engine/cards';

interface Props {
  card: Card;
  level: number;
  selected?: boolean;
  dim?: boolean;
  small?: boolean;
  /** Overlay text, e.g. what a wild stood for. */
  note?: string;
}

function JokerArt({ big }: { big: boolean }) {
  // Original simple illustration: a jester crown with a star.
  const a = big ? '#e0322f' : '#555';
  const b = big ? '#f5b400' : '#999';
  const c = big ? '#2a6fd6' : '#777';
  return (
    <svg viewBox="0 0 40 40" className="joker-art" aria-hidden>
      <path d="M4 30 L8 10 L16 22 L20 6 L24 22 L32 10 L36 30 Z" fill={a} />
      <rect x="4" y="30" width="32" height="6" rx="2" fill={b} />
      <circle cx="8" cy="9" r="3" fill={b} />
      <circle cx="20" cy="5" r="3" fill={c} />
      <circle cx="32" cy="9" r="3" fill={b} />
    </svg>
  );
}

export const CardView = memo(function CardView({ card, level, selected, dim, small, note }: Props) {
  const cls = ['card', selected && 'sel', dim && 'dim', small && 'small'].filter(Boolean).join(' ');
  if (card.rank === BIG_JOKER || card.rank === SMALL_JOKER) {
    const big = card.rank === BIG_JOKER;
    return (
      <div className={`${cls} joker ${big ? 'big' : 'smallj'}`} data-card-id={card.id}>
        <div className="joker-word">JOKER</div>
        <JokerArt big={big} />
      </div>
    );
  }
  const red = card.suit === 'H' || card.suit === 'D';
  const wild = isWild(card, level);
  const lvl = card.rank === level;
  return (
    <div className={`${cls} ${red ? 'red' : 'black'} ${lvl ? 'lvl-has' : ''}`} data-card-id={card.id}>
      {lvl && <div className="lvl-tag">级</div>}
      <div className="corner">
        <div className="rank">{rankLabel(card.rank)}</div>
        <div className={`suit ${wild ? 'star' : ''}`}>{wild ? '☆' : SUIT_SYMBOL[card.suit]}</div>
      </div>
      <div className={`big-suit ${wild ? 'star' : ''}`}>{wild ? '★' : SUIT_SYMBOL[card.suit]}</div>
      {note && <div className="wild-note">{note}</div>}
    </div>
  );
});

export function CardBack({ count }: { count: string }) {
  return (
    <div className="card-back">
      <span>{count}</span>
    </div>
  );
}
