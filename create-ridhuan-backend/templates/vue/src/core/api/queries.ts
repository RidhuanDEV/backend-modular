import type { z } from "zod";
import type { ApiClient, ApiRequest } from "./client";
import type { Endpoint, Resource } from "./endpoints";

/** Options for any TanStack Query adapter. The key always holds the whole request. */
export function queryFor<
  Path extends string,
  Body extends z.ZodType,
  Query extends z.ZodType,
  Data extends z.ZodType,
>(
  api: ApiClient,
  endpoint: Endpoint<Path, Body, Query, Data>,
  request: ApiRequest<Path, Body, Query>,
) {
  return {
    queryKey: [endpoint.resource, endpoint.path, request] as const,
    queryFn: ({ signal }: { readonly signal: AbortSignal }) =>
      api.call(endpoint, request, signal),
  };
}

export function listAll<Path extends string, Item>(
  api: ApiClient,
  endpoint: Parameters<typeof api.all<Path, Item>>[0],
) {
  return {
    queryKey: [endpoint.resource, endpoint.path, "all"] as const,
    queryFn: ({ signal }: { readonly signal: AbortSignal }) =>
      api.all(endpoint, signal),
  };
}

interface Invalidator {
  invalidateQueries(filter: {
    readonly queryKey: readonly [Resource];
  }): Promise<void>;
}

/** Refetches exactly what the registry says a write changed. */
export async function refreshAfter(
  client: Invalidator,
  endpoint: { readonly changes: readonly Resource[] },
): Promise<void> {
  const refreshes = endpoint.changes.map((resource) =>
    client.invalidateQueries({ queryKey: [resource] }),
  );
  await Promise.all(refreshes);
}
