const SPREADSHEET_ID = "1KRmvnlbEsaZyKsP1-SOm4eMUJqT4S1wBgi4ajWsd4W4";
const USER_NAME = "ธนาพัทธ์";

// รายชื่อจุดบันทึกและเงื่อนไขช่วงข้อมูล (Min/Max)
const LOCATIONS = [
  { name: "คลังยาและเวชภัณฑ์", type: "room", minT: 20, maxT: 25, minH: 45, maxH: 60 },
  { name: "ห้องจ่ายยา", type: "room", minT: 20, maxT: 25, minH: 45, maxH: 60 },
  { name: "พื้นที่สำรองยา", type: "room", minT: 20, maxT: 25, minH: 45, maxH: 60 },
  { name: "ตู้เย็น OPD 1", type: "fridge", minT: 2, maxT: 8, minH: "", maxH: "" },
  { name: "ตู้เย็น OPD 2", type: "fridge", minT: 2, maxT: 8, minH: "", maxH: "" },
  { name: "ตู้เย็นกลุ่มเวช", type: "fridge", minT: 2, maxT: 8, minH: "", maxH: "" },
  { name: "ตู้เย็น Stock", type: "fridge", minT: 2, maxT: 8, minH: "", maxH: "" },
  { name: "ตู้เย็น Stock 2", type: "fridge", minT: 2, maxT: 8, minH: "", maxH: "" },
  { name: "ตู้เย็นวัคซีน", type: "fridge", minT: 2, maxT: 8, minH: "", maxH: "" },
  { name: "ตู้แช่แข็งVaccine", type: "freezer", minT: -25, maxT: -15, minH: "", maxH: "" },
  { name: "ตู้แช่แข็งVaccine (กลุ่มเวช)", type: "freezer", minT: -25, maxT: -15, minH: "", maxH: "" }
];

const SHEET_HEADERS = [
  "วันที่บันทึก", "ชื่อผู้บันทึก", "จุดที่/พื้นที่",
  "อุณหภูมิ 08:00", "ความชื้น 08:00", "อุณหภูมิ 15:00", "ความชื้น 15:00", "หมายเหตุ", "สถานะการแจ้งเตือน"
];

// ค่าคงที่ระบบแจ้งเตือน / แคช
const ALERT_STATUS = "ALERT";          // เขียนลงคอลัมน์ "สถานะการแจ้งเตือน" หลังส่ง LINE สำเร็จ
const CACHE_TTL_SEC = 21600;           // CacheService สูงสุด 6 ชม.
const CACHE_CHUNK_CHARS = 30000;       // 30,000 ตัวอักษร x 3 ไบต์ (ไทย) < 100KB ต่อคีย์
const TYPE_LABELS = { room: "ห้อง / คลัง", fridge: "ตู้เย็น", freezer: "ตู้แช่แข็ง" };

// ดัชนีคอลัมน์ของค่าที่วัด (A=0 ... I=8)
const READINGS = [
  { idx: 3, metric: "T", time: "08:00", label: "อุณหภูมิ 08:00" },
  { idx: 4, metric: "H", time: "08:00", label: "ความชื้น 08:00" },
  { idx: 5, metric: "T", time: "15:00", label: "อุณหภูมิ 15:00" },
  { idx: 6, metric: "H", time: "15:00", label: "ความชื้น 15:00" }
];

/*
 * ตั้งค่าผ่าน Project Settings → Script properties (ไม่ต้องแก้โค้ด และไม่เก็บความลับในโค้ด)
 *   LINE_CHANNEL_ACCESS_TOKEN  Channel access token (long-lived) ของ LINE OA
 *   LINE_TO                    userId / groupId / roomId (คั่นหลายค่าด้วย ,) — เว้นว่าง = Broadcast ถึงเพื่อนทุกคน
 *   DASHBOARD_URL              URL เว็บบน Vercel (https://...) ใช้ทำปุ่ม "ดูใน Dashboard"
 *   API_KEY                    (ไม่บังคับ) ล็อก JSON API ให้ตรงกับ Vercel
 *   SIMULATE_EXCURSION_RATE    (ไม่บังคับ) 0-1 ความน่าจะเป็นที่ตัวสร้างข้อมูลจะสร้างค่านอกเกณฑ์ (ใช้ทดสอบ) ค่าเริ่มต้น 0
 */

/* ======================================================================
 * ส่วนที่ 1: สร้าง / อัปเดตข้อมูลบันทึก
 * ====================================================================== */

