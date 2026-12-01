// Plain-English descriptions of combos (used by explanations, coach and review).
import { rankLabel, SUIT_SYMBOL } from '../engine/cards';
import { Combo } from '../engine/combos';

const ZH: Record<Combo['type'], string> = {
  single: '单张', pair: '对子', triple: '三张', fullHouse: '三带二', straight: '顺子',
  consecutivePairs: '木板', steelPlate: '钢板', bomb: '炸弹', straightFlush: '同花顺', jokerBomb: '天王炸',
};

const natural = (i: number) => rankLabel(i === 1 ? 14 : i);

export function describeCombo(c: Combo | null): string {
  if (!c) return 'Pass 过';
  const r = c.rank !== undefined ? rankLabel(c.rank) : '';
  switch (c.type) {
    case 'single': return `single ${r} ${ZH.single}`;
    case 'pair': return `pair of ${r}s ${ZH.pair}`;
    case 'triple': return `triple ${r}s ${ZH.triple}`;
    case 'fullHouse': return `full house ${r}${r}${r} + pair ${ZH.fullHouse}`;
    case 'straight': return `straight ${natural(c.key)}–${natural(c.key + 4)} ${ZH.straight}`;
    case 'straightFlush': return `straight flush ${natural(c.key)}–${natural(c.key + 4)}${c.suit ? SUIT_SYMBOL[c.suit] : ''} ${ZH.straightFlush}`;
    case 'consecutivePairs': return `consecutive pairs ${natural(c.key)}${natural(c.key)}–${natural(c.key + 2)}${natural(c.key + 2)} ${ZH.consecutivePairs}`;
    case 'steelPlate': return `steel plate ${natural(c.key).repeat(3)}–${natural(c.key + 1).repeat(3)} ${ZH.steelPlate}`;
    case 'bomb': return `${c.size}-card bomb of ${r}s ${ZH.bomb}`;
    case 'jokerBomb': return `joker bomb ${ZH.jokerBomb}`;
  }
}
