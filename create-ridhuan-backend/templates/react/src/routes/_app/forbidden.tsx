import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/forbidden")({
  component: ForbiddenPage,
});

function ForbiddenPage() {
  return (
    <div className="stack">
      <h1>You cannot open this page</h1>
      <p>Your role does not include it. Ask an administrator for access.</p>
      <Link to="/">Go to your account</Link>
    </div>
  );
}
