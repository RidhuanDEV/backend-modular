import { z } from "zod";
import type { ApiClient } from "./api/client";
import { endpoints } from "./api/endpoints";
import { ApiError } from "./api/errors";
import { credentials, LIMITS, newNotification } from "./api/schemas";

const { title, body } = newNotification.shape;

/** People know an email address. The API needs the id behind it. */
export const draftNotification = z.strictObject({
  email: credentials.shape.email,
  title,
  body,
});
export type DraftNotification = z.output<typeof draftNotification>;

export async function sendNotification(
  api: ApiClient,
  draft: DraftNotification,
): Promise<void> {
  const { email, ...message } = draftNotification.parse(draft);
  const found = await api.call(endpoints.users.list, {
    query: { page: 1, limit: LIMITS.pageSize, search: email },
  });
  const recipient = found.data.find((user) => user.email === email);
  if (recipient === undefined) {
    throw new ApiError({
      kind: "invalid",
      message: `No user has the email ${email}.`,
    });
  }
  await api.call(endpoints.notifications.send, {
    body: { ...message, recipientId: recipient.id },
  });
}
