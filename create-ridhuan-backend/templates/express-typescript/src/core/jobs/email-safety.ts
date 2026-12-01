const HEADER_INJECTION_PATTERN = /[\r\n\0]/;
const LOCAL_SMTP_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "mailhog",
  "mailpit",
  "smtp4dev",
  "inbucket",
]);

export function assertSafeEmailHeaders(headers: {
  from: string;
  to: string;
  subject: string;
}): void {
  for (const [field, value] of Object.entries(headers)) {
    if (HEADER_INJECTION_PATTERN.test(value)) {
      throw new Error(
        `Unsafe email header in ${field}: CR, LF, and NUL characters are forbidden`,
      );
    }
  }
}

export function isLocalSmtpHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return (
    LOCAL_SMTP_HOSTS.has(normalized) ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local") ||
    normalized.endsWith(".test")
  );
}

export function assertNonProdEmailAllowed(options: {
  nodeEnv: "development" | "production" | "test";
  smtpHost: string;
  recipient: string;
  allowlist: readonly string[];
}): void {
  if (options.nodeEnv === "production") return;
  if (isLocalSmtpHost(options.smtpHost)) return;
  const normalizedRecipient = options.recipient.trim().toLowerCase();
  const allowed = options.allowlist.some((entry) => {
    const rule = entry.trim().toLowerCase();
    if (!rule) return false;
    return rule.startsWith("@")
      ? normalizedRecipient.endsWith(rule)
      : normalizedRecipient === rule;
  });
  if (!allowed) {
    throw new Error(
      `Blocked non-production email to external SMTP host '${options.smtpHost}': configure a local mail sink or add recipient/domain to EMAIL_DEV_ALLOWLIST`,
    );
  }
}
