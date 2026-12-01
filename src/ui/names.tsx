import { createContext, useContext } from 'react';
import { PLAYERS } from './Avatar';

/** Seat names by relative seat (0 = me). Online games provide real names; otherwise the bot names. */
export const NamesContext = createContext<string[] | null>(null);
export function useNames(): string[] {
  return useContext(NamesContext) ?? PLAYERS.map((p) => p.name);
}
