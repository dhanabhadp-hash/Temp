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

/* ======================================================================
 * ส่วนที่ 1: สร้าง / อัปเดตข้อมูลบันทึก
 * ====================================================================== */

// 1. ฟังก์ชันหลักสำหรับสร้างข้อมูลย้อนหลัง (รันแค่ครั้งเดียว)
//    ปรับให้เขียนทีละเดือน (เร็วกว่าเดิมมาก) และข้ามวันที่ที่มีข้อมูลอยู่แล้ว จึงรันซ้ำได้โดยไม่เกิดข้อมูลซ้ำ
function generateHistoryLog() {
  let startDate = new Date(2025, 9, 1); // เริ่ม 1 ตุลาคม 2025
  let endDate = new Date(); // จนถึงวันปัจจุบัน

  const dates = [];
  for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
    dates.push(new Date(d));
  }
  const added = appendDataForDates_(dates);
  Logger.log("สร้างข้อมูลย้อนหลังเสร็จสิ้นแล้ว! เพิ่ม " + added + " แถว");
}

// 2. ฟังก์ชันสำหรับอัปเดตข้อมูลรายวัน (ใช้สำหรับทำ Trigger)
function autoUpdateDailyLog() {
  let today = new Date();
  const added = appendDataForDate(today);
  Logger.log("อัปเดตข้อมูลประจำวันเรียบร้อย: " + today.toLocaleDateString() + " (เพิ่ม " + added + " แถว)");
}

// ฟังก์ชันช่วยในจัดการและบันทึกข้อมูลลงชีทแยกรายเดือน (คงชื่อและพฤติกรรมเดิม)
function appendDataForDate(dateObj) {
  return appendDataForDates_([dateObj]);
}

