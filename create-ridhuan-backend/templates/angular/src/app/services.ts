import {
  MutationCache,
  QueryCache,
  QueryClient,
} from "@tanstack/angular-query";
import { inject, InjectionToken } from "@angular/core";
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
  const queryClient = createQueryClient();
  // Nothing from one account may stay visible to the next one.
  session.onEnd(() => {
    queryClient.clear();
  });
  return { api, session, notices: new Notices(), queryClient };
}

export const SERVICES = new InjectionToken<Services>("services");

export function injectServices(): Services {
  return inject(SERVICES);
}