// 1. ฟังก์ชันหลักสำหรับสร้างข้อมูลย้อนหลัง (รันแค่ครั้งเดียว)
//    เขียนทีละเดือน, ข้ามวันที่ที่มีอยู่แล้ว (รันซ้ำได้) และ "ไม่" ส่ง LINE ย้อนหลัง
function generateHistoryLog() {
  let startDate = new Date(2025, 9, 1); // เริ่ม 1 ตุลาคม 2025
  let endDate = new Date(); // จนถึงวันปัจจุบัน

  const dates = [];
  for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
    dates.push(new Date(d));
  }
  const added = appendDataForDates_(dates, { notify: false });
  Logger.log("สร้างข้อมูลย้อนหลังเสร็จสิ้นแล้ว! เพิ่ม " + added + " แถว");
}

// 2. ฟังก์ชันสำหรับอัปเดตข้อมูลรายวัน (ใช้สำหรับทำ Trigger) — ตรวจเกณฑ์และส่ง LINE ให้อัตโนมัติ
function autoUpdateDailyLog() {
  let today = new Date();
  const added = appendDataForDate(today);
  Logger.log("อัปเดตข้อมูลประจำวันเรียบร้อย: " + today.toLocaleDateString() + " (เพิ่ม " + added + " แถว)");
}

// ฟังก์ชันช่วยในจัดการและบันทึกข้อมูลลงชีทแยกรายเดือน (คงชื่อและพฤติกรรมเดิม)
function appendDataForDate(dateObj) {
  return appendDataForDates_([dateObj], { notify: true });
}

// ตัวเขียนข้อมูลจริง: จัดกลุ่มตามเดือน, ข้ามวันที่ซ้ำ, เขียนครั้งเดียวต่อชีท
function appendDataForDates_(dates, options) {
  const notify = !options || options.notify !== false;
  const tz = Session.getScriptTimeZone();
  const excursionRate = Number(PropertiesService.getScriptProperties().getProperty("SIMULATE_EXCURSION_RATE")) || 0;
  const groups = {}; // sheetName -> [Date]
  dates.forEach(d => {
    const name = getSheetNameForDate_(d, tz);
    (groups[name] = groups[name] || []).push(d);
  });

  const writtenDates = [];
  const touchedSheets = [];
  let total = 0;

  const lock = LockService.getScriptLock();
  lock.waitLock(30000); // กัน Trigger กับการรันมือชนกันจนข้อมูลซ้ำ
  try {
    Object.keys(groups).forEach(sheetName => {
      const sheet = getOrCreateMonthSheet_(sheetName);
      const existing = getExistingDateSet_(sheet, tz);
      const rows = [];

      groups[sheetName].forEach(d => {
        const formattedDate = Utilities.formatDate(d, tz, "yyyy-MM-dd");
        if (existing[formattedDate]) return; // มีข้อมูลวันนี้แล้ว
        existing[formattedDate] = true;
        writtenDates.push(formattedDate);
        buildRowsForDate_(formattedDate, excursionRate).forEach(r => rows.push(r));
      });

      // บันทึกข้อมูลต่อท้ายในชีทเดือนนั้นๆ
      if (rows.length > 0) {
        sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
        touchedSheets.push(sheetName);
      }
      total += rows.length;
    });
  } finally {
    lock.releaseLock();
  }

  // ส่ง LINE นอก lock (เรียกเครือข่ายใช้เวลา)
  if (notify && writtenDates.length > 0) {
    try {
      notifyOutOfRangeForDates_(writtenDates);
    } catch (err) {
      Logger.log("แจ้งเตือน LINE ผิดพลาด (ข้อมูลบันทึกสำเร็จแล้ว): " + err);
    }
  }
  touchedSheets.forEach(invalidateDashboardCacheBySheet_);
  return total;
}

// กำหนดชื่อชีทแยกตามปีและเดือน เช่น Data_Log_2025_10
function getSheetNameForDate_(dateObj, tz) {
  const yearStr = Utilities.formatDate(dateObj, tz, "yyyy");
  const monthStr = Utilities.formatDate(dateObj, tz, "MM");
  return "Data_Log_" + yearStr + "_" + monthStr;
}

// ถ้ายังไม่มีชีทของเดือนนั้น ให้สร้างใหม่พร้อมใส่หัวคอลัมน์
function getOrCreateMonthSheet_(sheetName) {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.appendRow(SHEET_HEADERS);
  }
  return sheet;
}

function dateKey_(v, tz) {
  return v instanceof Date ? Utilities.formatDate(v, tz, "yyyy-MM-dd") : String(v);
}

// ชุดวันที่ที่มีอยู่แล้วในชีท (yyyy-MM-dd)
function getExistingDateSet_(sheet, tz) {
  const set = {};
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return set;
  sheet.getRange(2, 1, lastRow - 1, 1).getValues().forEach(r => {
    const v = r[0];
    if (v === "" || v === null) return;
    set[dateKey_(v, tz)] = true;
  });
  return set;
}

