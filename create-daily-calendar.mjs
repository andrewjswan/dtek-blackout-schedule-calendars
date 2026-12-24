import ICalCalendar from "ical-generator";
import { getVtimezoneComponent } from "@touch4it/ical-timezones";
import { DateTime } from "luxon";

const TIMEZONE = "Europe/Kyiv";

const STATUS = {
  LIGHT: "LIGHT",
  OUTAGE: "OUTAGE",
  POSSIBLE: "POSSIBLE"
};

const SUMMARY_TEXT = {
  [STATUS.OUTAGE]: "Планове відключення",
  [STATUS.POSSIBLE]: "Можливо відключення"
};

function expandHourToHalfHours(rawStatus) {
  switch (rawStatus) {
    case "no":
      return [STATUS.OUTAGE, STATUS.OUTAGE];
    case "first":
      return [STATUS.OUTAGE, STATUS.LIGHT];
    case "second":
      return [STATUS.LIGHT, STATUS.OUTAGE];
    case "maybe":
      return [STATUS.POSSIBLE, STATUS.POSSIBLE];
    case "mfirst":
      return [STATUS.POSSIBLE, STATUS.LIGHT];
    case "msecond":
      return [STATUS.LIGHT, STATUS.POSSIBLE];
    case "yes":
    default:
      return [STATUS.LIGHT, STATUS.LIGHT];
  }
}

function parseAttentionEvent(attentionText, baseDay) {
  if (!attentionText || typeof attentionText !== "string") {
    return null;
  }

  const trimmed = attentionText.trim();
  if (!trimmed) {
    return null;
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const summary = lines[0] || "Увага! Екстрені відключення";

  const timeRangeRegex =
    /(?:з\s*)?(\d{1,2})[:.](\d{2})\s*(?:до|[-–—])\s*(\d{1,2})[:.](\d{2})/i;
  const match = trimmed.match(timeRangeRegex);

  if (match) {
    const startHour = Number(match[1]);
    const startMinute = Number(match[2]);
    const endHour = Number(match[3]);
    const endMinute = Number(match[4]);

    const start = baseDay.set({
      hour: startHour,
      minute: startMinute,
      second: 0,
      millisecond: 0
    });

    let end =
      endHour === 24
        ? baseDay.plus({ days: 1 }).startOf("day")
        : baseDay.set({
            hour: endHour,
            minute: endMinute,
            second: 0,
            millisecond: 0
          });

    if (end <= start) {
      end = end.plus({ days: 1 });
    }

    return {
      start,
      end,
      allDay: false,
      timezone: TIMEZONE,
      summary,
      description: trimmed
    };
  }

  return {
    start: baseDay.startOf("day"),
    end: baseDay.plus({ days: 1 }).startOf("day"),
    allDay: true,
    timezone: TIMEZONE,
    summary,
    description: trimmed
  };
}

export default function createCalendar(raw, regionSlug) {
  const factData = raw?.fact?.data;
  if (!factData || typeof factData !== "object") {
    return {};
  }

  const schNames = raw?.preset?.sch_names ?? {};
  const regionTitle = raw?.regionAffiliation || regionSlug;
  const timestamps = Object.keys(factData)
    .map(Number)
    .filter((ts) => !Number.isNaN(ts))
    .sort((a, b) => a - b);

  const groupKeys = new Set();
  for (const ts of timestamps) {
    const dayGroups = factData[String(ts)];
    if (dayGroups && typeof dayGroups === "object") {
      for (const key of Object.keys(dayGroups)) {
        groupKeys.add(key);
      }
    }
  }

  const todayTs = Number(raw?.fact?.today);
  const referenceDay = !Number.isNaN(todayTs) && todayTs > 0
    ? DateTime.fromSeconds(todayTs, { zone: TIMEZONE }).startOf("day")
    : raw?.lastUpdated
      ? DateTime.fromISO(raw.lastUpdated, { zone: TIMEZONE }).startOf("day")
      : DateTime.now().setZone(TIMEZONE).startOf("day");

  const attentionEvent = parseAttentionEvent(raw?.attention?.text, referenceDay);
  const calendars = {};

  for (const rawGroupKey of groupKeys) {
    const cleanGroup = rawGroupKey.replace(/^GPV/i, "");
    const groupDisplayName = schNames[rawGroupKey] || `Черга ${cleanGroup}`;

    const cal = new ICalCalendar({
      name: `${regionTitle} — ${groupDisplayName}`
    });
    cal.timezone({
      name: `blackouts.${regionSlug}.${cleanGroup}`,
      generator: getVtimezoneComponent
    });

    if (attentionEvent) {
      cal.createEvent(attentionEvent);
    }

    const slots = [];
    for (const ts of timestamps) {
      const dayStart = DateTime.fromSeconds(ts, { zone: TIMEZONE }).startOf("day");
      const hoursMap = factData[String(ts)]?.[rawGroupKey];
      if (!hoursMap || typeof hoursMap !== "object") {
        continue;
      }

      for (let hourIndex = 1; hourIndex <= 24; hourIndex++) {
        const rawStatus = hoursMap[String(hourIndex)] ?? "yes";
        const [firstHalf, secondHalf] = expandHourToHalfHours(rawStatus);
        const baseMinutes = (hourIndex - 1) * 60;

        const slot1Start = dayStart.plus({ minutes: baseMinutes });
        const slot1End = slot1Start.plus({ minutes: 30 });
        slots.push({ start: slot1Start, end: slot1End, status: firstHalf });

        const slot2Start = slot1End;
        const slot2End = slot2Start.plus({ minutes: 30 });
        slots.push({ start: slot2Start, end: slot2End, status: secondHalf });
      }
    }

    for (let i = 0; i < slots.length; ) {
      const current = slots[i];
      if (current.status === STATUS.LIGHT) {
        i++;
        continue;
      }

      const start = current.start;
      let end = current.end;
      const status = current.status;
      i++;

      while (
        i < slots.length &&
        slots[i].status === status &&
        slots[i].start.equals(end)
      ) {
        end = slots[i].end;
        i++;
      }

      cal.createEvent({
        start,
        end,
        timezone: TIMEZONE,
        summary: SUMMARY_TEXT[status]
      });
    }

    calendars[cleanGroup] = cal;
  }

  return calendars;
}
