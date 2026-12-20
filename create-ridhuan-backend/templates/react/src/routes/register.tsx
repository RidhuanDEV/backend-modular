import { createFileRoute, Link } from "@tanstack/react-router";
import { RegisterForm } from "@/features/session/register-form";

export const Route = createFileRoute("/register")({ component: RegisterPage });

function RegisterPage() {
  const navigate = Route.useNavigate();
  return (
    <main className="centered">
      <div className="panel panel-narrow stack">
        <h1>Create an account</h1>
        <RegisterForm onDone={() => navigate({ to: "/" })} />
        <p>
          Already registered? <Link to="/login">Sign in</Link>
        </p>
      </div>
    </main>
  );
}
