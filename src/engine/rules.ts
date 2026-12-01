// House-rule toggles (Settings) with the spec's defaults.

export interface Rules {
  /** 报牌: exact counts only at 10 or fewer cards. */
  realisticCounts: boolean;
  /** A必打: levels cap at A and the A hand must be won. When off, reaching A wins outright. */
  aMustBePlayed: boolean;
  /** Fail 3 hands played at your A level → back to 2. */
  threeStrikes: boolean;
  /** Climbing past A with a qualifying finish wins immediately. */
  jumpPastAWins: boolean;
  /** Last place tributes even when they are 1st place's partner (1st + 4th finish). */
  tributeFromPartner: boolean;
}

export const DEFAULT_RULES: Rules = {
  realisticCounts: true,
  aMustBePlayed: true,
  threeStrikes: true,
  jumpPastAWins: false,
  tributeFromPartner: true,
};

export const partnerOf = (seat: number) => (seat + 2) % 4;
export const teamOf = (seat: number) => (seat % 2) as 0 | 1;
/** Play goes counterclockwise: 0 (me, bottom) → 1 (right) → 2 (top) → 3 (left). */
export const nextSeat = (seat: number) => (seat + 1) % 4;
/** Clockwise neighbour (used for tied double tribute). */
export const clockwiseSeat = (seat: number) => (seat + 3) % 4;
