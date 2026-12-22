// Panchanga engine checks — pure computation, no server or database.
//
//   node --experimental-strip-types scripts/panchanga-test.mjs
//
// 1) festival dates (Admin → Festivals, taken from a printed panchanga)
//    must land on the right lunar month + tithi;
// 2) spot values copied from a published Bengaluru panchanga.

import { registerHooks } from "node:module";

// let the app's extension-less TS imports resolve ("./names" → names.ts)
registerHooks({
  resolve(spec, ctx, next) {
    try {
      return next(spec, ctx);
    } catch (e) {
      if (spec.startsWith(".") && !/\.[cm]?[jt]s$/.test(spec)) return next(spec + ".ts", ctx);
      throw e;
    }
  },
});

const { computePanchanga, findPlace, istTime, PLACES } = await import("../app/lib/panchanga/panchanga.ts");

let pass = 0, fail = 0;
const check = (name, ok, info = "") => {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  — ${info}`}`);
};

const blr = findPlace("bengaluru");
const at = (d) => computePanchanga(d, blr);
const desc = (p) => `${p.masa.adhika ? "Adhika " : ""}${p.masa.en} ${p.tithi.paksha.en} ${p.tithi.name.en} (${p.tithi.number})`;

// [date, masa, tithi number 1..30] — tithi at sunrise. Some festivals are
// kept by a tithi at another time of day (Janmashtami at midnight,
// Deepavali/Naraka Chaturdashi before dawn), so those allow ±1.
const FESTIVALS = [
  ["2027-04-07", "Chaitra", 1, "Ugadi"],
  ["2027-04-15", "Chaitra", 9, "Rama Navami"],
  ["2027-05-09", "Vaishakha", 3, "Akshaya Tritiya"],
  ["2027-07-18", "Ashadha", 15, "Guru Purnima"],
  ["2027-08-25", "Shravana", 23, "Janmashtami", 1],
  ["2027-09-04", "Bhadrapada", 4, "Ganesha Chaturthi"],
  // Amavasya ends 8:06 AM, Pratipada holds the rest of the morning
  ["2027-09-30", "Bhadrapada", 30, "Navaratri 2027 day 1 (Pratipada from 8 AM)"],
  // Vijayadashami is kept when Dashami holds the afternoon (Navami ends in the morning)
  ["2027-10-09", "Ashvayuja", 9, "Vijayadashami 2027 (Dashami from 9 AM)"],
  ["2026-10-11", "Ashvayuja", 1, "Navaratri 2026 day 1"],
  ["2026-10-20", "Ashvayuja", 9, "Vijayadashami 2026 (Dashami from 12:50 PM)"],
  ["2026-11-10", "Kartika", 1, "Bali Padyami 2026"],
  ["2027-10-30", "Kartika", 1, "Bali Padyami 2027"],
  ["2026-12-20", "Margashira", 11, "Vaikuntha Ekadashi", 1],
  ["2027-03-06", "Magha", 28, "Shivaratri", 1],
  ["2027-08-13", "Shravana", 7, "Varamahalakshmi (Friday before Shravana Purnima)", 9],
];

for (const [date, masa, tnum, label, slack = 0] of FESTIVALS) {
  const p = at(date);
  const ok = p.masa.en === masa && Math.abs(p.tithi.number - tnum) <= slack;
  check(`${label} ${date} → ${desc(p)}`, ok, `expected ${masa} tithi ${tnum}`);
}

// Published Bengaluru panchanga (drikpanchang.com), 22 Dec 2026 — within 2 min
{
  const p = at("2026-12-22");
  const near = (d, hhmm) => {
    const [h, m] = hhmm.split(":").map(Number);
    const ist = new Date(d.getTime() + 5.5 * 36e5);
    return Math.abs(ist.getUTCHours() * 60 + ist.getUTCMinutes() - (h * 60 + m)) <= 2;
  };
  const rows = [
    ["sunrise 06:37", near(p.sunrise, "06:37")],
    ["sunset 17:59", near(p.sunset, "17:59")],
    ["Shukla Trayodashi till 14:23", p.tithi.name.en === "Trayodashi" && near(p.tithi.endsAt, "14:23")],
    ["Krittika till 10:45", p.nakshatra.name.en === "Krittika" && near(p.nakshatra.endsAt, "10:45")],
    ["Sadhya yoga till 21:32", p.yoga.name.en === "Sadhya" && near(p.yoga.endsAt, "21:32")],
    ["Taitila karana till 14:23", p.karana.name.en === "Taitila" && near(p.karana.endsAt, "14:23")],
    ["Rahu kala 15:09–16:34", near(p.rahuKala.start, "15:09") && near(p.rahuKala.end, "16:34")],
    ["Yamaganda 09:28–10:53", near(p.yamaganda.start, "09:28") && near(p.yamaganda.end, "10:53")],
    ["Gulika 12:18–13:43", near(p.gulika.start, "12:18") && near(p.gulika.end, "13:43")],
    ["Abhijit 11:55–12:41", !!p.abhijit && near(p.abhijit.start, "11:55") && near(p.abhijit.end, "12:41")],
    ["Margashira, Shaka 1948", p.masa.en === "Margashira" && p.shaka === 1948],
    ["Moon Vrishabha, Sun Dhanu", p.moonRashi.en === "Vrishabha" && p.sunRashi.en === "Dhanu"],
  ];
  for (const [what, ok] of rows) check(`published 22 Dec 2026: ${what}`, ok, JSON.stringify({ moon: p.moonRashi.en, sun: p.sunRashi.en }));
}

