// Tribute / return animation: a card flies from one seat's avatar to another's.

import { useEffect, useState } from 'react';
import { Card } from '../engine/cards';
import { CardView } from './CardView';

export interface Flight {
  id: string;
  card: Card;
  from: number;
  to: number;
  faceUp: boolean;
  delay: number;
}

const POS = ['me', 'right', 'top', 'left'];

function center(seat: number) {
  const el = document.querySelector(`.seat-${POS[seat]} .avatar`);
  if (!el) return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function One({ f, level, onDone }: { f: Flight; level: number; onDone: () => void }) {
  const [phase, setPhase] = useState<'start' | 'fly' | 'done'>('start');
  const a = center(f.from);
  const b = center(f.to);
  useEffect(() => {
    const t1 = setTimeout(() => setPhase('fly'), f.delay + 30);
    const t2 = setTimeout(() => {
      setPhase('done');
      onDone();
    }, f.delay + 1150);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (phase === 'done') return null;
  const p = phase === 'start' ? a : b;
  return (
    <div
      className="flying"
      style={{
        left: p.x,
        top: p.y,
        opacity: phase === 'start' && f.delay > 0 ? 0 : 1,
        transform: `translate(-50%, -50%) scale(${phase === 'fly' ? 1 : 0.8}) rotate(${phase === 'fly' ? 0 : -12}deg)`,
      }}
    >
      {f.faceUp ? <CardView card={f.card} level={level} /> : <div className="card-back big" />}
    </div>
  );
}

export function FlyingCards({ flights, level, onDone }: { flights: Flight[]; level: number; onDone: (id: string) => void }) {
  return (
    <>
      {flights.map((f) => (
        <One key={f.id} f={f} level={level} onDone={() => onDone(f.id)} />
      ))}
    </>
  );
}
