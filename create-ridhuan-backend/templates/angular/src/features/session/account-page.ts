import { ChangeDetectionStrategy, Component, computed } from "@angular/core";
import { injectProfile } from "@/app/queries";

@Component({
  selector: "app-account-page",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "stack" },
  template: `
    <h1>Your account</h1>
    <dl class="facts panel">
      <div>
        <dt>Email</dt>
        <dd>{{ profile().email }}</dd>
      </div>
      <div>
        <dt>Permissions</dt>
        <dd>{{ grants() }}</dd>
      </div>
    </dl>
  `,
})
export class AccountPage {
  protected readonly profile = injectProfile();
  protected readonly grants = computed(() => {
    const names = [...this.profile().permissions].sort();
    return names.length > 0 ? names.join(", ") : "None";
  });
}