// Sankranti: the Sun enters sidereal Makara on/just before 15 Jan 2027
{
  const a = at("2027-01-14"), b = at("2027-01-15"), c = at("2027-01-16");
  check(`Makara Sankranti 2027 (sun ${a.sunRashi.en} → ${c.sunRashi.en})`, a.sunRashi.en === "Dhanu" && c.sunRashi.en === "Makara" && ["Dhanu", "Makara"].includes(b.sunRashi.en));
  check("Uttarayana after Sankranti", c.ayana.en === "Uttarayana" && at("2026-12-22").ayana.en === "Dakshinayana");
}

// Year names: Ugadi 2026 began Parabhava (Shaka 1948); Ugadi 2027 Plavanga
check("Samvatsara Dec 2026 = Parabhava, Shaka 1948", at("2026-12-22").samvatsara.en === "Parabhava" && at("2026-12-22").shaka === 1948);
check("Samvatsara Mar 2027 (before Ugadi) = Parabhava", at("2027-03-20").samvatsara.en === "Parabhava", at("2027-03-20").samvatsara.en);
check("Samvatsara after Ugadi 2027 = Plavanga, Shaka 1949", at("2027-04-08").samvatsara.en === "Plavanga" && at("2027-04-08").shaka === 1949, at("2027-04-08").samvatsara.en);

// Rahu kala fixed pattern: Monday = 2nd eighth of the day ≈ 7:30–9:00
{
  const mon = at("2026-12-21");
  check(`Monday Rahu kala ${istTime(mon.rahuKala.start)}–${istTime(mon.rahuKala.end)}`, mon.vara.en === "Monday" && /^(7|8):/.test(istTime(mon.rahuKala.start)));
}

// Sunrise sanity in Bengaluru, late December ≈ 6:35–6:45 AM, sunset ≈ 5:55–6:05 PM
{
  const p = at("2026-12-22");
  const sr = istTime(p.sunrise), ss = istTime(p.sunset);
  check(`Bengaluru sunrise ${sr}, sunset ${ss}`, /^6:(3|4)\d AM$/.test(sr) && /^(5:5\d|6:0\d) PM$/.test(ss));
  console.log("\nBengaluru 2026-12-22:", desc(p), "| ends", istTime(p.tithi.endsAt),
    "| nakshatra", p.nakshatra.name.en, "till", istTime(p.nakshatra.endsAt),
    "| yoga", p.yoga.name.en, "| karana", p.karana.name.en, "| Rahu", istTime(p.rahuKala.start), "–", istTime(p.rahuKala.end), "\n");
}

// Every city computes for a whole year without throwing; elements change
let errors = 0;
for (const place of PLACES) {
  for (let i = 0; i < 366; i += place.key === "bengaluru" ? 1 : 30) {
    const d = new Date(Date.UTC(2026, 11, 1) + i * 864e5).toISOString().slice(0, 10);
    try {
      const p = computePanchanga(d, place);
      if (!p.tithi.endsAt || !p.nakshatra.endsAt || !p.yoga.endsAt || !p.karana.endsAt) errors++;
      if (p.tithi.endsAt <= p.sunrise) errors++;
    } catch (e) {
      errors++;
      console.log(place.key, d, e.message);
    }
  }
}
check("year of panchangas for every city, all end times found", errors === 0, `${errors} problems`);

// Adhika masa: 2026 has Adhika Jyeshtha (17 May – 15 Jun 2026)
{
  const p = at("2026-06-01");
  check(`Adhika masa 2026-06-01 → ${p.masa.adhika ? "Adhika " : ""}${p.masa.en}`, p.masa.adhika && p.masa.en === "Jyeshtha");
  const q = at("2026-07-01");
  check(`Nija Jyeshtha 2026-07-01 → ${q.masa.adhika ? "Adhika " : ""}${q.masa.en}`, !q.masa.adhika && q.masa.en === "Jyeshtha");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
