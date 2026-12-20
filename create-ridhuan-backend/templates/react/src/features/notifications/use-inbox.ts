import { useQuery } from "@tanstack/react-query";
import { useServices } from "@/app/services";
import { endpoints } from "@/core/api/endpoints";
import { queryFor } from "@/core/api/queries";

/** Live notifications refresh it at once. This is the backup without them. */
const BACKUP_MS = 60_000;

export function useInbox() {
  const { api } = useServices();
  return useQuery({
    ...queryFor(api, endpoints.notifications.list, {}),
    refetchInterval: BACKUP_MS,
  });
}