// เตรียมข้อมูล 11 จุดของวันนั้นๆ
function buildRowsForDate_(formattedDate, excursionRate) {
  const rate = Number(excursionRate) || 0;
  return LOCATIONS.map(loc => [
    formattedDate, // วันที่บันทึก
    USER_NAME,     // ชื่อผู้บันทึก
    loc.name,      // จุดที่/พื้นที่
    getReadingValue_(loc.minT, loc.maxT, rate), // อุณหภูมิ 08:00
    getReadingValue_(loc.minH, loc.maxH, rate), // ความชื้น 08:00
    getReadingValue_(loc.minT, loc.maxT, rate), // อุณหภูมิ 15:00
    getReadingValue_(loc.minH, loc.maxH, rate), // ความชื้น 15:00
    "-",           // หมายเหตุ
    "-"            // สถานะการแจ้งเตือน
  ]);
}

// ฟังก์ชันสุ่มตัวเลขทศนิยม 1 ตำแหน่ง
function getRandomValues(min, max) {
  if (min === "" || max === "") return "";
  return parseFloat((Math.random() * (max - min) + min).toFixed(1));
}

// ค่าปกติ = getRandomValues เดิม; ถ้าตั้ง SIMULATE_EXCURSION_RATE จะมีโอกาสสร้างค่าหลุดเกณฑ์ (สำหรับทดสอบแจ้งเตือน)
function getReadingValue_(min, max, rate) {
  if (min === "" || max === "") return "";
  if (rate > 0 && Math.random() < rate) {
    const span = Math.max(1, (max - min) * 0.15);
    const delta = 0.5 + Math.random() * span;
    return parseFloat((Math.random() < 0.5 ? max + delta : min - delta).toFixed(1));
  }
  return getRandomValues(min, max);
}

/* ======================================================================
 * ส่วนที่ 2: ตรวจค่านอกเกณฑ์ + แจ้งเตือน LINE (Flex Message)
 * ====================================================================== */

function findLocation_(name) {
  for (let i = 0; i < LOCATIONS.length; i++) {
    if (LOCATIONS[i].name === name) return LOCATIONS[i];
  }
  return null;
}

function roundOne_(n) { return Math.round(n * 10) / 10; }

// คืนรายการค่าที่หลุดเกณฑ์ของแถวหนึ่ง
function evaluateRowReadings_(loc, row) {
  const issues = [];
  READINGS.forEach(rd => {
    const v = toNumberOrNull_(row[rd.idx]);
    const min = rd.metric === "T" ? loc.minT : loc.minH;
    const max = rd.metric === "T" ? loc.maxT : loc.maxH;
    if (v === null || min === "" || max === "") return;
    if (v > max) {
      issues.push({ label: rd.label, time: rd.time, metric: rd.metric, unit: rd.metric === "T" ? "°C" : "%", value: v, min: min, max: max, dir: "high", delta: roundOne_(v - max) });
    } else if (v < min) {
      issues.push({ label: rd.label, time: rd.time, metric: rd.metric, unit: rd.metric === "T" ? "°C" : "%", value: v, min: min, max: max, dir: "low", delta: roundOne_(min - v) });
    }
  });
  return issues;
}

/**
 * ตรวจแถวของวันที่ที่ระบุ แล้วส่ง LINE เฉพาะแถวที่ยังไม่เคยแจ้ง (สถานะ != ALERT)
 * เขียนสถานะ ALERT + หมายเหตุ "หลัง" ส่งสำเร็จเท่านั้น → ส่งซ้ำไม่ได้ และถ้าส่งไม่สำเร็จรอบถัดไปจะลองใหม่
 */
function notifyOutOfRangeForDates_(formattedDates) {
  const tz = Session.getScriptTimeZone();
  const wanted = {};
  const sheetNames = {};
  formattedDates.forEach(d => {
    wanted[d] = true;
    sheetNames["Data_Log_" + d.slice(0, 4) + "_" + d.slice(5, 7)] = true;
  });

  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const alerts = [];
  Object.keys(sheetNames).forEach(name => {
    const sheet = ss.getSheetByName(name);
    if (!sheet) return;
    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) return;
    sheet.getRange(2, 1, lastRow - 1, 9).getValues().forEach((r, i) => {
      const d = dateKey_(r[0], tz);
      if (!wanted[d] || String(r[8]) === ALERT_STATUS) return;
      const loc = findLocation_(String(r[2]));
      if (!loc) return;
      const issues = evaluateRowReadings_(loc, r);
      if (issues.length) {
        alerts.push({ sheetName: name, row: i + 2, date: d, location: loc.name, type: loc.type, user: String(r[1] || "-"), prevNote: String(r[7] || "-"), issues: issues });
      }
    });
  });

  if (!alerts.length) return { alerts: 0, sent: false };

  const result = sendLineAlerts_(alerts);
  if (result.ok) {
    alerts.forEach(a => {
      const sheet = ss.getSheetByName(a.sheetName);
      const text = "นอกเกณฑ์: " + a.issues.map(it => it.label + " = " + it.value + " " + it.unit).join(", ");
      const note = (a.prevNote && a.prevNote !== "-") ? a.prevNote + " | " + text : text;
      sheet.getRange(a.row, 8, 1, 2).setValues([[note, ALERT_STATUS]]);
    });
    alerts.forEach(a => invalidateDashboardCacheBySheet_(a.sheetName));
  } else if (!result.configured) {
    Logger.log("พบค่านอกเกณฑ์ " + alerts.length + " จุด แต่ยังไม่ได้ตั้งค่า LINE (LINE_CHANNEL_ACCESS_TOKEN)");
  }
  return { alerts: alerts.length, sent: !!result.ok };
}

