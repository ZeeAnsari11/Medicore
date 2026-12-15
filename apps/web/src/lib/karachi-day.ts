/** Today's calendar day (yyyy-mm-dd) in Pakistan time (UTC+5, no DST), whatever the browser's own time zone is. */
export const karachiToday = (offsetDays = 0): string =>
  new Date(Date.now() + 5 * 3600_000 + offsetDays * 86400_000).toISOString().slice(0, 10);

/** The Pakistan-time calendar day (yyyy-mm-dd) of a stored timestamp. */
export const karachiDayOf = (iso: string): string => new Date(new Date(iso).getTime() + 5 * 3600_000).toISOString().slice(0, 10);
