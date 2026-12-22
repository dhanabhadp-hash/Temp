// Vercel Serverless Function: พร็อกซีไปยัง Google Apps Script (JSON API)
//  - ซ่อน URL / API key ของ Apps Script ไว้ฝั่งเซิร์ฟเวอร์
//  - แคช 3 ชั้น: Vercel Edge (s-maxage) → หน่วยความจำของ function → CacheService ฝั่ง GAS
//  - ถ้า Apps Script ช้า/ล้ม: ลองใหม่ 1 ครั้ง แล้วคืนข้อมูลเก่าที่มี (stale) แทนการขึ้น error

const ALLOWED_ACTIONS = new Set(["getDashboard", "getMonthlyData", "getLocationConfig", "ping"]);
const ATTEMPT_TIMEOUTS_MS = [10000, 14000]; // รวมไม่เกิน ~24 วินาที (maxDuration = 30)
const MEM_FRESH_MS = 45 * 1000;
const MEM_STALE_MS = 24 * 60 * 60 * 1000;
const MEM_MAX_ENTRIES = 40;

const mem = new Map(); // key -> { t, body }

function currentYearMonthBangkok() {
  // en-CA → "2026-10-20"
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date()).slice(0, 7);
}

function remember(key, body) {
  mem.set(key, { t: Date.now(), body });
  if (mem.size > MEM_MAX_ENTRIES) mem.delete(mem.keys().next().value);
}

async function fetchUpstream(url) {
  let lastError = "ไม่ทราบสาเหตุ";
  for (let i = 0; i < ATTEMPT_TIMEOUTS_MS.length; i++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUTS_MS[i]);
    try {
      const upstream = await fetch(url, {
        redirect: "follow",
        signal: controller.signal,
        headers: { Accept: "application/json" }
      });
      const text = await upstream.text();
      let payload;
      try {
        payload = JSON.parse(text);
      } catch (_) {
        // ได้ HTML (หน้า login / error) → ไม่ต้องลองซ้ำ เพราะเป็นปัญหาการตั้งค่า
        return { ok: false, fatal: true, error: "Apps Script ไม่ได้ตอบกลับเป็น JSON — ตรวจว่า Deploy แบบ Web app (Execute as: Me, Who has access: Anyone) ด้วย Version ล่าสุด และใช้ URL ที่ลงท้าย /exec" };
      }
      if (payload && !Array.isArray(payload) && payload.error) {
        return { ok: false, fatal: true, error: payload.error };
      }
      return { ok: true, payload };
    } catch (err) {
      lastError = err && err.name === "AbortError" ? "Apps Script ตอบสนองช้าเกินไป" : "เชื่อมต่อ Apps Script ไม่ได้: " + (err && err.message);
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, fatal: false, error: lastError };
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const base = process.env.APPS_SCRIPT_URL;
  if (!base) {
    return res.status(500).json({
      error: "ยังไม่ได้ตั้งค่า APPS_SCRIPT_URL ใน Vercel (Project Settings → Environment Variables)"
    });
  }

  const action = String(req.query.action || "getDashboard");
  if (!ALLOWED_ACTIONS.has(action)) {
    return res.status(400).json({ error: "action ไม่ถูกต้อง" });
  }

  let url;
  try {
    url = new URL(base);
  } catch (_) {
    return res.status(500).json({ error: "APPS_SCRIPT_URL ไม่ใช่ URL ที่ถูกต้อง" });
  }
  url.searchParams.set("action", action);

  let ym = null;
  if (action === "getDashboard" || action === "getMonthlyData") {
    const year = String(req.query.year || "");
    const month = String(req.query.month || "");
    if (!/^\d{4}$/.test(year) || !/^(0[1-9]|1[0-2])$/.test(month)) {
      return res.status(400).json({ error: "year ต้องเป็น yyyy และ month เป็น 01-12" });
    }
    url.searchParams.set("year", year);
    url.searchParams.set("month", month);
    ym = `${year}-${month}`;
  }
  if (process.env.API_KEY) url.searchParams.set("key", process.env.API_KEY);

  const memKey = `${action}|${ym || ""}`;
  const cached = mem.get(memKey);

  // เดือนที่ผ่านมาแล้วแทบไม่เปลี่ยน → cache นาน; เดือนปัจจุบัน → cache สั้น แต่ใช้ stale-while-revalidate ให้ผู้ใช้ไม่ต้องรอ
  const isPastMonth = ym && ym < currentYearMonthBangkok();
  const cacheControl =
    action === "ping"
      ? "no-store"
      : isPastMonth
        ? "public, max-age=60, s-maxage=86400, stale-while-revalidate=604800"
        : "public, max-age=30, s-maxage=300, stale-while-revalidate=86400";

  if (cached && Date.now() - cached.t < MEM_FRESH_MS && action !== "ping") {
    res.setHeader("Cache-Control", cacheControl);
    res.setHeader("X-Cache", "MEM");
    return res.status(200).json(cached.body);
  }

  const result = await fetchUpstream(url);

  if (result.ok) {
    if (action !== "ping") remember(memKey, result.payload);
    res.setHeader("Cache-Control", cacheControl);
    res.setHeader("X-Cache", "MISS");
    return res.status(200).json(result.payload);
  }

  // ล้มเหลว: ถ้ามีข้อมูลเก่า (ไม่เกิน 24 ชม.) คืนให้ก่อน ดีกว่าให้ผู้ใช้เห็น error
  if (cached && Date.now() - cached.t < MEM_STALE_MS && !result.fatal) {
    res.setHeader("Cache-Control", "public, max-age=0, s-maxage=30, stale-while-revalidate=300");
    res.setHeader("X-Cache", "STALE");
    res.setHeader("X-Data-Stale", "1");
    return res.status(200).json(cached.body);
  }

  return res.status(result.fatal ? 502 : 504).json({ error: result.error });
};
