import { useAction } from "@/app/queries";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { endpoints } from "@/core/api/endpoints";
import { describeError } from "@/core/api/errors";
import type { Notification } from "@/core/api/schemas";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export function InboxItem({ item }: { item: Notification }) {
  const { notices } = useServices();
  const read = useAction(endpoints.notifications.read);
  const isUnread = item.readAt === null;

  function markAsRead(): void {
    read.mutate(
      { params: { id: item.id } },
      {
        onError: (error) => {
          notices.danger(describeError(error));
        },
      },
    );
  }

  return (
    <article className={isUnread ? "message message-unread" : "message"}>
      <h2>{item.title}</h2>
      <p>{item.body}</p>
      <div className="row">
        <time className="quiet" dateTime={item.createdAt}>
          {dateFormat.format(new Date(item.createdAt))}
        </time>
        {isUnread && (
          <Button
            variant="quiet"
            aria-label={`Mark as read: ${item.title}`}
            disabled={read.isPending}
            onClick={markAsRead}
          >
            Mark as read
          </Button>
        )}
      </div>
    </article>
  );
}
