import type { components } from "../api/types";

import type { AltersSource } from "./get-alters";

/** `id` is null while the backend does not send it yet. */
export type PublicAlter = Omit<components["schemas"]["PublicAlter"], "id"> & {
  id: string | null;
};

export const AFTER_START_MARGIN_MS = 12 * 60 * 60 * 1000;

const TIME_ZONE = "America/Argentina/Buenos_Aires";

export function selectAlters(
  alters: PublicAlter[],
  now: Date,
): { next: PublicAlter | null; past: PublicAlter[] } {
  const time = (a: PublicAlter) => new Date(a.date).getTime();
  const upcoming = alters
    .filter((a) => time(a) + AFTER_START_MARGIN_MS > now.getTime())
    .sort((a, b) => time(a) - time(b));
  const past = alters
    .filter((a) => time(a) + AFTER_START_MARGIN_MS <= now.getTime())
    .sort((a, b) => time(b) - time(a));
  return { next: upcoming[0] ?? null, past };
}

/**
 * The alter that takes sign-up requests: only from fresh data, with an id,
 * and the earliest one if the backend flags two by mistake.
 */
export function selectOpenAlter(
  alters: PublicAlter[],
  source: AltersSource,
): (PublicAlter & { id: string }) | null {
  if (source !== "backend" && source !== "fresh-cache") return null;
  const open = alters
    .filter(
      (a): a is PublicAlter & { id: string } =>
        a.accepts_registrations && a.id !== null,
    )
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  return open[0] ?? null;
}

function parts(iso: string, options: Intl.DateTimeFormatOptions) {
  const formatter = new Intl.DateTimeFormat("es-AR", {
    timeZone: TIME_ZONE,
    hourCycle: "h23",
    ...options,
  });
  const map: Record<string, string> = {};
  for (const p of formatter.formatToParts(new Date(iso))) {
    map[p.type] = p.value.replace(/\./g, "");
  }
  return map;
}

export function formatNextDate(iso: string): string {
  const p = parts(iso, {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${p.weekday.toUpperCase()} ${p.day}.${p.month} · ${p.hour}.${p.minute}`;
}

export function formatPastDate(iso: string): string {
  const p = parts(iso, { month: "short", year: "numeric" });
  // es-AR writes "sept"; the site uses three letters for every month.
  return `${p.month.toLowerCase().slice(0, 3)} ${p.year}`;
}

export function tapeNames(alters: PublicAlter[]): string[] {
  const sorted = [...alters].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );
  const names = new Set(sorted.map((a) => a.short_name));
  for (const fixed of ["Tan Selmo", "San Telmo"]) names.add(fixed);
  return [...names];
}

/** The date of an alter in the archive: day and month large, the rest small. */
export function formatArchiveDate(iso: string): {
  day: string;
  month: string;
  year: string;
  weekday: string;
} {
  const p = parts(iso, {
    weekday: "long",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  return {
    day: p.day,
    month: p.month.toLowerCase().slice(0, 3),
    year: p.year,
    weekday: p.weekday.toLowerCase(),
  };
}

/** Stable id for an alter on /alters, from its date in Buenos Aires. */
export function archiveId(iso: string): string {
  const p = parts(iso, { day: "2-digit", month: "2-digit", year: "numeric" });
  return `alter-${p.year}-${p.month}-${p.day}`;
}
