import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { profileQuery } from "@/app/queries";
import { Shell } from "@/features/session/shell";

export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context, location }) => {
    const isSignedIn = await context.api.restore();
    if (!isSignedIn) {
      throw redirect({ to: "/login", search: { redirect: location.href } });
    }
    const reply = await context.queryClient.query({
      ...profileQuery(context.api),
      staleTime: "static",
    });
    return { profile: reply.data };
  },
  component: AppLayout,
});

function AppLayout() {
  return (
    <Shell>
      <Outlet />
    </Shell>
  );
}
