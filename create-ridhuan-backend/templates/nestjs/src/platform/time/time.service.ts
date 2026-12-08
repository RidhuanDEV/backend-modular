import { BadRequestException, Injectable } from "@nestjs/common";

@Injectable()
export class TimeService {
  now(): Date {
    return new Date();
  }
  isoUtc(instant: Date): string {
    return instant.toISOString();
  }

  parseInstant(value: string): Date {
    if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(value))
      throw new BadRequestException("Instant must include a time zone offset");
    const calendar = /^([+-]\d{6}|\d{4})-(\d{2})-(\d{2})T(\d{2}):/i.exec(value);
    if (!calendar) throw new BadRequestException("Invalid instant");
    const [, yearText, monthText, dayText, hourText] = calendar;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const localDate = new Date(0);
    localDate.setUTCFullYear(year, month - 1, day);
    const parsed = new Date(value);
    if (
      localDate.getUTCFullYear() !== year ||
      localDate.getUTCMonth() !== month - 1 ||
      localDate.getUTCDate() !== day ||
      Number(hourText) > 23 ||
      Number.isNaN(parsed.getTime())
    )
      throw new BadRequestException("Invalid instant");
    return parsed;
  }

  formatInZone(instant: Date, zone: string): string {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }).format(instant);
    } catch {
      throw new BadRequestException("Invalid IANA time zone");
    }
  }
}
