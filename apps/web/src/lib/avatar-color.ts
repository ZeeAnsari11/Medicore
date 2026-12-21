const PALETTE = ['#C7D2FE', '#BAE6FD', '#FDE68A', '#FBCFE8', '#BBF7D0'];

/** A soft background for a name's initials badge; the same name always gets the same colour. */
export function avatarColor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
