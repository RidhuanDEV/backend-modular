import { injectQuery } from "@tanstack/angular-query";
import { injectServices } from "@/app/services";
import { endpoints } from "@/core/api/endpoints";
import { queryFor } from "@/core/api/queries";

/** Live notifications refresh it at once. This is the backup without them. */
const BACKUP_MS = 60_000;

export function injectInbox() {
  const { api } = injectServices();
  return injectQuery(() => ({
    ...queryFor(api, endpoints.notifications.list, {}),
    refetchInterval: BACKUP_MS,
  }));
}
