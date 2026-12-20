import { createRootRouteWithContext, Link } from "@tanstack/react-router";
import type { Services } from "@/app/services";

export const Route = createRootRouteWithContext<Services>()({
  notFoundComponent: () => (
    <main className="centered">
      <div className="stack">
        <h1>Page not found</h1>
        <p>Check the address, or go back to your account.</p>
        <Link to="/">Go to your account</Link>
      </div>
    </main>
  ),
});
