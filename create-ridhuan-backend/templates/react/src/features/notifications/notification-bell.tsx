import { Link } from "@tanstack/react-router";
import { useEffect, useId, useRef } from "react";
import { useServices } from "@/app/services";
import { Button } from "@/components/ui/button";
import { endpoints } from "@/core/api/endpoints";
import { refreshAfter } from "@/core/api/queries";
import { summarizeUnread } from "@/core/inbox";
import { followNotifications } from "@/core/live";
import { InboxItem } from "./inbox-item";
import { useInbox } from "./use-inbox";

/** Shows unread notifications and announces new ones. Mount it once. */
export function NotificationBell() {
  const { api, notices, queryClient } = useServices();
  const panel = useRef<HTMLElement>(null);
  const panelId = useId();
  const inbox = useInbox();
  const items = inbox.data?.data ?? [];
  const { badge, label, latest } = summarizeUnread(items);
  const isLoaded = inbox.isSuccess;
  const newest = useRef<string>(undefined);

  useEffect(() => {
    newest.current = items[0]?.id;
  });

  useEffect(() => {
    if (!isLoaded) {
      return;
    }
    const stop = new AbortController();
    void followNotifications(api, {
      after: newest.current,
      signal: stop.signal,
      onArrival: ({ title }) => {
        notices.success(`New notification: ${title}`);
        void refreshAfter(queryClient, endpoints.notifications.send);
      },
    });
    return () => {
      stop.abort();
    };
  }, [api, isLoaded, notices, queryClient]);

  return (
    <>
      <Button variant="icon" aria-label={label} popoverTarget={panelId}>
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16Z" />
          <path d="M10 20.5a2 2 0 0 0 4 0" />
        </svg>
        {badge !== "" && <span className="badge">{badge}</span>}
      </Button>
      <section
        ref={panel}
        id={panelId}
        popover="auto"
        aria-label="Unread notifications"
        className="bell-panel"
      >
        <div className="stack">
          {latest.length === 0 && <p className="quiet">Nothing new.</p>}
          <div>
            {latest.map((item) => (
              <InboxItem key={item.id} item={item} />
            ))}
          </div>
          <Link
            to="/notifications"
            onClick={() => {
              panel.current?.hidePopover();
            }}
          >
            See all notifications
          </Link>
        </div>
      </section>
    </>
  );
}
