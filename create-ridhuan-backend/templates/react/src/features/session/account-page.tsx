import { useProfile } from "@/app/queries";

export function AccountPage() {
  const profile = useProfile();
  const grants = [...profile.permissions].sort();
  return (
    <div className="stack">
      <h1>Your account</h1>
      <dl className="facts panel">
        <div>
          <dt>Email</dt>
          <dd>{profile.email}</dd>
        </div>
        <div>
          <dt>Permissions</dt>
          <dd>{grants.length > 0 ? grants.join(", ") : "None"}</dd>
        </div>
      </dl>
    </div>
  );
}
