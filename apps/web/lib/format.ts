import type { AlertKind, ChangeKind, RunStatus } from "./types.ts";

const SYMBOLS: Record<string, string> = {
  USD: "$",
  GBP: "£",
  EUR: "€",
  JPY: "¥",
  INR: "₹",
  BDT: "৳",
};

/** "$32.00", "£51.77", "CAD 10.00". Unknown currency shows the number alone. */
export function money(
  amount: number | null | undefined,
  currency?: string | null,
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount))
    return "–";
  const symbol = currency ? (SYMBOLS[currency] ?? `${currency} `) : "";
  return `${symbol}${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** The sign shown before a price box, such as "$" or "৳". Codes with no sign show the code. */
export function currencySymbol(currency?: string | null): string {
  if (!currency) return "$";
  return (SYMBOLS[currency] ?? currency).trim();
}

/** "-20%", "+4.5%". */
export function pct(value: number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? "+" : rounded < 0 ? "−" : ""}${Math.abs(rounded)}%`;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", and the same into the future ("in 4 h"). */
export function relative(
  iso: string | null | undefined,
  now: Date = new Date(),
): string {
  if (!iso) return "–";
  const diff = new Date(iso).getTime() - now.getTime();
  const abs = Math.abs(diff);
  const min = Math.round(abs / 60_000);
  let text: string;
  if (min < 1) return "just now";
  if (min < 60) text = `${min} min`;
  else if (min < 60 * 24) text = `${Math.round(min / 60)} h`;
  else {
    const days = Math.round(min / 1440);
    text = `${days} ${days === 1 ? "day" : "days"}`;
  }
  return diff < 0 ? `${text} ago` : `in ${text}`;
}

/** "Every 6 hours", "Every day", "Every 30 minutes". */
export function interval(minutes: number): string {
  if (minutes % 1440 === 0)
    return minutes === 1440 ? "Every day" : `Every ${minutes / 1440} days`;
  if (minutes % 60 === 0)
    return minutes === 60 ? "Every hour" : `Every ${minutes / 60} hours`;
  return `Every ${minutes} minutes`;
}

export const INTERVALS = [30, 60, 180, 360, 720, 1440, 10080];

export type DateStyle = "day" | "month";

/** "16 Dec, 14:05", or "Dec 16, 2:05 PM" for the month-first style, in the viewer's time zone. */
export function dateTime(
  iso: string | Date | null | undefined,
  timeZone?: string,
  style: DateStyle = "day",
): string {
  if (!iso) return "–";
  const d = new Date(iso);
  if (style === "month")
    return d.toLocaleString("en-US", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone,
    });
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone,
  });
}

/** "14:05" or "2:05 PM". */
export function clock(
  iso: string | Date,
  timeZone?: string,
  style: DateStyle = "day",
): string {
  const d = new Date(iso);
  return style === "month"
    ? d.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
        timeZone,
      })
    : d.toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone,
      });
}

export function shortDate(
  iso: string | Date,
  timeZone?: string,
  style: DateStyle = "day",
): string {
  return new Date(iso).toLocaleDateString(
    style === "month" ? "en-US" : "en-GB",
    { day: "numeric", month: "short", timeZone },
  );
}

/** The calendar day (YYYY-MM-DD) a moment falls on in a time zone. */
export function dayKey(iso: string | Date, timeZone = "UTC"): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone,
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** "Today · Sunday 21 Dec", "Yesterday · Saturday 20 Dec", "Friday 19 Dec". */
export function dayHeading(
  key: string,
  now: Date,
  timeZone = "UTC",
  style: DateStyle = "day",
): string {
  const noon = new Date(`${key}T12:00:00Z`);
  const label = noon.toLocaleDateString(style === "month" ? "en-US" : "en-GB", {
    weekday: "long",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const today = dayKey(now, timeZone);
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000), timeZone);
  if (key === today) return `Today · ${label}`;
  if (key === yesterday) return `Yesterday · ${label}`;
  return label;
}

/** "UTC+6" for a zone at a moment. */
const MODERN_ZONE_NAMES: Record<string, string> = {
  "Asia/Calcutta": "Kolkata",
  "Asia/Saigon": "Ho Chi Minh City",
  "Asia/Katmandu": "Kathmandu",
  "Asia/Rangoon": "Yangon",
  "Europe/Kiev": "Kyiv",
  "America/Godthab": "Nuuk",
  "Atlantic/Faeroe": "Faroe",
  "Pacific/Ponape": "Pohnpei",
  "Pacific/Truk": "Chuuk",
  "Pacific/Enderbury": "Kanton",
  "Africa/Asmera": "Asmara",
  "America/Coral_Harbour": "Atikokan",
  "America/Buenos_Aires": "Buenos Aires",
  "America/Indianapolis": "Indianapolis",
};

/** "Kolkata", "New York", "Indiana / Knox": the place part of a time zone, with today's names. */
export function zoneLabel(zone: string): string {
  if (zone === "UTC") return "UTC";
  if (MODERN_ZONE_NAMES[zone]) return MODERN_ZONE_NAMES[zone];
  return zone.split("/").slice(1).join(" / ").replace(/_/g, " ") || zone;
}

