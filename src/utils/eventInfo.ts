import ConferenceSeminars from "../models/home/conferenceSeminars.model";
import Settings from "../models/settings.model";

export interface DynamicEventInfo {
  eventName: string;
  eventCode: string;
  year: number;
  dateRange: string;
  monthYear: string;
  fullDate: string;
  venue: string;
  city: string;
}

const CACHE_TTL_MS = 60_000;
let cached: { value: DynamicEventInfo; expiresAt: number } | null = null;

function toTitleCase(input: string): string {
  return input
    .toLowerCase()
    .replace(/\b([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

/**
 * Resolves the active event name, code, dates, and venue from CMS data
 * (Conference & Seminars first, then Settings `websiteName`), cached for 60s.
 */
export async function getDynamicEventInfo(): Promise<DynamicEventInfo> {
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  let year = new Date().getFullYear();
  let dateRange = "19 – 21";
  let rawMonthYear = `FEBRUARY ${year}`;
  let venue = "Bharat Mandapam (Pragati Maidan)";
  let city = "New Delhi";
  let eventName = "";

  try {
    const [conf, settings] = await Promise.all([
      ConferenceSeminars.findOne().sort({ updatedAt: -1 }).lean<{
        stat1Title?: string;
        stat1Sub?: string;
        stat2Title?: string;
        stat2Sub?: string;
      }>(),
      Settings.findOne({ website: "Organicexpo" }).lean<{ data?: { websiteName?: string } }>(),
    ]);

    if (conf?.stat1Title?.trim()) dateRange = conf.stat1Title.trim();
    if (conf?.stat1Sub?.trim()) rawMonthYear = conf.stat1Sub.trim();
    if (conf?.stat2Title?.trim()) venue = conf.stat2Title.trim();
    if (conf?.stat2Sub?.trim()) city = conf.stat2Sub.trim();

    const confYearMatch = conf?.stat1Sub?.match(/\b(20\d{2})\b/);
    if (confYearMatch) {
      year = Number(confYearMatch[1]);
    } else {
      const settingsYearMatch = settings?.data?.websiteName?.match(/\b(20\d{2})\b/);
      if (settingsYearMatch) {
        year = Number(settingsYearMatch[1]);
      }
    }

    if (settings?.data?.websiteName && !confYearMatch) {
      eventName = settings.data.websiteName;
    } else {
      eventName = `Bharat Organic Expo ${year}`;
    }
  } catch {
    eventName = `Bharat Organic Expo ${year}`;
  }

  const value: DynamicEventInfo = {
    eventName,
    eventCode: `BOE${year}`,
    year,
    dateRange,
    monthYear: rawMonthYear.toUpperCase(),
    fullDate: `${dateRange} ${toTitleCase(rawMonthYear)}`.trim(),
    venue,
    city,
  };

  cached = { value, expiresAt: Date.now() + CACHE_TTL_MS };
  return value;
}
