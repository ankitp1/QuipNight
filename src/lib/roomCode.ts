// Single-room MVP constant (multi-room 4-letter codes can be re-enabled post-MVP)
export const DEFAULT_ROOM_CODE = 'LIVE';

// Avoid easily confused letters (I, L, O, Q) for couch readability when multi-room is enabled
const ROOM_ALPHABET = 'ABCDEFGHJKMNPRSTUVWXYZ';

export function generateRoomCode(rng = Math.random): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_ALPHABET[Math.floor(rng() * ROOM_ALPHABET.length)];
  }
  return code;
}

export function normalizeRoomCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
}

export const AVATAR_COLORS = [
  '#ff4d8d',
  '#ffb703',
  '#00d2ff',
  '#7c4dff',
  '#00e676',
  '#ff6d00',
  '#f06292',
  '#26c6da',
] as const;

export function pickAvatarColor(index: number): string {
  return AVATAR_COLORS[index % AVATAR_COLORS.length];
}
