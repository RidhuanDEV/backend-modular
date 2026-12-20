import { VueQueryPlugin } from "@tanstack/vue-query";
import { cleanup, render, screen } from "@testing-library/vue";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";
import type { App } from "vue";
import { createServices, servicesKey } from "@/app/services";
import { fakeBackend, ID, ok, refused } from "@/core/test/backend";
import FileUpload from "./FileUpload.vue";

const photo = new File(["photo"], "photo.png", { type: "image/png" });
const saved = {
  id: ID,
  originalName: "photo.png",
  mimeType: "image/png",
  size: 5,
  createdAt: "2026-01-02T03:04:05Z",
};

function open(reply: () => Response) {
  const { api, session, calls } = fakeBackend({ "POST /api/upload": reply });
  session.start("fresh");
  const services = createServices(session, api);
  const uploaded: unknown[] = [];
  render(FileUpload, {
    props: {
      label: "Photo",
      onUploaded: (file: unknown) => uploaded.push(file),
    },
    global: {
      plugins: [
        [VueQueryPlugin, { queryClient: services.queryClient }],
        (app: App) => {
          app.provide(servicesKey, services);
        },
      ],
    },
  });
  return { calls, uploaded, input: screen.getByLabelText("Photo") };
}

afterEach(cleanup);

it("uploads the chosen file and hands over the saved details", async () => {
  const { input, uploaded } = open(() => ok(saved));
  await userEvent.upload(input, photo);
  expect(await screen.findByText("Uploaded photo.png")).toBeVisible();
  expect(uploaded).toEqual([saved]);
});

it("explains a refused file without sending it", async () => {
  const { input, calls } = open(() => ok(saved));
  const page = new File(["<p>"], "a.html", { type: "text/html" });
  await userEvent.setup({ applyAccept: false }).upload(input, page);
  expect(
    await screen.findByText("Choose a PNG, JPEG or PDF file"),
  ).toBeVisible();
  expect(input).toBeInvalid();
  expect(calls).toHaveLength(0);
});

it("shows the server's reason and allows another try", async () => {
  const { input, uploaded } = open(() =>
    refused(413, "This file is too large"),
  );
  await userEvent.upload(input, photo);
  expect(await screen.findByText("This file is too large")).toBeVisible();
  expect(input).toBeEnabled();
  expect(uploaded).toEqual([]);
});
