import { queryOptions, useMutation, useQuery } from "@tanstack/vue-query";
import { shallowRef, watch, type ShallowRef } from "vue";
import type { z } from "zod";
import type { ApiClient, ApiRequest } from "@/core/api/client";
import { endpoints, type Endpoint } from "@/core/api/endpoints";
import { queryFor, refreshAfter } from "@/core/api/queries";
import type { Profile } from "@/core/api/schemas";
import { useServices } from "./services";

export function profileQuery(api: ApiClient) {
  return queryOptions(queryFor(api, endpoints.session.me, {}));
}

/** The signed-in user. The router loads it before any private page opens. */
export function useProfile(): Readonly<ShallowRef<Profile>> {
  const { api, queryClient } = useServices();
  const options = profileQuery(api);
  const loaded = queryClient.getQueryData(options.queryKey);
  if (loaded === undefined) {
    throw new Error("useProfile needs a private route");
  }
  const profile = shallowRef(loaded.data);
  const { data } = useQuery(options);
  watch(data, (reply) => {
    if (reply !== undefined) {
      profile.value = reply.data;
    }
  });
  return profile;
}

/** A write that refreshes whatever the endpoint registry says it changes. */
export function useAction<
  Path extends string,
  Body extends z.ZodType,
  Query extends z.ZodType,
  Data extends z.ZodType,
>(endpoint: Endpoint<Path, Body, Query, Data>) {
  const { api, queryClient } = useServices();
  return useMutation({
    mutationFn: (request: ApiRequest<Path, Body, Query>) =>
      api.call(endpoint, request),
    onSuccess: () => refreshAfter(queryClient, endpoint),
  });
}