// ตรวจย้อนหลัง N วัน (ค่าเริ่มต้น 2) — ใช้เป็น Trigger รายชั่วโมง เผื่อมีการกรอก/แก้ค่าในชีทเอง หรือส่งครั้งก่อนล้มเหลว
function scanRecentAlerts(days) {
  const n = typeof days === "number" && days > 0 ? Math.floor(days) : 2;
  const tz = Session.getScriptTimeZone();
  const dates = [];
  for (let i = 0; i < n; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    dates.push(Utilities.formatDate(d, tz, "yyyy-MM-dd"));
  }
  const r = notifyOutOfRangeForDates_(dates);
  Logger.log("ตรวจค่านอกเกณฑ์ " + n + " วันล่าสุด: พบ " + r.alerts + " จุด, ส่ง LINE " + (r.sent ? "สำเร็จ" : "ไม่ได้ส่ง"));
  return r;
}

function getLineConfig_() {
  const p = PropertiesService.getScriptProperties();
  const to = String(p.getProperty("LINE_TO") || "").split(",").map(s => s.trim()).filter(Boolean);
  const url = String(p.getProperty("DASHBOARD_URL") || "").trim();
  return {
    token: String(p.getProperty("LINE_CHANNEL_ACCESS_TOKEN") || "").trim(),
    to: to,
    dashboardUrl: /^https:\/\//.test(url) ? url.replace(/\/+$/, "") : ""
  };
}

function sendLineAlerts_(alerts) {
  const cfg = getLineConfig_();
  if (!cfg.token) return { configured: false, ok: false };
  const messages = buildLineAlertMessages_(alerts, cfg);
  return { configured: true, ok: pushLineMessages_(messages, cfg) };
}

/* ---------- สร้าง Flex Message ---------- */

const LINE_COLORS = {
  alert: "#9F1D14",      // แดงเข้ม: ตัวอักษรขาวบนพื้นนี้ ≥ 7:1
  test: "#1E40AF",
  text: "#1B1F27",
  muted: "#475467",
  line: "#E4E7EC",
  button: "#1E40AF"
};

function thaiDate_(iso) {
  const months = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const p = String(iso).split("-");
  if (p.length !== 3) return String(iso);
  return parseInt(p[2], 10) + " " + months[parseInt(p[1], 10) - 1] + " " + p[0];
}

function readingBlock_(it) {
  const verdict = (it.dir === "high" ? "สูงกว่าเกณฑ์ " : "ต่ำกว่าเกณฑ์ ") + it.delta + " " + it.unit;
  return {
    type: "box", layout: "vertical", spacing: "xs", contents: [
      { type: "text", text: it.label, size: "sm", color: LINE_COLORS.muted },
      {
        type: "box", layout: "baseline", spacing: "md", contents: [
          { type: "text", text: it.value + " " + it.unit, size: "xxl", weight: "bold", color: LINE_COLORS.alert, flex: 0 },
          { type: "text", text: verdict, size: "sm", weight: "bold", color: LINE_COLORS.alert, wrap: true }
        ]
      },
      { type: "text", text: "เกณฑ์ปกติ " + it.min + " - " + it.max + " " + it.unit, size: "xs", color: LINE_COLORS.muted }
    ]
  };
}

