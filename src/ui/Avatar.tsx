// Original simple illustrated avatars (SVG).

export const PLAYERS = [
  { name: 'You', avatar: 'me', frame: '#f2b233' },
  { name: 'Grandpa Zhou', avatar: 'grandpa', frame: '#d0453c' },
  { name: 'Lin', avatar: 'lin', frame: '#3fa45b' },
  { name: 'Uncle Wei', avatar: 'uncle', frame: '#7a55c9' },
];

export function Avatar({ kind }: { kind: string }) {
  const skin = '#f3c9a0';
  const bg = { me: '#ffe7a8', grandpa: '#ffd6d0', lin: '#d4f2dc', uncle: '#e6dcff' }[kind] ?? '#eee';
  return (
    <svg viewBox="0 0 60 60" className="avatar-svg" aria-hidden>
      <rect width="60" height="60" fill={bg} />
      {/* shoulders */}
      <path d="M8 60 Q30 38 52 60 Z" fill={kind === 'lin' ? '#e35d8c' : kind === 'uncle' ? '#3b5bdb' : kind === 'grandpa' ? '#8b5a2b' : '#2f9e44'} />
      <circle cx="30" cy="28" r="14" fill={skin} />
      {kind === 'grandpa' && (
        <>
          <path d="M16 24 Q30 8 44 24 Q40 16 30 15 Q20 16 16 24 Z" fill="#ddd" />
          <rect x="20" y="25" width="8" height="5" rx="2" fill="none" stroke="#333" strokeWidth="1.5" />
          <rect x="32" y="25" width="8" height="5" rx="2" fill="none" stroke="#333" strokeWidth="1.5" />
          <path d="M28 27 L32 27" stroke="#333" strokeWidth="1.5" />
          <path d="M24 37 Q30 41 36 37" stroke="#bbb" strokeWidth="3" fill="none" />
        </>
      )}
      {kind === 'lin' && (
        <>
          <path d="M15 30 Q14 10 30 12 Q46 10 45 30 Q42 18 30 18 Q18 18 15 30 Z" fill="#2b2b2b" />
          <path d="M15 30 L14 44 L19 40 Z M45 30 L46 44 L41 40 Z" fill="#2b2b2b" />
          <circle cx="25" cy="28" r="1.8" fill="#333" />
          <circle cx="35" cy="28" r="1.8" fill="#333" />
          <path d="M26 35 Q30 38 34 35" stroke="#c0504d" strokeWidth="1.8" fill="none" />
        </>
      )}
      {kind === 'uncle' && (
        <>
          <path d="M16 24 Q18 12 30 13 Q42 12 44 24 Q38 18 30 19 Q22 18 16 24 Z" fill="#3a2a1a" />
          <circle cx="25" cy="28" r="1.8" fill="#333" />
          <circle cx="35" cy="28" r="1.8" fill="#333" />
          <path d="M24 35 Q30 34 36 35" stroke="#3a2a1a" strokeWidth="2.5" fill="none" />
        </>
      )}
      {kind === 'me' && (
        <>
          <path d="M16 26 Q16 11 30 12 Q44 11 44 26 Q40 17 30 17 Q20 17 16 26 Z" fill="#5a3b1e" />
          <circle cx="25" cy="28" r="1.8" fill="#333" />
          <circle cx="35" cy="28" r="1.8" fill="#333" />
          <path d="M25 34 Q30 39 35 34" stroke="#333" strokeWidth="1.8" fill="none" />
        </>
      )}
    </svg>
  );
}

/** Small original mascot for 1st / 2nd place badges. */
export function Mascot({ place }: { place: number }) {
  return (
    <svg viewBox="0 0 20 20" className="mascot" aria-hidden>
      <circle cx="10" cy="11" r="8" fill={place === 1 ? '#ffd43b' : '#ffc0d9'} />
      <circle cx="7" cy="10" r="1.2" fill="#333" />
      <circle cx="13" cy="10" r="1.2" fill="#333" />
      <path d="M7 13 Q10 16 13 13" stroke="#333" strokeWidth="1.2" fill="none" />
      {place === 1 && <path d="M5 4 L7 1 L10 4 L13 1 L15 4 Z" fill="#f08c00" />}
    </svg>
  );
}
