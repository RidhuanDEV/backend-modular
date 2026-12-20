import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Failure, Loading } from "@/components/ui/feedback";
import { describeError } from "@/core/api/errors";

interface QueryViewProps<Data> {
  query: UseQueryResult<Data>;
  loading: string;
  children: (data: Data) => ReactNode;
}

/** Shows the loading and error states, so no screen can forget them. */
export function QueryView<Data>({
  query,
  loading,
  children,
}: QueryViewProps<Data>) {
  if (query.isPending) {
    return <Loading label={loading} />;
  }
  if (query.isError) {
    return (
      <Failure
        message={describeError(query.error)}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return children(query.data);
}
