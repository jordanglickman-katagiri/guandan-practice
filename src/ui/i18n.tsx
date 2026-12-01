import { createContext, useContext } from 'react';
import { ComboType } from '../engine/combos';

export type Lang = 'bilingual' | 'english';
export const LangContext = createContext<Lang>('bilingual');

/** English first, Chinese + pinyin smaller (when bilingual). */
export function T({ en, zh, py, inline }: { en: string; zh?: string; py?: string; inline?: boolean }) {
  const lang = useContext(LangContext);
  if (lang === 'english' || !zh) return <>{en}</>;
  return (
    <>
      {en}
      {inline ? ' · ' : <br />}
      <span className="zh">
        {zh}
        {py ? <span className="py"> {py}</span> : null}
      </span>
    </>
  );
}

/** English-only mode: drop Chinese characters and tidy leftover punctuation. */
export function stripZh(s: string): string {
  return s
    .replace(/[\u3000-\u303f\u4e00-\u9fff\uff08\uff09]+/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\(A\)/g, '')
    .replace(/\s+([.,:;)!])/g, '$1')
    .replace(/(\s*·\s*)+$/g, '')
    .replace(/^\s*·\s*/g, '')
    .replace(/·\s*·/g, '·')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Returns a function that adapts any UI string to the language setting. */
export function useTx() {
  const lang = useContext(LangContext);
  return (s: string) => (lang === 'english' ? stripZh(s) : s);
}

export const TERMS = {
  pass: { en: 'Pass', zh: '不出', py: 'bùchū' },
  passBubble: { en: 'Pass', zh: '过', py: 'guò' },
  hint: { en: 'Hint', zh: '提示', py: 'tíshì' },
  play: { en: 'Play', zh: '出牌', py: 'chūpái' },
  sort: { en: 'Sort', zh: '理牌', py: 'lǐpái' },
  autoSort: { en: 'Auto-sort', zh: '一键理牌', py: 'yí jiàn lǐpái' },
  level: { en: 'Level', zh: '级牌', py: 'jípái' },
  straightFlush: { en: 'Straight flush', zh: '同花顺', py: 'tónghuāshùn' },
  partnerHand: { en: "Partner's hand", zh: '对家手牌', py: 'duìjiā shǒupái' },
  victory: { en: 'Victory', zh: '胜利', py: 'shènglì' },
  defeat: { en: 'Defeat', zh: '失败', py: 'shībài' },
  cont: { en: 'Continue', zh: '继续游戏', py: 'jìxù yóuxì' },
  tracker: { en: 'Card tracker', zh: '记牌器', py: 'jìpáiqì' },
  tribute: { en: 'Tribute', zh: '进贡', py: 'jìngòng' },
  returnT: { en: 'Return tribute', zh: '还贡', py: 'huángòng' },
  anti: { en: 'Anti-tribute!', zh: '抗贡', py: 'kànggòng' },
  jiefeng: { en: 'Inherit the lead', zh: '接风', py: 'jiēfēng' },
} as const;

export const COMBO_NAMES: Record<ComboType, { en: string; zh: string; py: string }> = {
  single: { en: 'Single', zh: '单张', py: 'dānzhāng' },
  pair: { en: 'Pair', zh: '对子', py: 'duìzi' },
  triple: { en: 'Triple', zh: '三张', py: 'sānzhāng' },
  fullHouse: { en: 'Full house', zh: '三带二', py: 'sān dài èr' },
  straight: { en: 'Straight', zh: '顺子', py: 'shùnzi' },
  consecutivePairs: { en: 'Consecutive pairs', zh: '木板', py: 'mùbǎn' },
  steelPlate: { en: 'Steel plate', zh: '钢板', py: 'gāngbǎn' },
  bomb: { en: 'Bomb', zh: '炸弹', py: 'zhàdàn' },
  straightFlush: { en: 'Straight flush', zh: '同花顺', py: 'tónghuāshùn' },
  jokerBomb: { en: 'Joker bomb', zh: '天王炸', py: 'tiānwáng zhà' },
};

export const PLACES = [
  { en: '1st', zh: '头游', py: 'tóuyóu', cls: 'p1' },
  { en: '2nd', zh: '二游', py: 'èryóu', cls: 'p2' },
  { en: '3rd', zh: '三游', py: 'sānyóu', cls: 'p3' },
  { en: 'Last', zh: '末游', py: 'mòyóu', cls: 'p4' },
];
