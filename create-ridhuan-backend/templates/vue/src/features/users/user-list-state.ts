import { z } from "zod";
import { userListQuery } from "@/core/api/schemas";

const { search, sortBy, orderBy } = userListQuery.shape;

/** The address holds the list state. An invalid part falls back to its default. */
export const userListState = z.object({
  page: z.coerce.number().pipe(userListQuery.shape.page).catch(1),
  search: search.catch(undefined),
  sortBy: sortBy.catch(undefined),
  orderBy: orderBy.catch(undefined),
});
