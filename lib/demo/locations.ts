/**
 * A small set of real DRIPBaR locations. Addresses, coordinates and prices come from each location's
 * page on thedripbar.com (schema.org LocalBusiness and Offer data), collected Nov 24, 2026.
 */

export type PricedItem =
  | "hydration"
  | "powerpack"
  | "b12"
  | "tri-immune"
  | "b-complex"
  | "im-supercharged";

export interface DripLocation {
  id: string;
  name: string;
  shortName: string;
  address: string;
  lat: number;
  lng: number;
  url: string;
  /** Small OpenStreetMap thumbnail built by scripts/build-location-maps.mjs. */
  map: string;
  timeZone: string;
  /** Opening hours by weekday (0 = Sunday), as 24-hour "HH:MM" local times; null when closed. */
  hours: WeekHours;
  prices: Record<PricedItem, number>;
}

type DayHours = readonly [opens: string, closes: string] | null;
export type WeekHours = readonly [
  DayHours,
  DayHours,
  DayHours,
  DayHours,
  DayHours,
  DayHours,
  DayHours,
];

/** From each location page's schema.org openingHoursSpecification (Nov 30, 2026); missing days are closed. */
const SCHEDULES: Record<string, { timeZone: string; hours: WeekHours }> = {
  "huntington-beach": {
    timeZone: "America/Los_Angeles",
    hours: [
      ["10:00", "17:00"],
      ["09:30", "18:30"],
      ["09:30", "18:30"],
      ["09:30", "18:30"],
      ["09:30", "18:30"],
      ["09:30", "18:30"],
      ["10:00", "17:00"],
    ],
  },
  "south-reno": {
    timeZone: "America/Los_Angeles",
    hours: [
      ["10:00", "14:00"],
      ["10:00", "18:00"],
      ["10:00", "18:00"],
      ["10:00", "18:00"],
      ["10:00", "18:00"],
      ["10:00", "18:00"],
      ["10:00", "14:00"],
    ],
  },
  naples: {
    timeZone: "America/New_York",
    hours: [
      ["10:00", "16:00"],
      ["10:00", "18:00"],
      ["10:00", "18:00"],
      ["10:00", "18:00"],
      ["10:00", "18:00"],
      ["10:00", "18:00"],
      ["09:00", "17:00"],
    ],
  },
  "ft-lauderdale-south-harbor-plaza": {
    timeZone: "America/New_York",
    hours: [
      ["10:00", "15:00"],
      ["10:00", "18:00"],
      ["10:00", "15:00"],
      ["10:00", "18:00"],
      ["10:00", "18:00"],
      ["10:00", "18:00"],
      ["10:00", "17:00"],
    ],
  },
  greensboro: {
    timeZone: "America/New_York",
    hours: [
      null,
      ["10:00", "18:00"],
      ["10:00", "18:00"],
      ["10:00", "18:00"],
      ["10:00", "18:00"],
      ["10:00", "18:00"],
      ["10:00", "16:00"],
    ],
  },
  "cranford-nj": {
    timeZone: "America/New_York",
    hours: [
      ["10:00", "15:00"],
      ["10:00", "15:00"],
      ["10:00", "19:00"],
      ["10:00", "19:00"],
      ["10:00", "19:00"],
      ["10:00", "19:00"],
      ["10:00", "15:00"],
    ],
  },
  "newport-goddard-row": {
    timeZone: "America/New_York",
    hours: [
      ["10:00", "15:00"],
      ["10:00", "17:00"],
      null,
      ["10:00", "17:00"],
      ["10:00", "17:00"],
      ["10:00", "17:00"],
      ["10:00", "15:00"],
    ],
  },
};

function location(
  id: string,
  shortName: string,
  address: string,
  lat: number,
  lng: number,
  prices: Record<PricedItem, number>,
): DripLocation {
  return {
    id,
    name: `The DRIPBaR ${shortName}`,
    shortName,
    address,
    lat,
    lng,
    url: `https://thedripbar.com/locations/${id}/`,
    map: `/maps/${id}.webp`,
    ...SCHEDULES[id],
    prices,
  };
}

