import { createMemoryHistory } from "vue-router";
import { screen, waitFor } from "@testing-library/vue";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, describe, expect, it } from "vitest";
import { fakeBackend, ID, ME, ok, refused } from "@/core/test/backend";
// @feature:notifications:start
import { note, stream } from "@/core/test/backend";
// @feature:notifications:end
import { createAdminApp } from "./create";
import { createServices } from "./services";

const admin = { id: ID, name: "admin", permissions: [] };
const user = { id: ID, email: ME.email, roleId: ID, role: admin };
const meta = {
  page: 1,
  limit: 10,
  totalItems: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPrevPage: false,
};

let unmount = (): void => undefined;

function open(path: string, routes: Parameters<typeof fakeBackend>[0] = {}) {
  const backend = fakeBackend({
    "POST /api/auth/login": () => ok({ token: "fresh" }),
    "GET /api/auth/me": () => ok(ME),
    "GET /api/users": () => ok([user], meta),
    "GET /api/roles": () => ok([admin]),
    ...routes,
  });
  const services = createServices(backend.session, backend.api);
  const history = createMemoryHistory();
  history.replace(path);
  const { app, router } = createAdminApp(services, history);
  const root = document.createElement("div");
  document.body.append(root);
  app.mount(root);
  unmount = () => {
    app.unmount();
    root.remove();
  };
  return { ...backend, router };
}

/** Colors need a real browser, so contrast is not checked here. */
async function accessibilityProblems(): Promise<string[]> {
  const options = { rules: { "color-contrast": { enabled: false } } };
  const { violations } = await axe.run(document.body, options);
  return violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html ?? ""}`);
}

afterEach(() => {
  unmount();
});

describe("app", () => {
  it("asks a visitor to sign in, then returns to the requested page", async () => {
    const { router } = open("/users");
    await userEvent.type(await screen.findByLabelText("Email"), ME.email);
    await userEvent.type(screen.getByLabelText("Password"), "secret-password");
    expect(await accessibilityProblems()).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Users" })).toBeVisible();
    expect(router.currentRoute.value.path).toBe("/users");
    await screen.findByRole("cell", { name: ME.email });
    expect(await accessibilityProblems()).toEqual([]);
  });

  it("shows field errors and sends nothing for invalid input", async () => {
    const { calls } = open("/login");
    await userEvent.type(await screen.findByLabelText("Email"), "person");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText(/Enter an email address/)).toBeVisible();
    expect(screen.getByText("Enter your password")).toBeVisible();
    await waitFor(() => {
      expect(screen.getByLabelText("Email")).toHaveFocus();
    });
    expect(calls).toHaveLength(0);
  });

  it("shows the server's message when the password is wrong", async () => {
    open("/login", {
      "POST /api/auth/login": () => refused(401, "Invalid credentials"),
    });
    await userEvent.type(await screen.findByLabelText("Email"), ME.email);
    await userEvent.type(screen.getByLabelText("Password"), "wrong-password");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid credentials",
    );
  });

  it("hides and refuses pages without the permission", async () => {
    const backend = { ...ME, permissions: [] };
    const { session, router } = open("/login", {
      "GET /api/auth/me": () => ok(backend),
    });
    session.start("fresh");
    await router.push("/users");
    await screen.findByRole("heading", { name: "You cannot open this page" });
    expect(screen.queryByRole("link", { name: "Users" })).toBeNull();
  });

  it("adds a role, reports it and reloads the list", async () => {
    const { session, router, calls } = open("/login", {
      "POST /api/roles": () => ok({ id: ID }),
    });
    session.start("fresh");
    await router.push("/roles");
    await userEvent.click(
      await screen.findByRole("button", { name: "Add role" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Add role" });
    expect(await accessibilityProblems()).toEqual([]);
    await userEvent.type(screen.getByLabelText("Name"), "  Editor ");
    await userEvent.click(
      screen.getAllByRole("button", { name: "Add role" }).at(-1) ?? dialog,
    );
    expect(await screen.findByText("Saved Editor.")).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
    const sent = calls.find((call) => call.method === "POST");
    expect(sent?.body).toEqual({ name: "Editor" });
    const reads = calls.filter((call) => call.url === "/api/roles");
    expect(reads.filter((call) => call.method === "GET")).toHaveLength(2);
  });
  // @feature:notifications:start

  it("counts unread notifications and announces a new one", async () => {
    const arrived = {
      ...note,
      id: ME.roleId.replace("1", "2"),
      title: "Invoice",
    };
    let inbox = [note];
    const { session, router } = open("/login", {
      "GET /api/notifications": () => ok(inbox),
      "GET /api/notifications/stream": (call) => {
        if (call.headers.get("Last-Event-ID") !== note.id) {
          return refused(400, "Unknown notification cursor");
        }
        inbox = [arrived, note];
        return stream(
          `event: notification\ndata: ${JSON.stringify(arrived)}\n\n`,
        );
      },
    });
    session.start("fresh");
    await router.push("/");
    expect(await screen.findByText("New notification: Invoice")).toBeVisible();
    const bell = await screen.findByRole("button", {
      name: "Notifications, 2 unread",
    });
    expect(bell).toHaveTextContent("2");
    // The panel stays hidden until the button opens it.
    const hidden = { name: "Invoice", hidden: true };
    expect(screen.getByRole("heading", hidden)).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
  });
  // @feature:notifications:end
});
