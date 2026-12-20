import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { createContext, use } from "react";
import { ApiClient } from "@/core/api/client";
import { ApiError } from "@/core/api/errors";
import { Notices } from "@/core/notices";
import { Session } from "@/core/session";

const FRESH_MS = 30_000;
const MAX_RETRIES = 2;

export interface Services {
  readonly api: ApiClient;
  readonly session: Session;
  readonly notices: Notices;
  readonly queryClient: QueryClient;
}

function createQueryClient(): QueryClient {
  // A refusal can mean that the grants changed, so the profile is read again.
  const onError = (error: Error): void => {
    if (error instanceof ApiError && error.status === 403) {
      void client.invalidateQueries({ queryKey: ["session"] });
    }
  };
  const client = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: FRESH_MS,
        // Only an unreachable server is worth asking again. Writes never repeat.
        retry: (failures, error) =>
          failures < MAX_RETRIES &&
          error instanceof ApiError &&
          (error.kind === "offline" || error.kind === "timeout"),
      },
    },
  });
  return client;
}

export function createServices(
  session = new Session(),
  api = new ApiClient(session),
): Services {
  return {
    api,
    session,
    notices: new Notices(),
    queryClient: createQueryClient(),
  };
}

export const ServicesContext = createContext<Services | null>(null);

export function useServices(): Services {
  const services = use(ServicesContext);
  if (services === null) {
    throw new Error("Wrap the component in ServicesContext");
  }
  return services;
}
