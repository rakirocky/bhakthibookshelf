/**
 * Daily panchanga — tithi, vara, nakshatra, yoga, karana, plus sunrise /
 * sunset, Rahu kala, Yamaganda, Gulika, lunar month (amanta, as in
 * Karnataka), samvatsara, ritu and ayana.
 *
 * Sun and Moon positions come from astronomy-engine (MIT; arc-second
 * accuracy). Sidereal longitudes use the Lahiri ayanamsa (the Indian
 * government standard). Every element is taken at local SUNRISE, the
 * traditional rule, with the time it ends.
 *
 * Pure computation, no I/O: runs on the server (the /panchanga page)
 * and is unit-checked by scripts/panchanga-test.mjs against festival
 * dates and published panchangas.
 */

import { Body, EclipticGeoMoon, Observer, SearchMoonPhase, SearchRiseSet, SunPosition } from "astronomy-engine";

import {
  AMAVASYA, AYANA, KARANA, MASA, NAKSHATRA, PAKSHA, PURNIMA, RASHI, RITU,
  SAMVATSARA, TITHI, VARA, YOGA, type Name,
} from "./names";

export interface Place {
  /** stable key, e.g. "bengaluru"; "custom" for a GPS location */
  key: string;
  name: Name;
  lat: number;
  lon: number;
}

/** India-time cities. Times are always shown in IST. */
export const PLACES: Place[] = [
  { key: "bengaluru", name: { en: "Bengaluru", kn: "ಬೆಂಗಳೂರು" }, lat: 12.9716, lon: 77.5946 },
  { key: "mysuru", name: { en: "Mysuru", kn: "ಮೈಸೂರು" }, lat: 12.2958, lon: 76.6394 },
  { key: "mangaluru", name: { en: "Mangaluru", kn: "ಮಂಗಳೂರು" }, lat: 12.9141, lon: 74.856 },
  { key: "udupi", name: { en: "Udupi", kn: "ಉಡುಪಿ" }, lat: 13.3409, lon: 74.7421 },
  { key: "hubballi", name: { en: "Hubballi–Dharwad", kn: "ಹುಬ್ಬಳ್ಳಿ–ಧಾರವಾಡ" }, lat: 15.3647, lon: 75.124 },
  { key: "belagavi", name: { en: "Belagavi", kn: "ಬೆಳಗಾವಿ" }, lat: 15.8497, lon: 74.4977 },
  { key: "kalaburagi", name: { en: "Kalaburagi", kn: "ಕಲಬುರಗಿ" }, lat: 17.3297, lon: 76.8343 },
  { key: "shivamogga", name: { en: "Shivamogga", kn: "ಶಿವಮೊಗ್ಗ" }, lat: 13.9299, lon: 75.5681 },
  { key: "davanagere", name: { en: "Davanagere", kn: "ದಾವಣಗೆರೆ" }, lat: 14.4644, lon: 75.9218 },
  { key: "ballari", name: { en: "Ballari", kn: "ಬಳ್ಳಾರಿ" }, lat: 15.1394, lon: 76.9214 },
  { key: "chennai", name: { en: "Chennai", kn: "ಚೆನ್ನೈ" }, lat: 13.0827, lon: 80.2707 },
  { key: "hyderabad", name: { en: "Hyderabad", kn: "ಹೈದರಾಬಾದ್" }, lat: 17.385, lon: 78.4867 },
  { key: "mumbai", name: { en: "Mumbai", kn: "ಮುಂಬೈ" }, lat: 19.076, lon: 72.8777 },
  { key: "delhi", name: { en: "New Delhi", kn: "ನವದೆಹಲಿ" }, lat: 28.6139, lon: 77.209 },
];

export const DEFAULT_PLACE = PLACES[0];

export { CITY_COOKIE } from "./constants";

export function findPlace(key: string | undefined | null): Place {
  return PLACES.find((p) => p.key === key) ?? DEFAULT_PLACE;
}

const IST_MS = 5.5 * 3600 * 1000;
const HOUR = 3600 * 1000;

const norm = (deg: number) => ((deg % 360) + 360) % 360;

/** Lahiri (Chitrapaksha) ayanamsa in degrees — Swiss Ephemeris value at
 *  J2000 plus mean general precession. Good to ~0.001° for this century. */
function ayanamsa(d: Date): number {
  const T = (d.getTime() - Date.UTC(2000, 0, 1, 12)) / (36525 * 86400 * 1000);
  return 23.857092 + 1.396971 * T + 0.000308 * T * T;
}

