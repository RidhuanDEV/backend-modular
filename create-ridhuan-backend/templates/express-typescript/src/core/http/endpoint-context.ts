import { AsyncLocalStorage } from "node:async_hooks";
import type { EndpointId } from "./endpoint-registry.js";

export interface EndpointContext {
  endpointId: EndpointId;
  // @feature:audit:start
  auditWritten: boolean;
  auditNoMutation: boolean;
  pendingAudits: Array<() => Promise<void>>;
  // @feature:audit:end
}
const storage = new AsyncLocalStorage<EndpointContext>();
export function currentEndpoint(): EndpointContext | undefined {
  return storage.getStore();
}
export function runWithEndpoint<T>(id: EndpointId, fn: () => T): T {
  return storage.run(
    {
      endpointId: id,
      // @feature:audit:start
      auditWritten: false,
      auditNoMutation: false,
      pendingAudits: [],
      // @feature:audit:end
    },
    fn,
  );
}
