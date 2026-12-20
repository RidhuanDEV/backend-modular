import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { Router, RouterLink } from "@angular/router";
import { injectServices } from "@/app/services";
import { endpoints } from "@/core/api/endpoints";
import { LIMITS, registration, type Credentials } from "@/core/api/schemas";
import { CredentialsForm } from "./credentials-form";

@Component({
  selector: "app-register-page",
  imports: [CredentialsForm, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="centered">
      <div class="panel panel-narrow stack">
        <h1>Create an account</h1>
        <app-credentials-form
          label="Create account"
          [schema]="registration"
          autocomplete="new-password"
          [hint]="hint"
          [send]="register"
        />
        <p>Already registered? <a routerLink="/login">Sign in</a></p>
      </div>
    </main>
  `,
})
export class RegisterPage {
  protected readonly registration = registration;
  protected readonly hint = `At least ${LIMITS.passwordCharacters} characters`;
  private readonly api = injectServices().api;
  private readonly router = inject(Router);

  protected readonly register = async (body: Credentials): Promise<void> => {
    await this.api.call(endpoints.session.register, { body });
    await this.api.login(body);
    await this.router.navigateByUrl("/");
  };
}