function buildAlertBubble_(a, cfg) {
  const headerColor = a.isTest ? LINE_COLORS.test : LINE_COLORS.alert;
  const body = [
    { type: "text", text: TYPE_LABELS[a.type] || "จุดตรวจวัด", size: "xs", color: LINE_COLORS.muted }
  ];
  a.issues.forEach((it, i) => {
    body.push({ type: "separator", margin: "lg", color: LINE_COLORS.line });
    const block = readingBlock_(it);
    block.margin = "lg";
    body.push(block);
  });

  const footerContents = [
    { type: "text", text: "บันทึกโดย " + a.user + " | วันที่ " + a.date, size: "xs", color: LINE_COLORS.muted, wrap: true }
  ];
  if (cfg.dashboardUrl && !a.isTest) {
    const ym = a.date.split("-");
    const uri = cfg.dashboardUrl + "/?loc=" + encodeURIComponent(a.location) + "&year=" + ym[0] + "&month=" + ym[1];
    footerContents.push({
      type: "button", style: "primary", height: "sm", color: LINE_COLORS.button, margin: "md",
      action: { type: "uri", label: "ดูใน Dashboard", uri: uri }
    });
  }

  return {
    type: "bubble", size: "kilo",
    header: {
      type: "box", layout: "vertical", backgroundColor: headerColor, paddingAll: "16px", spacing: "xs", contents: [
        { type: "text", text: a.isTest ? "ทดสอบระบบแจ้งเตือน" : "แจ้งเตือนค่านอกเกณฑ์", size: "xs", weight: "bold", color: "#FFFFFF" },
        { type: "text", text: a.location, size: "lg", weight: "bold", color: "#FFFFFF", wrap: true },
        { type: "text", text: thaiDate_(a.date), size: "sm", color: "#FFFFFF" }
      ]
    },
    body: { type: "box", layout: "vertical", paddingAll: "16px", contents: body },
    footer: { type: "box", layout: "vertical", paddingAll: "12px", contents: footerContents }
  };
}

function buildAltText_(slice) {
  const parts = slice.map(a => a.location + " (" + a.issues.map(it => it.label + " " + it.value + " " + it.unit).join(", ") + ")");
  const text = (slice[0].isTest ? "ทดสอบระบบแจ้งเตือน: " : "แจ้งเตือนค่านอกเกณฑ์: ") + parts.join("; ");
  return text.length > 400 ? text.slice(0, 397) + "..." : text;
}

// 1 ข้อความ = Carousel ได้สูงสุด 12 บับเบิล
function buildLineAlertMessages_(alerts, cfg) {
  const sorted = alerts.slice().sort((x, y) => (x.date + x.location) < (y.date + y.location) ? -1 : 1);
  const messages = [];
  for (let i = 0; i < sorted.length; i += 12) {
    const slice = sorted.slice(i, i + 12);
    const bubbles = slice.map(a => buildAlertBubble_(a, cfg));
    messages.push({
      type: "flex",
      altText: buildAltText_(slice),
      contents: bubbles.length === 1 ? bubbles[0] : { type: "carousel", contents: bubbles }
    });
  }
  return messages;
}

/* ---------- เรียก LINE Messaging API ---------- */

function lineRequest_(path, payload, token) {
  const retryKey = Utilities.getUuid(); // ใช้คีย์เดิมเมื่อลองซ้ำ กัน LINE ส่งข้อความซ้ำ
  let last = { ok: false, code: 0 };
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = UrlFetchApp.fetch("https://api.line.me/v2/bot/message/" + path, {
      method: "post",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + token, "X-Line-Retry-Key": retryKey },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });
    const code = res.getResponseCode();
    if (code === 200 || code === 409) return { ok: true, code: code }; // 409 = เคยรับคีย์นี้แล้ว
    last = { ok: false, code: code, body: res.getContentText() };
    if (code < 500 && code !== 429) break;
    Utilities.sleep(1000);
  }
  Logger.log("LINE API error " + last.code + ": " + last.body);
  return last;
}

function pushLineMessages_(messages, cfg) {
  let allOk = true;
  for (let i = 0; i < messages.length; i += 5) { // LINE รับสูงสุด 5 ข้อความต่อคำขอ
    const chunk = messages.slice(i, i + 5);
    if (cfg.to.length === 0) {
      allOk = lineRequest_("broadcast", { messages: chunk }, cfg.token).ok && allOk;
    } else {
      cfg.to.forEach(target => {
        allOk = lineRequest_("push", { to: target, messages: chunk }, cfg.token).ok && allOk;
      });
    }
  }
  return allOk;
}

// ทดสอบส่ง Flex ตัวอย่าง (ไม่แตะข้อมูลในชีท)
function testLineNotification() {
  const cfg = getLineConfig_();
  if (!cfg.token) {
    Logger.log("ยังไม่ได้ตั้งค่า LINE_CHANNEL_ACCESS_TOKEN ใน Script properties");
    return false;
  }
  const tz = Session.getScriptTimeZone();
  const sample = [{
    isTest: true, type: "fridge", location: "ตู้เย็นวัคซีน", user: USER_NAME,
    date: Utilities.formatDate(new Date(), tz, "yyyy-MM-dd"),
    issues: [
      { label: "อุณหภูมิ 08:00", unit: "°C", value: 9.2, min: 2, max: 8, dir: "high", delta: 1.2 },
      { label: "อุณหภูมิ 15:00", unit: "°C", value: 1.4, min: 2, max: 8, dir: "low", delta: 0.6 }
    ]
  }];
  const ok = pushLineMessages_(buildLineAlertMessages_(sample, cfg), cfg);
  Logger.log(ok ? "ส่งข้อความทดสอบสำเร็จ" : "ส่งไม่สำเร็จ ดู Log ด้านบน");
  return ok;
}

