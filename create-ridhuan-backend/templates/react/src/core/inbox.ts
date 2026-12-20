import type { Notification } from "./api/schemas";

const SHOWN = 5;
const LARGEST_COUNT = 9;

export interface UnreadSummary {
  /** Short text for the badge, such as "3" or "9+". Empty without unread items. */
  readonly badge: string;
  readonly label: string;
  readonly latest: readonly Notification[];
}

export function summarizeUnread(items: readonly Notification[]): UnreadSummary {
  const unread = items.filter((item) => item.readAt === null);
  const count =
    unread.length > LARGEST_COUNT ? `${LARGEST_COUNT}+` : `${unread.length}`;
  return {
    badge: unread.length === 0 ? "" : count,
    label:
      unread.length === 0 ? "Notifications" : `Notifications, ${count} unread`,
    latest: unread.slice(0, SHOWN),
  };
}
