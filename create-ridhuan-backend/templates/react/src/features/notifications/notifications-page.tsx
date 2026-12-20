import { useState } from "react";
import { useProfile } from "@/app/queries";
import { QueryView } from "@/components/query-view";
import { Button } from "@/components/ui/button";
import { PERMISSIONS } from "@/core/api/endpoints";
import { can } from "@/core/navigation";
import { InboxItem } from "./inbox-item";
import { NewNotification } from "./new-notification";
import { useInbox } from "./use-inbox";

export function NotificationsPage() {
  const profile = useProfile();
  const [isWriting, setIsWriting] = useState(false);
  const inbox = useInbox();
  // The recipient is looked up in the user list, which has its own permission.
  const canSend =
    can(profile, PERMISSIONS.notifications) && can(profile, PERMISSIONS.users);

  return (
    <div className="stack">
      <header className="page-header">
        <h1>Notifications</h1>
        {canSend && (
          <Button
            onClick={() => {
              setIsWriting(true);
            }}
          >
            Write notification
          </Button>
        )}
      </header>
      <QueryView query={inbox} loading="Loading notifications">
        {({ data }) => (
          <section className="panel" aria-label="Inbox">
            {data.length === 0 && <p className="quiet">Nothing here yet.</p>}
            {data.map((item) => (
              <InboxItem key={item.id} item={item} />
            ))}
          </section>
        )}
      </QueryView>
      {isWriting && (
        <NewNotification
          onClose={() => {
            setIsWriting(false);
          }}
        />
      )}
    </div>
  );
}
