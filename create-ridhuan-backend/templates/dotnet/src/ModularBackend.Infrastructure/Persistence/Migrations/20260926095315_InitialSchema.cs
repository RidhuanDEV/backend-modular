using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace ModularBackend.Infrastructure.Persistence.Migrations;

/// <inheritdoc />
public partial class InitialSchema : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        // @feature:redis:start
        migrationBuilder.CreateTable(
            name: "cache_generation",
            columns: table => new
            {
                Id = table.Column<int>(type: "integer", nullable: false)
                    .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                Version = table.Column<long>(type: "bigint", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_cache_generation", x => x.Id);
            });
        // @feature:redis:end

        // @feature:rbac:start
        migrationBuilder.CreateTable(
            name: "permissions",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                Name = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: false),
                CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                xmin = table.Column<uint>(type: "xid", rowVersion: true, nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_permissions", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "roles",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                Name = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                xmin = table.Column<uint>(type: "xid", rowVersion: true, nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_roles", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "role_permissions",
            columns: table => new
            {
                RoleId = table.Column<Guid>(type: "uuid", nullable: false),
                PermissionId = table.Column<Guid>(type: "uuid", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_role_permissions", x => new { x.RoleId, x.PermissionId });
                table.ForeignKey(
                    name: "FK_role_permissions_permissions_PermissionId",
                    column: x => x.PermissionId,
                    principalTable: "permissions",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_role_permissions_roles_RoleId",
                    column: x => x.RoleId,
                    principalTable: "roles",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });
        // @feature:rbac:end

        // @feature:auth:start
        migrationBuilder.CreateTable(
            name: "users",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                Email = table.Column<string>(type: "text", nullable: false),
                PasswordHash = table.Column<string>(type: "text", nullable: false),
                // @feature:rbac:start
                RoleId = table.Column<Guid>(type: "uuid", nullable: false),
                // @feature:rbac:end
                DeletedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                xmin = table.Column<uint>(type: "xid", rowVersion: true, nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_users", x => x.Id);
                // @feature:rbac:start
                table.ForeignKey(
                    name: "FK_users_roles_RoleId",
                    column: x => x.RoleId,
                    principalTable: "roles",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Restrict);
                // @feature:rbac:end
            });
        // @feature:auth:end

        // @feature:audit:start
        migrationBuilder.CreateTable(
            name: "activity_logs",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                UserId = table.Column<Guid>(type: "uuid", nullable: true),
                ActorIdSnapshot = table.Column<Guid>(type: "uuid", nullable: true),
                ActorEmailSnapshot = table.Column<string>(type: "text", nullable: true),
                Module = table.Column<string>(type: "text", nullable: false),
                Behavior = table.Column<string>(type: "text", nullable: false),
                EntityId = table.Column<Guid>(type: "uuid", nullable: true),
                EndpointId = table.Column<string>(type: "text", nullable: false),
                RequestId = table.Column<string>(type: "text", nullable: false),
                Before = table.Column<string>(type: "jsonb", nullable: true),
                After = table.Column<string>(type: "jsonb", nullable: true),
                CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_activity_logs", x => x.Id);
                // @feature:auth:start
                table.ForeignKey(
                    name: "FK_activity_logs_users_UserId",
                    column: x => x.UserId,
                    principalTable: "users",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.SetNull);
                // @feature:auth:end
            });
        // @feature:audit:end

        // @feature:uploads:start
        migrationBuilder.CreateTable(
            name: "stored_files",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                Storage = table.Column<string>(type: "text", nullable: false),
                ObjectKey = table.Column<string>(type: "text", nullable: false),
                OriginalName = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                MimeType = table.Column<string>(type: "text", nullable: false),
                Size = table.Column<long>(type: "bigint", nullable: false),
                UploaderId = table.Column<Guid>(type: "uuid", nullable: true),
                CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_stored_files", x => x.Id);
                table.ForeignKey(
                    name: "FK_stored_files_users_UploaderId",
                    column: x => x.UploaderId,
                    principalTable: "users",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.SetNull);
            });
        // @feature:uploads:end

        // @feature:redis:start
        migrationBuilder.InsertData(
            table: "cache_generation",
            columns: new[] { "Id", "Version" },
            values: new object[] { 1, 0L });
        // @feature:redis:end

        // @feature:audit:start
        migrationBuilder.CreateIndex(
            name: "IX_activity_logs_CreatedAt",
            table: "activity_logs",
            column: "CreatedAt");

        migrationBuilder.CreateIndex(
            name: "IX_activity_logs_EndpointId_CreatedAt",
            table: "activity_logs",
            columns: new[] { "EndpointId", "CreatedAt" });

        migrationBuilder.CreateIndex(
            name: "IX_activity_logs_Module_EntityId_CreatedAt",
            table: "activity_logs",
            columns: new[] { "Module", "EntityId", "CreatedAt" });

        migrationBuilder.CreateIndex(
            name: "IX_activity_logs_RequestId",
            table: "activity_logs",
            column: "RequestId");

        migrationBuilder.CreateIndex(
            name: "IX_activity_logs_UserId_CreatedAt",
            table: "activity_logs",
            columns: new[] { "UserId", "CreatedAt" });
        // @feature:audit:end

        // @feature:rbac:start
        migrationBuilder.CreateIndex(
            name: "IX_permissions_Name",
            table: "permissions",
            column: "Name",
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_role_permissions_PermissionId",
            table: "role_permissions",
            column: "PermissionId");

        migrationBuilder.CreateIndex(
            name: "IX_roles_Name",
            table: "roles",
            column: "Name",
            unique: true);
        // @feature:rbac:end

        // @feature:uploads:start
        migrationBuilder.CreateIndex(
            name: "IX_stored_files_ObjectKey",
            table: "stored_files",
            column: "ObjectKey",
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_stored_files_UploaderId_CreatedAt",
            table: "stored_files",
            columns: new[] { "UploaderId", "CreatedAt" });
        // @feature:uploads:end

        // @feature:auth:start
        migrationBuilder.CreateIndex(
            name: "IX_users_Email",
            table: "users",
            column: "Email",
            unique: true);
        // @feature:auth:end

        // @feature:rbac:start
        migrationBuilder.CreateIndex(
            name: "IX_users_RoleId",
            table: "users",
            column: "RoleId");
        // @feature:rbac:end
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        // @feature:audit:start
        migrationBuilder.DropTable(
            name: "activity_logs");
        // @feature:audit:end

        // @feature:redis:start
        migrationBuilder.DropTable(
            name: "cache_generation");
        // @feature:redis:end

        // @feature:rbac:start
        migrationBuilder.DropTable(
            name: "role_permissions");
        // @feature:rbac:end

        // @feature:uploads:start
        migrationBuilder.DropTable(
            name: "stored_files");
        // @feature:uploads:end

        // @feature:rbac:start
        migrationBuilder.DropTable(
            name: "permissions");
        // @feature:rbac:end

        // @feature:auth:start
        migrationBuilder.DropTable(
            name: "users");
        // @feature:auth:end

        // @feature:rbac:start
        migrationBuilder.DropTable(
            name: "roles");
        // @feature:rbac:end
    }
}