// ตรวจสอบการตั้งค่า (ไม่แสดงค่า token)
function showLineConfigStatus() {
  const cfg = getLineConfig_();
  Logger.log("Token: " + (cfg.token ? "ตั้งแล้ว (" + cfg.token.length + " ตัวอักษร)" : "ยังไม่ตั้ง"));
  Logger.log("ผู้รับ: " + (cfg.to.length ? cfg.to.length + " ราย" : "Broadcast ถึงเพื่อนทุกคน"));
  Logger.log("Dashboard URL: " + (cfg.dashboardUrl || "ยังไม่ตั้ง (จะไม่มีปุ่มในข้อความ)"));
}

/* ======================================================================
 * ส่วนที่ 3: ตัวช่วยดูแลระบบ (รันมือจาก Apps Script Editor)
 * ====================================================================== */

// ตั้ง Trigger รายวัน เรียก autoUpdateDailyLog เวลา 16:00 (หลังบันทึกรอบ 15:00)
function setupDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === "autoUpdateDailyLog") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("autoUpdateDailyLog")
    .timeBased().everyDays(1).atHour(16).inTimezone("Asia/Bangkok").create();
  Logger.log("ตั้ง Trigger รายวันเรียบร้อย (16:00 น.)");
}

// ตั้ง Trigger ทั้งหมดที่ระบบใหม่ต้องใช้: อัปเดตรายวัน + อุ่นแคชทุก 30 นาที + ตรวจค่านอกเกณฑ์ทุกชั่วโมง
function setupTriggers() {
  const handlers = ["autoUpdateDailyLog", "warmDashboardCache", "scanRecentAlerts"];
  ScriptApp.getProjectTriggers().forEach(t => {
    if (handlers.indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("autoUpdateDailyLog").timeBased().everyDays(1).atHour(16).inTimezone("Asia/Bangkok").create();
  ScriptApp.newTrigger("warmDashboardCache").timeBased().everyMinutes(30).create();
  ScriptApp.newTrigger("scanRecentAlerts").timeBased().everyHours(1).create();
  Logger.log("ตั้ง Trigger เรียบร้อย: รายวัน 16:00 / อุ่นแคชทุก 30 นาที / ตรวจค่านอกเกณฑ์ทุกชั่วโมง");
}

// ดูจำนวนแถวซ้ำ (วันที่+จุดบันทึก) โดยไม่แก้ไขข้อมูล
function previewDuplicateRows() { return dedupeMonthlySheets_(true); }

// ลบแถวซ้ำ (เก็บแถวแรกของแต่ละ วันที่+จุดบันทึก) — แนะนำให้ Make a copy ของชีทก่อน
function removeDuplicateRows() { return dedupeMonthlySheets_(false); }

function dedupeMonthlySheets_(dryRun) {
  const tz = Session.getScriptTimeZone();
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let totalDup = 0;
  ss.getSheets().forEach(sheet => {
    if (!/^Data_Log_\d{4}_\d{2}$/.test(sheet.getName())) return;
    const lastRow = sheet.getLastRow();
    if (lastRow <= 2) return;
    const range = sheet.getRange(2, 1, lastRow - 1, 9);
    const values = range.getValues();
    const seen = {};
    const kept = [];
    values.forEach(r => {
      const key = dateKey_(r[0], tz) + "|" + r[2];
      if (seen[key]) return;
      seen[key] = true;
      kept.push(r);
    });
    const dup = values.length - kept.length;
    if (dup === 0) return;
    totalDup += dup;
    Logger.log(sheet.getName() + ": พบแถวซ้ำ " + dup + " แถว");
    if (!dryRun) {
      range.clearContent();
      sheet.getRange(2, 1, kept.length, 9).setValues(kept);
      invalidateDashboardCacheBySheet_(sheet.getName());
    }
  });
  Logger.log((dryRun ? "[ตรวจสอบเท่านั้น] " : "[ลบแล้ว] ") + "รวมแถวซ้ำ " + totalDup + " แถว");
  return totalDup;
}

/* ======================================================================
 * ส่วนที่ 4: JSON API (Frontend อยู่บน Vercel เท่านั้น) + แคชฝั่งเซิร์ฟเวอร์
 * ====================================================================== */

/**
 * GAS ทำหน้าที่ API อย่างเดียว:
 *   ?action=getDashboard&year=2026&month=10   → { ok, rows, locations, updatedAt } (แคช 6 ชม. + อุ่นทุก 30 นาที)
 *   ?action=getMonthlyData&year=&month=       → Array เดิม (คงไว้เพื่อความเข้ากันได้)
 *   ?action=getLocationConfig | ?action=ping
 * ถ้าตั้ง Script Property API_KEY ต้องส่ง &key=... ให้ตรงกัน
 */
function doGet(e) {
  const params = (e && e.parameter) || {};
  if (!params.action) {
    return jsonOutput_({
      ok: true,
      service: "Temp-Humidity Monitoring API (ห้องยา รพ.สบปราบ)",
      note: "Frontend ให้บริการบน Vercel — endpoint นี้เป็น JSON API",
      actions: ["getDashboard", "getMonthlyData", "getLocationConfig", "ping"]
    });
  }
  return handleApiRequest_(params);
}

function handleApiRequest_(params) {
  const requiredKey = PropertiesService.getScriptProperties().getProperty("API_KEY");
  if (requiredKey && params.key !== requiredKey) {
    return jsonOutput_({ error: "Unauthorized: API key ไม่ถูกต้อง" });
  }
  switch (params.action) {
    case "getDashboard":
      return ContentService.createTextOutput(getDashboardJson_(params.year, params.month, false))
          .setMimeType(ContentService.MimeType.JSON);
    case "getMonthlyData":
      return jsonOutput_(getMonthlyData(params.year, params.month));
    case "getLocationConfig":
      return jsonOutput_(getLocationConfig());
    case "ping":
      return jsonOutput_({ ok: true, time: new Date().toISOString() });
    default:
      return jsonOutput_({ error: "ไม่รู้จัก action: " + params.action });
  }
}

function jsonOutput_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
      .setMimeType(ContentService.MimeType.JSON);
}

// เกณฑ์ของทุกจุด (แหล่งความจริงเดียว)
function getLocationConfig() {
  return LOCATIONS;
}

function normalizeYearMonth_(year, month) {
  year = String(year === undefined || year === null ? "" : year).trim();
  month = String(month === undefined || month === null ? "" : month).trim();
  if (/^\d$/.test(month)) month = "0" + month;
  if (!/^\d{4}$/.test(year) || !/^(0[1-9]|1[0-2])$/.test(month)) return null;
  return { year: year, month: month };
}

// คืน JSON string ของเดือนนั้น (ข้อมูล + เกณฑ์ในคำตอบเดียว) พร้อมแคช
function getDashboardJson_(year, month, forceRebuild) {
  const ym = normalizeYearMonth_(year, month);
  if (!ym) return JSON.stringify({ error: "รูปแบบปี/เดือนไม่ถูกต้อง (ปีต้องเป็น yyyy และเดือน 01-12)" });

  const key = "dash_" + ym.year + "_" + ym.month;
  if (!forceRebuild) {
    const hit = cacheGetLarge_(key);
    if (hit) return hit;
  }
  const rows = getMonthlyData(ym.year, ym.month);
  if (!Array.isArray(rows)) return JSON.stringify(rows && rows.error ? rows : { error: "ไม่สามารถอ่านข้อมูลได้" });

  const json = JSON.stringify({
    ok: true, year: ym.year, month: ym.month,
    updatedAt: new Date().toISOString(),
    locations: LOCATIONS,
    rows: rows
  });
  cachePutLarge_(key, json);
  return json;
}

// Trigger ทุก 30 นาที: สร้างแคชเดือนปัจจุบันใหม่ + เตรียมเดือนก่อนหน้า → ผู้ใช้เรียกแล้วได้จากแคชเสมอ
function warmDashboardCache() {
  const tz = Session.getScriptTimeZone();
  const now = new Date();
  getDashboardJson_(Utilities.formatDate(now, tz, "yyyy"), Utilities.formatDate(now, tz, "MM"), true);
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  getDashboardJson_(Utilities.formatDate(prev, tz, "yyyy"), Utilities.formatDate(prev, tz, "MM"), false);
  Logger.log("อุ่นแคชเรียบร้อย");
}

/* ---------- CacheService (แบ่งก้อนเพราะจำกัด 100KB ต่อคีย์) ---------- */

function cachePutLarge_(key, str) {
  try {
    const n = Math.ceil(str.length / CACHE_CHUNK_CHARS);
    const obj = {};
    obj[key + "_n"] = String(n);
    for (let i = 0; i < n; i++) {
      obj[key + "_" + i] = str.substr(i * CACHE_CHUNK_CHARS, CACHE_CHUNK_CHARS);
    }
    CacheService.getScriptCache().putAll(obj, CACHE_TTL_SEC);
  } catch (err) {
    Logger.log("เขียนแคชไม่สำเร็จ: " + err);
  }
}

function cacheGetLarge_(key) {
  try {
    const cache = CacheService.getScriptCache();
    const n = parseInt(cache.get(key + "_n") || "0", 10);
    if (!n) return null;
    const keys = [];
    for (let i = 0; i < n; i++) keys.push(key + "_" + i);
    const parts = cache.getAll(keys);
    let out = "";
    for (let i = 0; i < n; i++) {
      const p = parts[key + "_" + i];
      if (p === undefined || p === null) return null;
      out += p;
    }
    return out;
  } catch (err) {
    return null;
  }
}

function invalidateDashboardCache_(year, month) {
  try {
    const cache = CacheService.getScriptCache();
    const key = "dash_" + year + "_" + month;
    const n = parseInt(cache.get(key + "_n") || "0", 10);
    const keys = [key + "_n"];
    for (let i = 0; i < n; i++) keys.push(key + "_" + i);
    cache.removeAll(keys);
  } catch (err) { /* ไม่เป็นไร */ }
}

function invalidateDashboardCacheBySheet_(sheetName) {
  const m = /^Data_Log_(\d{4})_(\d{2})$/.exec(sheetName);
  if (m) invalidateDashboardCache_(m[1], m[2]);
}

/**
 * ฟังก์ชันดึงข้อมูลจากชีทรายเดือน (On-Demand Loading) เพื่อเพิ่มประสิทธิภาพและความเร็วในการโหลดหน้าเว็บ
 * @param {string} year - ปี ค.ศ. (เช่น "2026")
 * @param {string} month - เดือนในรูปแบบตัวเลขสองหลัก (เช่น "06")
 * @return {Array<Object>|Object} ข้อมูลที่ถูกแปลงเป็น Object แล้ว หรือข้อความแจ้งเตือนความผิดพลาด
 */
function getMonthlyData(year, month) {
  try {
    const ym = normalizeYearMonth_(year, month);
    if (!ym) {
      return { error: "รูปแบบปี/เดือนไม่ถูกต้อง (ปีต้องเป็น yyyy และเดือน 01-12)" };
    }

    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);

    // ตั้งชื่อชีทให้สอดคล้องกับโครงสร้างข้อมูลรายเดือนของคุณ เช่น Data_Log_2026_06
    const sheetName = "Data_Log_" + ym.year + "_" + ym.month;
    const sheet = ss.getSheetByName(sheetName);

    // กรณีที่ยังไม่มีการสร้างชีทหรือบันทึกข้อมูลของเดือนนั้น ให้ส่ง Array ว่างกลับไปเพื่อไม่ให้หน้าเว็บค้างหรือพัง
    if (!sheet) {
      return [];
    }

    const lastRow = sheet.getLastRow();
    // ถ้าไม่มีข้อมูลเลยนอกจากหัวตาราง (แถวที่ 1) ให้ส่ง Array ว่างกลับไป
    if (lastRow <= 1) {
      return [];
    }

    // ดึงข้อมูลแถวที่ 2 เป็นต้นไป ครอบคลุมคอลัมน์ A ถึง I (9 คอลัมน์)
    const data = sheet.getRange(2, 1, lastRow - 1, 9).getValues();
    const tz = Session.getScriptTimeZone();

    // ทำการ Map ข้อมูลดิบจากแผ่นงานให้กลายเป็น JSON Object เพื่อความสะดวกในการใช้งานฝั่งหน้าเว็บ
    return data.map(row => ({
      date: dateKey_(row[0], tz), // แปลงวันที่ให้เป็น YYYY-MM-DD
      user: String(row[1] || "-"),
      location: String(row[2] || "-"),
      temp08: toNumberOrNull_(row[3]),
      humid08: toNumberOrNull_(row[4]),
      temp15: toNumberOrNull_(row[5]),
      humid15: toNumberOrNull_(row[6]),
      note: String(row[7] || "-"),
      status: String(row[8] || "-")
    }));

  } catch (err) {
    // กรณีเกิดข้อผิดพลาดในการดึงข้อมูลหรือสิทธิ์การเข้าถึงให้ส่งข้อความ Error กลับไปแจ้งที่หน้าเว็บ
    return { error: "เกิดข้อผิดพลาดบนระบบคลาวด์เซิร์ฟเวอร์: " + err.toString() };
  }
}

// แปลงค่าเซลล์เป็นตัวเลข; ว่าง/ไม่ใช่ตัวเลข → null (กัน NaN หลุดไปหน้าเว็บ)
function toNumberOrNull_(v) {
  if (v === "" || v === null || v === undefined) return null;
  const n = parseFloat(v);
  return isNaN(n) ? null : n;
}
