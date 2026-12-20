import { QueryClientProvider } from "@tanstack/react-query";
import { createRouter, type RouterHistory } from "@tanstack/react-router";
import { Failure, Loading, Toasts } from "@/components/ui/feedback";
import { describeError } from "@/core/api/errors";
import { routeTree } from "@/routeTree.gen";
import { ServicesContext, type Services } from "./services";

export function createAppRouter(services: Services, history?: RouterHistory) {
  const router = createRouter({
    routeTree,
    context: services,
    ...(history ? { history } : {}),
    // TanStack Query decides when data is outdated.
    defaultPreloadStaleTime: 0,
    defaultPendingComponent: () => <Loading label="Loading" />,
    defaultErrorComponent: ({ error }) => (
      <Failure
        message={describeError(error)}
        onRetry={() => void router.invalidate()}
      />
    ),
    Wrap: ({ children }) => (
      <ServicesContext value={services}>
        <QueryClientProvider client={services.queryClient}>
          {children}
          <Toasts notices={services.notices} />
        </QueryClientProvider>
      </ServicesContext>
    ),
  });
  // The guard runs again and opens the sign-in page. Only then is the cache
  // cleared: a page that is still open would request its data once more.
  // Nothing from one account may stay visible to the next one.
  services.session.onEnd(() => {
    void router.invalidate().finally(() => {
      services.queryClient.clear();
    });
  });
  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
