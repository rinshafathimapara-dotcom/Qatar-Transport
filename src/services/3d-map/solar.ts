import { getPosition, getTimes } from "suncalc";
import type { Point } from "./buildings";

export const qatarZone = "Asia/Qatar";
export const minimumSolarElevation = 5;
const qatarClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: qatarZone, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function qatarDateTime(date: Date) {
  const parts = Object.fromEntries(qatarClock.formatToParts(date).map(({ type, value }) => [type, value]));
  return { day: [parts.year, parts.month, parts.day].join("-"), minute: +parts.hour * 60 + +parts.minute };
}

export function qatarInstant(day: string, minute: number) {
  // Qatar uses UTC+03:00 year-round for the supported dates.
  const start = new Date(day + "T00:00:00+03:00");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(+start) ||
      qatarDateTime(start).day !== day || !Number.isInteger(minute) || minute < 0 || minute >= 1440) {
    throw new RangeError("Invalid Qatar civil date or minute");
  }
  return new Date(+start + minute * 60_000);
}

export function solarPosition(instant: Date, [longitude, latitude]: Point) {
  if (!Number.isFinite(+instant) || !Number.isFinite(longitude) ||
      !Number.isFinite(latitude) || Math.abs(latitude) >= 90 || Math.abs(longitude) > 180) {
    throw new RangeError("Invalid solar location or instant");
  }
  const { azimuth, altitude } = getPosition(instant, latitude, longitude);
  const { sunrise, sunset } = getTimes(instant, latitude, longitude, 0, 180);
  return {
    azimuth,
    elevation: altitude,
    shadowBearing: (azimuth + 180) % 360,
    sunrise,
    sunset,
    status: altitude <= 0 ? "night" as const :
      altitude < minimumSolarElevation ? "low-sun" as const : "daylight" as const,
  };
}

export function shadowLength(height: number, elevation: number) {
  return elevation >= minimumSolarElevation && height > 0
    ? height / Math.tan(elevation * Math.PI / 180) : 0;
}
