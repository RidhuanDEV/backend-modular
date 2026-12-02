import bcrypt from "bcrypt";
import { prisma, disconnectPrisma } from "../config/prisma.js";
// @feature:rbac:start
import { PERMISSION_GROUPS } from "../constants/permissions.constants.js";

const ROLE_NAMES = ["admin", "user"] as const;
// @feature:rbac:end
const SALT_ROUNDS = 12;

// @feature:rbac:start
function getPermissionNames(): string[] {
  return Object.values(PERMISSION_GROUPS).flatMap((group) =>
    Object.values(group),
  );
}

async function seedRoles(): Promise<void> {
  for (const name of ROLE_NAMES) {
    await prisma.role.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }
}

async function seedPermissions(): Promise<void> {
  for (const name of getPermissionNames()) {
    await prisma.permission.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }
}

async function seedAdminRolePermissions(): Promise<void> {
  const adminRole = await prisma.role.findUniqueOrThrow({
    where: { name: "admin" },
  });
  const permissions = await prisma.permission.findMany({
    select: { id: true },
  });

  for (const permission of permissions) {
    await prisma.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: adminRole.id,
          permissionId: permission.id,
        },
      },
      update: {},
      create: {
        roleId: adminRole.id,
        permissionId: permission.id,
      },
    });
  }
}
// @feature:rbac:end

interface BootstrapUserConfig {
  label: string;
  emailEnvKey: string;
  passwordEnvKey: string;
  // @feature:rbac:start
  roleName: (typeof ROLE_NAMES)[number];
  // @feature:rbac:end
}

async function seedBootstrapUser(config: BootstrapUserConfig): Promise<void> {
  const email = process.env[config.emailEnvKey]?.trim().toLowerCase();
  const password = process.env[config.passwordEnvKey];

  if (!email || !password) {
    console.log(
      `Skipping bootstrap ${config.label} seed; ${config.emailEnvKey} or ${config.passwordEnvKey} is missing`,
    );
    return;
  }

  // Template placeholders are public; never let them become a production login.
  if (
    process.env["NODE_ENV"] === "production" &&
    (password.length < 12 || /change_this|replace|example/i.test(password))
  ) {
    throw new Error(
      `${config.passwordEnvKey} must be a generated password of at least 12 characters in production`,
    );
  }

  // @feature:rbac:start
  const role = await prisma.role.findUniqueOrThrow({
    where: { name: config.roleName },
  });
  // @feature:rbac:end
  const existingUser = await prisma.user.findUnique({ where: { email } });

  if (existingUser) {
    await prisma.user.update({
      where: { id: existingUser.id },
      data: {
        // @feature:rbac:start
        roleId: role.id,
        // @feature:rbac:end
        deletedAt: null,
      },
    });
    return;
  }

  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

  await prisma.user.create({
    data: {
      email,
      password: hashedPassword,
      // @feature:rbac:start
      roleId: role.id,
      // @feature:rbac:end
    },
  });
}

async function main(): Promise<void> {
  // @feature:rbac:start
  await seedRoles();
  await seedPermissions();
  await seedAdminRolePermissions();
  // @feature:rbac:end
  await seedBootstrapUser({
    label: "admin",
    emailEnvKey: "ADMIN_EMAIL",
    passwordEnvKey: "ADMIN_PASSWORD",
    // @feature:rbac:start
    roleName: "admin",
    // @feature:rbac:end
  });
  await seedBootstrapUser({
    label: "user",
    emailEnvKey: "USER_EMAIL",
    passwordEnvKey: "USER_PASSWORD",
    // @feature:rbac:start
    roleName: "user",
    // @feature:rbac:end
  });
}

try {
  await main();
  console.log("Database seed completed");
} finally {
  await disconnectPrisma();
}
