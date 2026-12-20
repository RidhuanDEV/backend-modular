import { z } from "zod";

// Zod compiles schemas with `new Function`, which the Content-Security-Policy blocks.
z.config({ jitless: true });

/**
 * The limits every backend enforces. docs/API-CONTRACT.md lists them, and the
 * backends' strict-validation check proves them. Change both sides together.
 */
export const LIMITS = {
  email: 255,
  passwordCharacters: 6,
  passwordBytes: 72,
  roleName: 64,
  permissionName: 128,
  title: 160,
  body: 4000,
  pageSize: 100,
  // @feature:uploads:start
  fileBytes: 10 * 1024 * 1024,
  // @feature:uploads:end
} as const;

const encoder = new TextEncoder();

function fitsPasswordHash(value: string): boolean {
  return encoder.encode(value).length <= LIMITS.passwordBytes;
}

function hasNoRepeats(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(LIMITS.email, `Use at most ${LIMITS.email} characters`)
  .pipe(z.email("Enter an email address such as name@company.com"));

const newPassword = z
  .string()
  .min(
    LIMITS.passwordCharacters,
    `Use at least ${LIMITS.passwordCharacters} characters`,
  )
  .refine(fitsPasswordHash, `Use at most ${LIMITS.passwordBytes} bytes`);

function nameUpTo(maximum: number) {
  return z
    .string()
    .trim()
    .min(1, "Enter a name")
    .max(maximum, `Use at most ${maximum} characters`);
}

// Requests are strict: an unknown field is a bug here, and the backend rejects it.
export const credentials = z.strictObject({
  email,
  password: z
    .string()
    .min(1, "Enter your password")
    .refine(fitsPasswordHash, `Use at most ${LIMITS.passwordBytes} bytes`),
});

export const registration = z.strictObject({ email, password: newPassword });

export const newUser = z.strictObject({
  email,
  password: newPassword,
  roleId: z.guid("Choose a role"),
});

export const userChanges = z.strictObject({
  email,
  roleId: z.guid("Choose a role"),
});

export const roleName = z.strictObject({ name: nameUpTo(LIMITS.roleName) });

export const permissionName = z.strictObject({
  name: nameUpTo(LIMITS.permissionName),
});

export const roleGrants = z.strictObject({
  permissionIds: z
    .array(z.guid())
    .min(1, "Choose at least one permission")
    .refine(hasNoRepeats, "Choose each permission once"),
});

export const userListQuery = z.strictObject({
  page: z.int().min(1),
  limit: z.int().min(1).max(LIMITS.pageSize),
  search: z.string().trim().max(LIMITS.email).optional(),
  sortBy: z.enum(["email", "createdAt"]).optional(),
  orderBy: z.enum(["asc", "desc"]).optional(),
});

export const pageQuery = z.strictObject({ page: z.int().min(1) }).partial();
// @feature:notifications:start

export const newNotification = z.strictObject({
  recipientId: z.guid("Choose a recipient"),
  title: z
    .string()
    .trim()
    .min(1, "Enter a title")
    .max(LIMITS.title, `Use at most ${LIMITS.title} characters`)
    // The title becomes the email subject, where a line break would add headers.
    .regex(/^[^\r\n\0]*$/, "Keep the title on one line"),
  body: z
    .string()
    .trim()
    .min(1, "Enter a message")
    .max(LIMITS.body, `Use at most ${LIMITS.body} characters`),
});

export const notification = z.object({
  id: z.guid(),
  title: z.string(),
  body: z.string(),
  readAt: z.iso.datetime({ offset: true }).nullable(),
  createdAt: z.iso.datetime({ offset: true }),
});
// @feature:notifications:end
// @feature:uploads:start

/** The file types every backend accepts. They also fill the file picker's filter. */
export const FILE_TYPES = ["image/png", "image/jpeg", "application/pdf"];

export const newFile = z.strictObject({
  file: z
    .file()
    .mime(FILE_TYPES, "Choose a PNG, JPEG or PDF file")
    .min(1, "This file is empty")
    .max(LIMITS.fileBytes, "Use a file up to 10 MB"),
});

export const uploadedFile = z.object({
  id: z.guid(),
  originalName: z.string(),
  mimeType: z.string(),
  size: z.int(),
  createdAt: z.iso.datetime({ offset: true }),
});
// @feature:uploads:end

// Replies may gain fields, so unknown ones are dropped instead of rejected.
export const accessToken = z.object({ token: z.string().min(1) });

export const permission = z.object({ id: z.guid(), name: z.string() });

export const profile = z.object({
  id: z.guid(),
  email: z.string(),
  roleId: z.guid(),
  permissions: z.array(z.string()),
});

export const user = z.object({
  id: z.guid(),
  email: z.string(),
  roleId: z.guid(),
  role: z.object({ id: z.guid(), name: z.string() }),
});

export const role = z
  .object({
    id: z.guid(),
    name: z.string(),
    permissions: z.array(z.object({ permission })),
  })
  .transform(({ permissions, ...rest }) => ({
    ...rest,
    permissions: permissions.map((grant) => grant.permission),
  }));

export const pageMeta = z.object({
  page: z.int(),
  limit: z.int(),
  totalItems: z.int(),
  totalPages: z.int(),
  hasNextPage: z.boolean(),
  hasPrevPage: z.boolean(),
});

export const saved = z.object({ id: z.guid() });
/** For endpoints without a request part, such as a GET body. */
export const none = z.undefined();
/** For replies the interface does not read, including 204. */
export const ignored = z.unknown().transform(() => undefined);

export type Credentials = z.output<typeof credentials>;
export type Registration = z.output<typeof registration>;
export type NewUser = z.output<typeof newUser>;
export type UserChanges = z.output<typeof userChanges>;
export type NameInput = z.output<typeof roleName>;
export type UserListQuery = z.output<typeof userListQuery>;
export type Permission = z.output<typeof permission>;
export type Profile = z.output<typeof profile>;
export type User = z.output<typeof user>;
export type Role = z.output<typeof role>;
export type PageMeta = z.output<typeof pageMeta>;
// @feature:notifications:start
export type NewNotification = z.output<typeof newNotification>;
export type Notification = z.output<typeof notification>;
// @feature:notifications:end
// @feature:uploads:start
export type UploadedFile = z.output<typeof uploadedFile>;
// @feature:uploads:end