/** Time zones grouped by region for a picker, with UTC first. */
export function zoneGroups(
  zones: string[],
): { region: string; zones: string[] }[] {
  const groups = new Map<string, string[]>();
  for (const z of zones) {
    if (z === "UTC" || !z.includes("/")) continue;
    const region = z.split("/")[0];
    groups.set(region, [...(groups.get(region) ?? []), z]);
  }
  const out = [...groups.entries()].map(([region, list]) => ({
    region,
    zones: list.sort((a, b) => zoneLabel(a).localeCompare(zoneLabel(b))),
  }));
  out.sort((a, b) => a.region.localeCompare(b.region));
  return [{ region: "Universal", zones: ["UTC"] }, ...out];
}

export function zoneOffset(timeZone: string, at = new Date()): string {
  try {
    const name = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "shortOffset",
    })
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName")?.value;
    return (name ?? "UTC").replace("GMT", "UTC").replace(/^UTC$/, "UTC+0");
  } catch {
    return "";
  }
}

/** "1.4 s", "2 min 5 s". */
export function duration(fromIso: string, toIso: string | null): string {
  if (!toIso) return "running";
  const s = Math.max(
    0,
    Math.round(
      (new Date(toIso).getTime() - new Date(fromIso).getTime()) / 100,
    ) / 10,
  );
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 102.4) / 10} KB`;
  return `${Math.round(n / 104857.6) / 10} MB`;
}

export const STATUS_LABEL: Record<RunStatus, string> = {
  running: "Running",
  succeeded: "OK",
  partial: "Partial",
  failed: "Failed",
  suspicious: "Check layout",
  stopped: "Stopped",
};

/** Colour group for a run status, used as a class name. */
export function statusTone(
  status: RunStatus | null | undefined,
): "good" | "warn" | "bad" | "idle" {
  if (status === "succeeded") return "good";
  if (status === "partial" || status === "suspicious") return "warn";
  if (status === "failed") return "bad";
  return "idle";
}

export const CHANGE_LABEL: Record<ChangeKind, string> = {
  new: "New",
  removed: "Gone",
  returned: "Back",
  price_down: "Price down",
  price_up: "Price up",
  out_of_stock: "Sold out",
  back_in_stock: "Back in stock",
  changed: "Edited",
};

export function changeTone(
  kind: ChangeKind,
): "down" | "up" | "neutral" | "bad" | "good" {
  if (kind === "price_down") return "down";
  if (kind === "price_up") return "up";
  if (kind === "out_of_stock" || kind === "removed") return "bad";
  if (kind === "back_in_stock" || kind === "new" || kind === "returned")
    return "good";
  return "neutral";
}

/** One line describing a change, such as "$40.00 → $32.00". */
export function changeDetail(c: {
  kind: ChangeKind;
  oldValue: unknown;
  newValue: unknown;
  field?: string | null;
  currency?: string | null;
  price?: number | null;
}): string {
  if (c.kind === "price_down" || c.kind === "price_up")
    return `${money(c.oldValue as number, c.currency)} → ${money(c.newValue as number, c.currency)}`;
  if (c.kind === "new" || c.kind === "returned")
    return c.price !== null && c.price !== undefined
      ? `at ${money(c.price, c.currency)}`
      : "";
  if (c.kind === "changed")
    return c.field ? `${c.field} edited` : "Details edited";
  return "";
}

export const ALERT_LABEL: Record<AlertKind, string> = {
  price_below: "Price falls below",
  price_drop: "Price drops by",
  new_item: "New item appears",
  back_in_stock: "Back in stock",
  removed: "Item disappears",
  run_problem: "A run fails or looks broken",
};

export function alertCondition(
  kind: AlertKind,
  threshold: number | null,
  currency: string | null = "USD",
): string {
  if (kind === "price_below")
    return `${ALERT_LABEL[kind]} ${money(threshold, currency ?? "USD")}`;
  if (kind === "price_drop")
    return `${ALERT_LABEL[kind]} ${threshold}% or more`;
  return ALERT_LABEL[kind];
}

/** A scraped value shown the way a person reads it: a price as money, stock as words, a link without its scheme. */
export function fieldValue(
  value: unknown,
  type: string | undefined,
  currency: string | null,
): string {
  if (value === null || value === undefined || value === "") return "–";
  if ((type === "price" || type === "number") && typeof value === "number")
    return type === "price"
      ? money(value, currency)
      : value.toLocaleString("en-US");
  if (type === "stock" && typeof value === "boolean")
    return value ? "In stock" : "Sold out";
  if (type === "url" && typeof value === "string")
    return value.replace(/^https?:\/\//, "");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** Two letters for an avatar: "Demo admin" → "DA". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (
    (parts[0]?.[0] ?? "?") +
    (parts.length > 1 ? parts[parts.length - 1][0] : (parts[0]?.[1] ?? ""))
  ).toUpperCase();
}
