// Plain-text week for any AI assistant (or a person) to read.
// GET /week                -> the week Henning and Pia are training now (the app runs one week ahead of class)
// GET /week?next=1         -> the week after that
// GET /week?week=5         -> a given week of the newest cycle;  &tab=Fall%202026 for another cycle
// GET /week?format=json    -> the same as JSON
// Reads this app's own data.json and warmups.json, so it changes whenever the app does.
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const AHEAD = 7; // the app's week starts 7 days before the class week in the sheet

const clean = (v) => String(v ?? "").replace(/^'/, "").replace(/\r/g, "").trim();
function parseDate(s) {
  const m = clean(s).match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  return m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])) : null;
}
const addDays = (d, n) => new Date(d.getTime() + n * 864e5);
const fmt = (d) =>
  d ? `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}` : "";

function parseSheet(values) {
  const weeks = [];
  let cur = null;
  for (let r = 0; r < values.length; r++) {
    const row = values[r] || [];
    const a = clean(row[0]);
    if (/^\d{1,2}$/.test(a)) {
      cur = { no: +a, rows: {}, dates: [] };
      weeks.push(cur);
      const next = values[r + 1] || [];
      if (!clean(next[0])) { cur.dates = next.slice(1, 8).map(parseDate); r++; }
      continue;
    }
    if (cur && a) cur.rows[a.toLowerCase()] = Array.from({ length: 7 }, (_, i) => clean(row[i + 1]));
  }
  for (const w of weeks) {
    const i = w.dates.findIndex(Boolean);
    w.classStart = i >= 0 ? addDays(w.dates[i], -i) : null;
    w.start = w.classStart ? addDays(w.classStart, -AHEAD) : null;
    w.filled = [...(w.rows["wod a"] || []), ...(w.rows["wod b"] || [])].some(Boolean);
  }
  return weeks.filter((w) => w.filled);
}

function todayBerlin() {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [y, m, d] = p.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function newestTab(tabs) {
  // the tab whose first class date is latest
  let best = null, bestT = -Infinity;
  for (const [name, values] of Object.entries(tabs)) {
    const w = parseSheet(values)[0];
    const t = w?.classStart?.getTime() ?? -Infinity;
    if (t > bestT) { bestT = t; best = name; }
  }
  return best;
}

function dayOut(w, i, warm) {
  const r = (k) => (w.rows[k] || [])[i] || "";
  return {
    day: DAYS[i],
    date: fmt(w.start && addDays(w.start, i)),
    classDate: fmt(w.classStart && addDays(w.classStart, i)),
    focus: r("focus of the day"),
    warmup: (warm || [])[i] || "",
    wodA: r("wod a"),
    wodB: r("wod b"),
    movementFunction: r("movement function"),
    fitnessSkill: r("primary fitness skill"),
    notes: r("notes"),
  };
}

function toText(tab, w, days, others) {
  const focus = (w.rows["focus of the week"] || [])[0] || "";
  const L = [];
  L.push(`# CrossFit Werk – ${tab}, week ${w.no}`);
  L.push("");
  L.push(`Henning and Pia's training week, ${days[0].date} to ${days[6].date}. They train each week one week before the class does it (class dates ${days[0].classDate} to ${days[6].classDate}).`);
  if (focus) L.push(`Focus of the week: ${focus}`);
  L.push("Loads are written men/women (e.g. 52.5/35 kg). Percentages refer to the athlete's 1-rep max. Cal = calories on the machine. TC = time cap.");
  for (const d of days) {
    if (!d.wodA && !d.wodB && !d.warmup) continue;
    L.push("", `## ${d.day} ${d.date}${d.focus ? ` – ${d.focus}` : ""}`);
    if (d.warmup) L.push("", "Warm-up:", d.warmup);
    if (d.wodA) L.push("", "Part A:", d.wodA);
    if (d.wodB) L.push("", "Part B:", d.wodB);
    const tags = [d.movementFunction && `Movement function: ${d.movementFunction}`, d.fitnessSkill && `Fitness skill: ${d.fitnessSkill}`].filter(Boolean);
    if (tags.length) L.push("", tags.join(" · "));
    if (d.notes) L.push("", "Coach notes:", d.notes);
  }
  L.push("", "---", `Other weeks: ${others}`);
  return L.join("\n") + "\n";
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=300");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("X-Robots-Tag", "noindex");
  try {
    const proto = req.headers["x-forwarded-proto"] || "https";
    const base = `${proto}://${req.headers.host}`;
    const [data, warmups] = await Promise.all([
      fetch(`${base}/data.json`, { cache: "no-store" }).then((r) => r.json()),
      fetch(`${base}/warmups.json`, { cache: "no-store" }).then((r) => r.json()).catch(() => ({})),
    ]);
    const q = req.query || {};
    const tab = q.tab && data.tabs?.[q.tab] ? q.tab : newestTab(data.tabs || {});
    const weeks = parseSheet(data.tabs?.[tab] || []);
    if (!weeks.length) return res.status(404).send("No weeks programmed yet.\n");

    let wi;
    if (q.week) wi = weeks.findIndex((w) => w.no === +q.week);
    else {
      const t = todayBerlin();
      wi = weeks.findIndex((w) => w.start && t >= w.start && t < addDays(w.start, 7));
      if (wi < 0) wi = weeks.findIndex((w) => w.start && w.start > t);
      if (wi < 0) wi = weeks.length - 1;
      if (q.next) wi = wi + 1 < weeks.length ? wi + 1 : -1;
    }
    if (wi < 0) return res.status(404).send("That week is not in the app yet.\n");

    const w = weeks[wi];
    const warm = warmups?.[tab]?.[String(w.no)];
    const days = DAYS.map((_, i) => dayOut(w, i, warm));
    const host = `${base}/week`;
    const others = `${host}?week=N (N = ${weeks.map((x) => x.no).join(", ")})` + (weeks[wi + 1] ? ` · next week: ${host}?week=${weeks[wi + 1].no}` : "");

    if (q.format === "json") return res.json({ tab, week: w.no, focus: (w.rows["focus of the week"] || [])[0] || "", updated: data.updated, days });
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    return res.send(toText(tab, w, days, others));
  } catch (e) {
    return res.status(502).send("Could not read the programming right now.\n");
  }
}