function sunLon(d: Date) {
  return SunPosition(d).elon;
}
function moonLon(d: Date) {
  return EclipticGeoMoon(d).lon;
}
/** Moon − Sun, 0..360: 12° per tithi */
function elongation(d: Date) {
  return norm(moonLon(d) - sunLon(d));
}
function moonSidereal(d: Date) {
  return norm(moonLon(d) - ayanamsa(d));
}
function sunSidereal(d: Date) {
  return norm(sunLon(d) - ayanamsa(d));
}
/** Sun + Moon (sidereal), 13°20′ per yoga */
function yogaAngle(d: Date) {
  return norm(sunSidereal(d) + moonSidereal(d));
}

/**
 * When does `angle` next reach `target` (degrees), searching forward from
 * `from`? All the angles used here only ever increase, so step an hour
 * at a time until the signed gap turns non-negative, then bisect to
 * ~20 seconds.
 */
function nextCrossing(angle: (d: Date) => number, target: number, from: Date, maxHours = 80): Date | null {
  const gap = (d: Date) => {
    const g = norm(angle(d) - target);
    return g > 180 ? g - 360 : g; // negative = not reached yet
  };
  let lo = from.getTime();
  if (gap(new Date(lo)) >= 0) return new Date(lo);
  for (let h = 1; h <= maxHours; h++) {
    const hi = from.getTime() + h * HOUR;
    if (gap(new Date(hi)) >= 0) {
      let a = lo;
      let b = hi;
      while (b - a > 20 * 1000) {
        const m = (a + b) / 2;
        if (gap(new Date(m)) >= 0) b = m;
        else a = m;
      }
      return new Date(b);
    }
    lo = hi;
  }
  return null;
}

export interface Element {
  name: Name;
  /** when it ends (null if beyond the search window — never in practice) */
  endsAt: Date | null;
  /** the element after it, starting at endsAt */
  next: Name;
}

export interface Span {
  start: Date;
  end: Date;
}

export interface Panchanga {
  /** YYYY-MM-DD, the India date this panchanga is for */
  date: string;
  place: Place;
  sunrise: Date;
  sunset: Date;
  moonrise: Date | null;
  moonset: Date | null;
  vara: Name;
  tithi: Element & { paksha: Name; number: number };
  nakshatra: Element;
  yoga: Element;
  karana: Element;
  masa: Name & { adhika: boolean };
  samvatsara: Name;
  /** Shalivahana shaka year */
  shaka: number;
  ritu: Name;
  ayana: Name;
  sunRashi: Name;
  moonRashi: Name;
  rahuKala: Span;
  yamaganda: Span;
  gulika: Span;
  /** Abhijit muhurta (the 8th of 15 daytime muhurtas); traditionally not
   *  counted on Wednesdays */
  abhijit: Span | null;
}

function tithiName(i: number): { name: Name; paksha: Name } {
  // i = 0..29
  const paksha = PAKSHA[i < 15 ? 0 : 1];
  if (i === 14) return { name: PURNIMA, paksha };
  if (i === 29) return { name: AMAVASYA, paksha };
  return { name: TITHI[i % 15], paksha };
}

/** karana index 0..59 → name (first half of Shukla Pratipada is Kimstughna) */
function karanaName(k: number): Name {
  if (k === 0) return KARANA[10];
  if (k >= 57) return KARANA[7 + (k - 57)];
  return KARANA[(k - 1) % 7];
}

/** Parts of the day (sunrise→sunset in 8) for each weekday, 1-based. */
const RAHU = [8, 2, 7, 5, 6, 4, 3];
const YAMA = [5, 4, 3, 2, 1, 7, 6];
const GULI = [7, 6, 5, 4, 3, 2, 1];

function part(sunrise: Date, sunset: Date, n: number): Span {
  const len = (sunset.getTime() - sunrise.getTime()) / 8;
  const start = new Date(sunrise.getTime() + (n - 1) * len);
  return { start, end: new Date(start.getTime() + len) };
}

/** Today's date in India as YYYY-MM-DD. */
export function istToday(now = new Date()): string {
  return new Date(now.getTime() + IST_MS).toISOString().slice(0, 10);
}

function search(fn: () => Date | null, what: string): Date {
  const d = fn();
  if (!d) throw new Error(`panchanga: could not find ${what}`);
  return d;
}