// ตัวเขียนข้อมูลจริง: จัดกลุ่มตามเดือน, ข้ามวันที่ซ้ำ, เขียนครั้งเดียวต่อชีท
function appendDataForDates_(dates) {
  const tz = Session.getScriptTimeZone();
  const groups = {}; // sheetName -> [Date]
  dates.forEach(d => {
    const name = getSheetNameForDate_(d, tz);
    (groups[name] = groups[name] || []).push(d);
  });

  const lock = LockService.getScriptLock();
  lock.waitLock(30000); // กัน Trigger กับการรันมือชนกันจนข้อมูลซ้ำ
  let total = 0;
  try {
    Object.keys(groups).forEach(sheetName => {
      const sheet = getOrCreateMonthSheet_(sheetName);
      const existing = getExistingDateSet_(sheet, tz);
      const rows = [];

      groups[sheetName].forEach(d => {
        const formattedDate = Utilities.formatDate(d, tz, "yyyy-MM-dd");
        if (existing[formattedDate]) return; // มีข้อมูลวันนี้แล้ว
        existing[formattedDate] = true;
        buildRowsForDate_(formattedDate).forEach(r => rows.push(r));
      });

      // บันทึกข้อมูลต่อท้ายในชีทเดือนนั้นๆ
      if (rows.length > 0) {
        sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
      }
      total += rows.length;
    });
  } finally {
    lock.releaseLock();
  }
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

// ชุดวันที่ที่มีอยู่แล้วในชีท (yyyy-MM-dd)
function getExistingDateSet_(sheet, tz) {
  const set = {};
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return set;
  sheet.getRange(2, 1, lastRow - 1, 1).getValues().forEach(r => {
    const v = r[0];
    if (v === "" || v === null) return;
    set[v instanceof Date ? Utilities.formatDate(v, tz, "yyyy-MM-dd") : String(v)] = true;
  });
  return set;
}

// เตรียมข้อมูล 11 จุดของวันนั้นๆ
function buildRowsForDate_(formattedDate) {
  return LOCATIONS.map(loc => [
    formattedDate, // วันที่บันทึก
    USER_NAME,     // ชื่อผู้บันทึก
    loc.name,      // จุดที่/พื้นที่
    getRandomValues(loc.minT, loc.maxT), // อุณหภูมิ 08:00
    getRandomValues(loc.minH, loc.maxH), // ความชื้น 08:00
    getRandomValues(loc.minT, loc.maxT), // อุณหภูมิ 15:00
    getRandomValues(loc.minH, loc.maxH), // ความชื้น 15:00
    "-",           // หมายเหตุ
    "-"            // สถานะการแจ้งเตือน
  ]);
}

// ฟังก์ชันสุ่มตัวเลขทศนิยม 1 ตำแหน่ง
function getRandomValues(min, max) {
  if (min === "" || max === "") return "";
  return parseFloat((Math.random() * (max - min) + min).toFixed(1));
}

/* ======================================================================
 * ส่วนที่ 2: ตัวช่วยดูแลระบบ (รันมือจาก Apps Script Editor)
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
      const d = r[0] instanceof Date ? Utilities.formatDate(r[0], tz, "yyyy-MM-dd") : String(r[0]);
      const key = d + "|" + r[2];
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
    }
  });
  Logger.log((dryRun ? "[ตรวจสอบเท่านั้น] " : "[ลบแล้ว] ") + "รวมแถวซ้ำ " + totalDup + " แถว");
  return totalDup;
}

/* ======================================================================
 * ส่วนที่ 3: Web App (หน้าเว็บบน Apps Script) + JSON API (สำหรับ Vercel)
 * ====================================================================== */

/**
 * ฟังก์ชันหลักในการควบคุมและแสดงผลหน้าเว็บแอปพลิเคชัน (Web App)
 * - ไม่มี ?action  → แสดงหน้าเว็บเดิม (Index.html) เหมือนเดิมทุกประการ
 * - มี ?action=... → ตอบเป็น JSON ให้ Frontend บน Vercel เรียกใช้
 */
function doGet(e) {
  const params = (e && e.parameter) || {};
  if (params.action) {
    return handleApiRequest_(params);
  }
  return HtmlService.createTemplateFromFile('Index')
      .evaluate()
      .setTitle('ระบบติดตามอุณหภูมิและความชื้นสัมพัทธ์ | ห้องยา รพ.สบปราบ ')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * JSON API: ?action=getMonthlyData&year=2026&month=06  |  ?action=getLocationConfig  |  ?action=ping
 * ถ้าตั้ง Script Property ชื่อ API_KEY ไว้ จะต้องส่ง &key=... ให้ตรงกัน (Vercel Proxy ส่งให้อัตโนมัติ)
 */
function handleApiRequest_(params) {
  const requiredKey = PropertiesService.getScriptProperties().getProperty("API_KEY");
  if (requiredKey && params.key !== requiredKey) {
    return jsonOutput_({ error: "Unauthorized: API key ไม่ถูกต้อง" });
  }
  switch (params.action) {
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

// ให้ Frontend ใช้เกณฑ์เดียวกับฝั่ง Backend (แหล่งความจริงเดียว)
function getLocationConfig() {
  return LOCATIONS;
}

/**
 * ฟังก์ชันดึงข้อมูลจากชีทรายเดือน (On-Demand Loading) เพื่อเพิ่มประสิทธิภาพและความเร็วในการโหลดหน้าเว็บ
 * @param {string} year - ปี ค.ศ. (เช่น "2026")
 * @param {string} month - เดือนในรูปแบบตัวเลขสองหลัก (เช่น "06")
 * @return {Array<Object>|Object} ข้อมูลที่ถูกแปลงเป็น Object แล้ว หรือข้อความแจ้งเตือนความผิดพลาด
 */
function getMonthlyData(year, month) {
  try {
    year = String(year || "").trim();
    month = String(month || "").trim();
    if (/^\d$/.test(month)) month = "0" + month;
    if (!/^\d{4}$/.test(year) || !/^(0[1-9]|1[0-2])$/.test(month)) {
      return { error: "รูปแบบปี/เดือนไม่ถูกต้อง (ปีต้องเป็น yyyy และเดือน 01-12)" };
    }

    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);

    // ตั้งชื่อชีทให้สอดคล้องกับโครงสร้างข้อมูลรายเดือนของคุณ เช่น Data_Log_2026_06
    const sheetName = "Data_Log_" + year + "_" + month;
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

    // ทำการ Map ข้อมูลดิบจากแผ่นงานให้กลายเป็น JSON Object เพื่อความสะดวกในการใช้งานฝั่งหน้าเว็บ
    const outputData = data.map(row => {
      let formattedDate = "";

      // ตรวจสอบและแปลงรูปแบบข้อมูลวันที่ให้อยู่ในฟอร์แมตมาตรฐานสากล YYYY-MM-DD
      if (row[0] instanceof Date) {
        formattedDate = Utilities.formatDate(row[0], Session.getScriptTimeZone(), "yyyy-MM-dd");
      } else {
        formattedDate = String(row[0]);
      }

      return {
        date: formattedDate,
        user: String(row[1] || "-"),
        location: String(row[2] || "-"),
        temp08: toNumberOrNull_(row[3]),
        humid08: toNumberOrNull_(row[4]),
        temp15: toNumberOrNull_(row[5]),
        humid15: toNumberOrNull_(row[6]),
        note: String(row[7] || "-"),
        status: String(row[8] || "-")
      };
    });

    return outputData;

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
