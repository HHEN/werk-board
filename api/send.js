// "Send to Coach": starts the Claude task that works a day's feedback into the sheet's Notes.
// POST /api/send { week: "<tab>|<week>|<Day>", text, code } -> { ok: true }
// The code is the publish code, checked by the Werk app (same as api/publish.js).
// Needs COACH_FIRE_URL (https://api.anthropic.com/v1/claude_code/routines/trig_.../fire) and COACH_FIRE_TOKEN in Vercel.
const WERK = (process.env.WERK_URL || "https://crossfit-werk.vercel.app").replace(/\/$/, "");
const FIRE = process.env.COACH_FIRE_URL, FIRE_TOKEN = process.env.COACH_FIRE_TOKEN;
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ code: "method" });
  if (!FIRE || !FIRE_TOKEN || !FIRE.startsWith("https://api.anthropic.com/")) return res.status(501).json({ code: "not_set_up" });
  try {
    const b = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const [tab, week, day, extra] = String(b.week || "").split("|");
    const text = String(b.text || "").trim().slice(0, 2000);
    if (!text || !/^\d{1,2}$/.test(week || "") || !DAYS.includes(day) || extra !== undefined) return res.status(400).json({ code: "bad_request" });
    if (!b.code) return res.status(401).json({ code: "bad_code" });
    const proto = req.headers["x-forwarded-proto"] || "https";
    const data = await (await fetch(`${proto}://${req.headers.host}/data.json`, { cache: "no-store" })).json();
    const values = Object.hasOwn(data.tabs || {}, tab) ? data.tabs[tab] : null;
    if (!values) return res.status(404).json({ code: "no_week" });
    const chk = await fetch(`${WERK}/api/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-publish-code": String(b.code) },
      body: JSON.stringify({ action: "status", tab, week: Number(week), values }),
    });
    if (!chk.ok) return res.status(chk.status).json(await chk.json().catch(() => ({ code: "check_failed" })));
    const r = await fetch(FIRE, {
      method: "POST",
      headers: { Authorization: `Bearer ${FIRE_TOKEN}`, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({ text: `Key: ${tab}|${week}|${day}\nNote:\n${text}` }),
    });
    if (!r.ok) return res.status(502).json({ code: "claude_error", status: r.status });
    return res.json({ ok: true });
  } catch (e) {
    return res.status(502).json({ code: "unreachable" });
  }
}
