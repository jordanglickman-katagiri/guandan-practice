import { Card, cardPower } from '../engine/cards';
import { Combo } from '../engine/combos';

/**
 * Order a played combo the way a person lays it down: full house = triple then pair;
 * sequences low to high (A first in A-2-3-4-5); groups strongest first. Wilds sit where
 * the card they stand for would be.
 */
export function displayOrder(combo: Combo, level: number): Card[] {
  const eff = (c: Card) => combo.wilds.find((w) => w.cardId === c.id)?.rank ?? c.rank;
  const isSeq = combo.type === 'straight' || combo.type === 'straightFlush' || combo.type === 'consecutivePairs' || combo.type === 'steelPlate';
  const suitOrder: Record<string, number> = { S: 0, H: 1, C: 2, D: 3, J: 4 };
  const tie = (a: Card, b: Card) => suitOrder[a.suit] - suitOrder[b.suit] || a.id - b.id;
  if (isSeq) {
    // In A-2-3-4-5 (key 1) the Ace is low.
    const pos = (c: Card) => (combo.key === 1 && eff(c) === 14 ? 1 : eff(c));
    return [...combo.cards].sort((a, b) => pos(a) - pos(b) || tie(a, b));
  }
  if (combo.type === 'fullHouse') {
    const triple = combo.rank;
    return [...combo.cards].sort((a, b) => (eff(a) === triple ? 0 : 1) - (eff(b) === triple ? 0 : 1) || tie(a, b));
  }
  // Pairs, triples, bombs, jokers: strongest first.
  return [...combo.cards].sort((a, b) => cardPower(b, level) - cardPower(a, level) || tie(a, b));
}

