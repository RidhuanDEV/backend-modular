import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { injectServices } from "@/app/services";
import { credentials, type Credentials } from "@/core/api/schemas";
import { safeRedirect } from "@/core/navigation";
import { CredentialsForm } from "./credentials-form";

@Component({
  selector: "app-login-page",
  imports: [CredentialsForm, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="centered">
      <div class="panel panel-narrow stack">
        <h1>Sign in</h1>
        <app-credentials-form
          label="Sign in"
          [schema]="credentials"
          autocomplete="current-password"
          [send]="login"
        />
        <p>No account yet? <a routerLink="/register">Create an account</a></p>
      </div>
    </main>
  `,
})
export class LoginPage {
  protected readonly credentials = credentials;
  private readonly api = injectServices().api;
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly login = async (value: Credentials): Promise<void> => {
    await this.api.login(value);
    const target = this.route.snapshot.queryParamMap.get("redirect");
    await this.router.navigateByUrl(safeRedirect(target));
  };
}
