/** Live feed for /api/calendar/<share id>.ics; always reflects the member's current picks. */
export const calendarFeedUrl = (shareHash: string) => `${window.location.origin}/api/calendar/${shareHash}.ics`;