export function computePanchanga(date: string, place: Place): Panchanga {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("panchanga: bad date");
  const observer = new Observer(place.lat, place.lon, 0);
  // local midnight in IST
  const midnight = new Date(Date.parse(`${date}T00:00:00Z`) - IST_MS);

  const sunrise = search(() => SearchRiseSet(Body.Sun, observer, +1, midnight, 1)?.date ?? null, "sunrise");
  const sunset = search(() => SearchRiseSet(Body.Sun, observer, -1, sunrise, 1)?.date ?? null, "sunset");
  const moonrise = SearchRiseSet(Body.Moon, observer, +1, midnight, 1)?.date ?? null;
  const moonset = SearchRiseSet(Body.Moon, observer, -1, midnight, 1)?.date ?? null;
  // ignore a moonrise/set that falls on the next India day
  const nextMidnight = midnight.getTime() + 24 * HOUR;
  const sameDay = (d: Date | null) => (d && d.getTime() < nextMidnight ? d : null);

  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();

  // tithi
  const el = elongation(sunrise);
  const ti = Math.floor(el / 12);
  const tEnd = nextCrossing(elongation, ((ti + 1) % 30) * 12, sunrise);
  const tn = tithiName(ti);
  const tNext = tithiName((ti + 1) % 30);

  // nakshatra
  const NAK = 360 / 27;
  const ni = Math.floor(moonSidereal(sunrise) / NAK);
  const nEnd = nextCrossing(moonSidereal, ((ni + 1) % 27) * NAK, sunrise);

  // yoga
  const yi = Math.floor(yogaAngle(sunrise) / NAK);
  const yEnd = nextCrossing(yogaAngle, ((yi + 1) % 27) * NAK, sunrise);

  // karana (half tithi)
  const ki = Math.floor(el / 6);
  const kEnd = nextCrossing(elongation, ((ki + 1) % 60) * 6, sunrise);

  // lunar month: named after the sidereal sign the Sun is in at the new
  // moon that starts it (Sun in Meena → Chaitra). Two new moons with the
  // Sun in the same sign → the first month is Adhika.
  const prevNew = search(() => SearchMoonPhase(0, sunrise, -35)?.date ?? null, "previous new moon");
  const nextNew = search(() => SearchMoonPhase(0, sunrise, 35)?.date ?? null, "next new moon");
  const rPrev = Math.floor(sunSidereal(prevNew) / 30);
  const rNext = Math.floor(sunSidereal(nextNew) / 30);
  const masaIdx = (rPrev + 1) % 12;
  const adhika = rPrev === rNext;

  // Shaka year turns at Ugadi (Chaitra Shukla Pratipada).
  const gYear = Number(date.slice(0, 4));
  const gMonth = Number(date.slice(5, 7));
  const beforeUgadi = gMonth <= 5 && masaIdx >= 9; // Pushya/Magha/Phalguna early in the year
  const shaka = gYear - (beforeUgadi ? 79 : 78);
  const samvatsara = SAMVATSARA[(shaka + 11) % 60];

  const sunSid = sunSidereal(sunrise);
  const uttarayana = sunSid >= 270 || sunSid < 90;

  // Abhijit: the middle (8th) of 15 equal daytime muhurtas
  const muhurta = (sunset.getTime() - sunrise.getTime()) / 15;
  const abhijit =
    weekday === 3
      ? null
      : { start: new Date(sunrise.getTime() + 7 * muhurta), end: new Date(sunrise.getTime() + 8 * muhurta) };

  return {
    date,
    place,
    sunrise,
    sunset,
    moonrise: sameDay(moonrise),
    moonset: sameDay(moonset),
    vara: VARA[weekday],
    tithi: { name: tn.name, paksha: tn.paksha, number: ti + 1, endsAt: tEnd, next: tNext.name },
    nakshatra: { name: NAKSHATRA[ni], endsAt: nEnd, next: NAKSHATRA[(ni + 1) % 27] },
    yoga: { name: YOGA[yi], endsAt: yEnd, next: YOGA[(yi + 1) % 27] },
    karana: { name: karanaName(ki), endsAt: kEnd, next: karanaName((ki + 1) % 60) },
    masa: { ...MASA[masaIdx], adhika },
    samvatsara,
    shaka,
    ritu: RITU[Math.floor(masaIdx / 2)],
    ayana: AYANA[uttarayana ? 0 : 1],
    sunRashi: RASHI[Math.floor(sunSid / 30)],
    moonRashi: RASHI[Math.floor(moonSidereal(sunrise) / 30)],
    rahuKala: part(sunrise, sunset, RAHU[weekday]),
    yamaganda: part(sunrise, sunset, YAMA[weekday]),
    gulika: part(sunrise, sunset, GULI[weekday]),
    abhijit,
  };
}


/** "6:42 AM" in India time */
export function istTime(d: Date): string {
  return d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase();
}

/** YYYY-MM-DD (IST) of an instant */
export function istDate(d: Date): string {
  return istToday(d);
}

/** add days to a YYYY-MM-DD */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// tiny in-memory cache: the page is computed per city per day
const cache = new Map<string, Panchanga>();
export function panchangaFor(date: string, place: Place): Panchanga {
  const key = `${date}|${place.lat.toFixed(3)}|${place.lon.toFixed(3)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const p = computePanchanga(date, place);
  if (cache.size > 500) cache.clear();
  cache.set(key, p);
  return p;
}