export const LOCATIONS: DripLocation[] = [
  location(
    "huntington-beach",
    "Huntington Beach",
    "19740 Beach Blvd, Huntington Beach, CA 92648",
    33.675659,
    -117.989686,
    {
      hydration: 109,
      powerpack: 224,
      b12: 30,
      "tri-immune": 60,
      "b-complex": 35,
      "im-supercharged": 60,
    },
  ),
  location(
    "south-reno",
    "South Reno",
    "18140 Wedge Pkwy, Reno, NV 89511",
    39.395101,
    -119.768816,
    {
      hydration: 99,
      powerpack: 199,
      b12: 25,
      "tri-immune": 35,
      "b-complex": 25,
      "im-supercharged": 50,
    },
  ),
  location(
    "naples",
    "Naples",
    "11216 Tamiami Trail N., Naples, FL 34110",
    26.274533,
    -81.800361,
    {
      hydration: 109,
      powerpack: 224,
      b12: 25,
      "tri-immune": 35,
      "b-complex": 25,
      "im-supercharged": 50,
    },
  ),
  location(
    "ft-lauderdale-south-harbor-plaza",
    "Fort Lauderdale",
    "1300B SE 17th St, Fort Lauderdale, FL 33316",
    26.099903,
    -80.132872,
    {
      hydration: 99,
      powerpack: 199,
      b12: 25,
      "tri-immune": 35,
      "b-complex": 25,
      "im-supercharged": 50,
    },
  ),
  location(
    "greensboro",
    "Greensboro",
    "1004 Gardner Hill Drive, Suite C, Jamestown, NC 27282",
    36.00207,
    -79.910999,
    {
      hydration: 99,
      powerpack: 199,
      b12: 25,
      "tri-immune": 35,
      "b-complex": 25,
      "im-supercharged": 50,
    },
  ),
  location(
    "cranford-nj",
    "Cranford",
    "102A N Union Ave, Cranford, NJ 07016",
    40.656492,
    -74.305916,
    {
      hydration: 99,
      powerpack: 199,
      b12: 25,
      "tri-immune": 35,
      "b-complex": 25,
      "im-supercharged": 50,
    },
  ),
  location(
    "newport-goddard-row",
    "Newport",
    "227 Goddard Row, Newport, RI 02840",
    41.488726,
    -71.318223,
    {
      hydration: 129,
      powerpack: 199,
      b12: 25,
      "tri-immune": 35,
      "b-complex": 25,
      "im-supercharged": 50,
    },
  ),
];

export const DEFAULT_LOCATION = LOCATIONS[0];

const ALIASES: Record<string, string> = {
  hb: "huntington-beach",
  reno: "south-reno",
  "fort-lauderdale": "ft-lauderdale-south-harbor-plaza",
  "ft-lauderdale": "ft-lauderdale-south-harbor-plaza",
  cranford: "cranford-nj",
  newport: "newport-goddard-row",
};

export function locationById(
  id: string | null | undefined,
): DripLocation | null {
  if (!id) return null;
  const key = id.trim().toLowerCase();
  const resolved = ALIASES[key] ?? key;
  return LOCATIONS.find((loc) => loc.id === resolved) ?? null;
}

/** Great-circle distance in kilometres. */
export function distanceKm(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function nearestLocation(lat: number, lng: number): DripLocation {
  let best = DEFAULT_LOCATION;
  let bestDistance = Infinity;
  for (const loc of LOCATIONS) {
    const d = distanceKm(lat, lng, loc.lat, loc.lng);
    if (d < bestDistance) {
      best = loc;
      bestDistance = d;
    }
  }
  return best;
}

const KM_PER_MILE = 1.609344;

/** Shown when the visitor's position is unknown (location pinned, permission denied, or blocked in an iframe). */
export const SAMPLE_DISTANCE_KM = 2.5 * KM_PER_MILE;

export function formatDistance(km: number): string {
  const miles = km / KM_PER_MILE;
  if (miles < 0.1) return "Under 0.1 mi away";
  if (miles < 10) return `${miles.toFixed(1)} mi away`;
  return `${Math.round(miles).toLocaleString("en-US")} mi away`;
}

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function clock(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

/** Weekday (0 = Sunday) and minutes past midnight at `now` in the given time zone. */
function localTime(
  now: Date,
  timeZone: string,
): { day: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
    get("weekday"),
  );
  return { day, minute: Number(get("hour")) * 60 + Number(get("minute")) };
}

export interface OpenStatus {
  open: boolean;
  label: string;
}

/** "Open now • Closes in 4 hours" or "Closed • Opens 9 AM tomorrow", in the location's own time zone. */
/** Whole hours are rounded down, so the countdown never promises more time than is left. */
function timeLeft(mins: number): string {
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

export function openStatus(
  loc: Pick<DripLocation, "hours" | "timeZone">,
  now: Date,
): OpenStatus {
  const { day, minute } = localTime(now, loc.timeZone);
  const today = loc.hours[day];
  if (today && minute >= minutes(today[0]) && minute < minutes(today[1])) {
    return {
      open: true,
      label: `Open now • Closes in ${timeLeft(minutes(today[1]) - minute)}`,
    };
  }
  if (today && minute < minutes(today[0])) {
    return { open: false, label: `Closed • Opens ${clock(today[0])} today` };
  }
  for (let ahead = 1; ahead <= 7; ahead++) {
    const next = loc.hours[(day + ahead) % 7];
    if (next) {
      const when = ahead === 1 ? "tomorrow" : WEEKDAYS[(day + ahead) % 7];
      return { open: false, label: `Closed • Opens ${clock(next[0])} ${when}` };
    }
  }
  return { open: false, label: "Closed" };
}
