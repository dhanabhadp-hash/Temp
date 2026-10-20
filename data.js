// Vercel Serverless Function: พร็อกซีไปยัง Google Apps Script Web App
// - ซ่อน URL/API key ของ Apps Script ไว้ฝั่งเซิร์ฟเวอร์ (Environment Variables)
// - ไม่ติดปัญหา CORS / redirect ของ Apps Script
// - ใส่ cache ที่ edge ลดจำนวนครั้งที่เรียก Apps Script (มีโควตาต่อวัน)

const ALLOWED_ACTIONS = new Set(["getMonthlyData", "getLocationConfig", "ping"]);
const UPSTREAM_TIMEOUT_MS = 25000;

function currentYearMonthBangkok() {
  // en-CA → "2026-10-20"
  const s = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  return s.slice(0, 7);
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

  const action = String(req.query.action || "getMonthlyData");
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
  if (action === "getMonthlyData") {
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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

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
      return res.status(502).json({
        error: "Apps Script ไม่ได้ตอบกลับเป็น JSON — ตรวจว่า Deploy แบบ Web app (Execute as: Me, Who has access: Anyone) และใช้ URL ที่ลงท้าย /exec"
      });
    }

    if (payload && !Array.isArray(payload) && payload.error) {
      return res.status(502).json({ error: payload.error });
    }

    // เดือนที่ผ่านมาแล้วข้อมูลไม่เปลี่ยน → cache นาน; เดือนปัจจุบัน → cache สั้น
    const isPastMonth = ym && ym < currentYearMonthBangkok();
    res.setHeader(
      "Cache-Control",
      action === "ping"
        ? "no-store"
        : isPastMonth
          ? "public, s-maxage=3600, stale-while-revalidate=86400"
          : "public, s-maxage=60, stale-while-revalidate=300"
    );
    return res.status(200).json(payload);
  } catch (err) {
    const timeout = err && err.name === "AbortError";
    return res.status(timeout ? 504 : 502).json({
      error: timeout
        ? "Apps Script ตอบสนองช้าเกินไป ลองใหม่อีกครั้ง"
        : "เชื่อมต่อ Apps Script ไม่ได้: " + (err && err.message)
    });
  } finally {
    clearTimeout(timer);
  }
};
