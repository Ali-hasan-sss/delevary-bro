import { describe, expect, it } from "vitest";
import { businessDate } from "./business-date.js";

function zonedTimeToUtc(localIso: string): Date {
  const [datePart, timePart] = localIso.split("T");
  if (datePart === undefined || timePart === undefined) {
    throw new Error("expected YYYY-MM-DDTHH:mm");
  }
  const [yearText, monthText, dayText] = datePart.split("-");
  const [hourText, minuteText] = timePart.split(":");
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  let utc = Date.UTC(year, month - 1, day, hour, minute, 0);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Damascus",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(new Date(utc));
    const pick = (type: string) =>
      Number(parts.find((part) => part.type === type)?.value);
    let shownHour = pick("hour");
    if (shownHour === 24) {
      shownHour = 0;
    }
    const shown = Date.UTC(
      pick("year"),
      pick("month") - 1,
      pick("day"),
      shownHour,
      pick("minute"),
      0,
    );
    const wanted = Date.UTC(year, month - 1, day, hour, minute, 0);
    utc -= shown - wanted;
  }
  return new Date(utc);
}

describe("businessDate", () => {
  it("starts the business day at 08:00 Damascus", () => {
    expect(businessDate(zonedTimeToUtc("2026-11-13T08:00"))).toBe("2026-11-13");
  });

  it("keeps 07:59 on the previous business day", () => {
    expect(businessDate(zonedTimeToUtc("2026-11-13T07:59"))).toBe("2026-11-12");
  });

  it("crosses month and year boundaries before 08:00", () => {
    expect(businessDate(zonedTimeToUtc("2026-11-01T07:59"))).toBe("2026-10-31");
    expect(businessDate(zonedTimeToUtc("2026-01-01T00:30"))).toBe("2025-12-31");
  });
});
