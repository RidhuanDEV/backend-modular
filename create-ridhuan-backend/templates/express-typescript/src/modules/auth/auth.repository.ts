import type { Prisma, User } from "@prisma/client";
// @feature:rbac:start
import type { Role } from "@prisma/client";
// @feature:rbac:end
import { prisma } from "../../config/prisma.js";

type TransactionClient = Prisma.TransactionClient;

export class AuthRepository {
  async findByEmail(email: string): Promise<User | null> {
    return prisma.user.findUnique({ where: { email } });
  }

  async findById(id: string): Promise<User | null> {
    return prisma.user.findUnique({ where: { id } });
  }

  async emailExists(email: string): Promise<boolean> {
    const count = await prisma.user.count({ where: { email } });
    return count > 0;
  }

  // @feature:rbac:start
  async findRoleByName(name: string): Promise<Role | null> {
    return prisma.role.findUnique({ where: { name } });
  }

  async findPermissionNames(roleId: string): Promise<string[]> {
    const grants = await prisma.rolePermission.findMany({
      where: { roleId },
      select: { permission: { select: { name: true } } },
    });
    return grants.map((grant) => grant.permission.name).sort();
  }
  // @feature:rbac:end

  async createUser(
    data: {
      email: string;
      password: string;
      // @feature:rbac:start
      roleId: string;
      // @feature:rbac:end
    },
    trx?: TransactionClient,
  ): Promise<User> {
    const client = trx ?? prisma;
    return client.user.create({ data });
  }
}
