/** Business day starts at 08:00 Asia/Damascus and ends before 08:00 the next calendar day. */
export const BUSINESS_DAY = {
  timeZone: "Asia/Damascus",
  startHour: 8,
} as const;

type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
};

function readPart(
  parts: Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): number {
  const value = parts.find((part) => part.type === type)?.value;
  if (value === undefined) {
    throw new Error(`missing ${type} from zoned time`);
  }
  return Number(value);
}

function zonedParts(instant: Date): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: BUSINESS_DAY.timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
  }).formatToParts(instant);
  let hour = readPart(parts, "hour");
  if (hour === 24) {
    hour = 0;
  }
  return {
    year: readPart(parts, "year"),
    month: readPart(parts, "month"),
    day: readPart(parts, "day"),
    hour,
  };
}

function formatDate(year: number, month: number, day: number): string {
  const monthText = String(month).padStart(2, "0");
  const dayText = String(day).padStart(2, "0");
  return `${String(year).padStart(4, "0")}-${monthText}-${dayText}`;
}

function previousCalendarDate(
  year: number,
  month: number,
  day: number,
): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

export function businessDate(instant: Date): string {
  const zoned = zonedParts(instant);
  if (zoned.hour < BUSINESS_DAY.startHour) {
    return previousCalendarDate(zoned.year, zoned.month, zoned.day);
  }
  return formatDate(zoned.year, zoned.month, zoned.day);
}
