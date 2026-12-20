import { linkedSignal, type Signal } from "@angular/core";
import {
  injectMutation,
  injectQuery,
  queryOptions,
} from "@tanstack/angular-query";
import type { z } from "zod";
import type { ApiClient, ApiRequest } from "@/core/api/client";
import { endpoints, type Endpoint } from "@/core/api/endpoints";
import { queryFor, refreshAfter } from "@/core/api/queries";
import type { Profile } from "@/core/api/schemas";
import { injectServices } from "./services";

export function profileQuery(api: ApiClient) {
  return queryOptions(queryFor(api, endpoints.session.me, {}));
}

/** The signed-in user. The router loads it before any private page opens. */
export function injectProfile(): Signal<Profile> {
  const { api, queryClient } = injectServices();
  const options = profileQuery(api);
  const loaded = queryClient.getQueryData(options.queryKey);
  if (loaded === undefined) {
    throw new Error("injectProfile needs a private route");
  }
  const query = injectQuery(() => options);
  return linkedSignal<Profile | undefined, Profile>({
    source: () => query.data()?.data,
    computation: (next, previous) => next ?? previous?.value ?? loaded.data,
  });
}

/** A write that refreshes whatever the endpoint registry says it changes. */
export function injectAction<
  Path extends string,
  Body extends z.ZodType,
  Query extends z.ZodType,
  Data extends z.ZodType,
>(endpoint: Endpoint<Path, Body, Query, Data>) {
  const { api, queryClient } = injectServices();
  return injectMutation(() => ({
    mutationFn: (request: ApiRequest<Path, Body, Query>) =>
      api.call(endpoint, request),
    onSuccess: () => refreshAfter(queryClient, endpoint),
  }));
}
