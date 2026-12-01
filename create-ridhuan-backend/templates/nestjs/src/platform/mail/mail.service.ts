import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import nodemailer from "nodemailer";
import type { AppConfig } from "../../config/env.validation";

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

function isLocalSmtpHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return (
    LOCAL_SMTP_HOSTS.has(normalized) ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local") ||
    normalized.endsWith(".test")
  );
}

@Injectable()
export class MailService {
  constructor(private readonly config: ConfigService<AppConfig, true>) {}
  async send(input: {
    to: string;
    subject: string;
    text: string;
  }): Promise<void> {
    if (!this.config.get("SMTP_ENABLED", { infer: true }))
      throw new ServiceUnavailableException("SMTP is disabled");
    const host = this.config.get("SMTP_HOST", { infer: true });
    const from = this.config.get("SMTP_FROM", { infer: true });
    if (!host || !from)
      throw new ServiceUnavailableException("SMTP is not configured");
    for (const [field, value] of Object.entries({
      from,
      to: input.to,
      subject: input.subject,
    })) {
      if (HEADER_INJECTION_PATTERN.test(value)) {
        throw new BadRequestException(
          `Unsafe email header in ${field}: CR, LF, and NUL characters are forbidden`,
        );
      }
    }
    const nodeEnv = this.config.get("NODE_ENV", { infer: true });
    if (nodeEnv !== "production" && !isLocalSmtpHost(host)) {
      const allowlist = this.config.get("EMAIL_DEV_ALLOWLIST", { infer: true });
      const normalizedRecipient = input.to.trim().toLowerCase();
      const allowed = allowlist.some((entry) =>
        entry.startsWith("@")
          ? normalizedRecipient.endsWith(entry)
          : normalizedRecipient === entry,
      );
      if (!allowed) {
        throw new ServiceUnavailableException(
          `Blocked non-production email to external SMTP host '${host}': configure a local mail sink or add recipient/domain to EMAIL_DEV_ALLOWLIST`,
        );
      }
    }
    const user = this.config.get("SMTP_USER", { infer: true });
    const password = this.config.get("SMTP_PASSWORD", { infer: true });
    const transport = nodemailer.createTransport({
      host,
      port: this.config.get("SMTP_PORT", { infer: true }),
      secure: this.config.get("SMTP_SECURE", { infer: true }),
      // Bound SMTP phases so shutdown and lease recovery cannot stall indefinitely.
      connectionTimeout: 5_000,
      greetingTimeout: 5_000,
      socketTimeout: 10_000,
      ...(user && password ? { auth: { user, pass: password } } : {}),
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        transport.sendMail({
          from,
          to: input.to,
          subject: input.subject,
          text: input.text,
        }),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            transport.close();
            reject(new Error("SMTP delivery deadline exceeded"));
          }, 25_000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
      transport.close();
    }
  }
}
