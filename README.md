# ระบบติดตามอุณหภูมิและความชื้นสัมพัทธ์ — ห้องยา รพ.สบปราบ

```
Google Sheet ──► Apps Script (code.gs: เก็บข้อมูล + JSON API)
                      ▲
                      │  GET ?action=...
Vercel  ──►  /api/data (Serverless proxy, ซ่อน URL/คีย์)  ◄──  public/index.html (Dashboard)
```

`public/index.html` เป็นไฟล์เดียวที่ใช้ได้ทั้ง 2 ที่ (ตรวจโหมดอัตโนมัติ)
- เปิดจาก Apps Script → ใช้ `google.script.run` เหมือนเดิม
- เปิดจาก Vercel → เรียก `/api/data` → Apps Script

## 1) อัปเดต Apps Script
1. เปิด Apps Script ของชีท `Temp dash&noti`
2. วาง `apps-script/code.gs` ทับไฟล์ Code.gs เดิม
3. ไฟล์ HTML ต้องชื่อ **`Index`** (ตัว I ใหญ่ — ตรงกับ `createTemplateFromFile('Index')`) แล้ววางเนื้อหาจาก `apps-script/Index.html`
4. `appsscript.json` ใช้ตัวเดิมได้ (Execute as: Me / Anyone)
5. **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**
   (ถ้าไม่ออกเวอร์ชันใหม่ API ใหม่จะไม่ทำงาน) แล้วคัดลอก URL ที่ลงท้าย `/exec`
6. ทดสอบ: เปิด `URL/exec?action=ping` ต้องเห็น `{"ok":true,...}`

### งานครั้งเดียวที่ควรรัน (จาก Editor)
| ฟังก์ชัน | ทำอะไร |
|---|---|
| `previewDuplicateRows` | นับแถวซ้ำในทุกชีทรายเดือน (ไม่แก้ข้อมูล) |
| `removeDuplicateRows` | ลบแถวซ้ำ (เก็บแถวแรก) — **Make a copy ของชีทก่อน** |
| `setupDailyTrigger` | ตั้ง Trigger เรียก `autoUpdateDailyLog` ทุกวัน 16:00 |

### (ไม่บังคับ) ล็อก API ด้วยคีย์
Project Settings → Script properties → เพิ่ม `API_KEY` = ข้อความสุ่มยาวๆ แล้วใส่ค่าเดียวกันใน Vercel

## 2) Deploy บน Vercel
```bash
npm i -g vercel
cd sabprab-temp-dashboard
vercel            # ครั้งแรก: Framework = Other, ไม่ต้องมี Build Command
vercel env add APPS_SCRIPT_URL   # วาง URL /exec
vercel env add API_KEY           # (ถ้าตั้งไว้)
vercel --prod
```
หรือ push ขึ้น GitHub แล้ว Import ที่ vercel.com → ตั้ง Environment Variables เหมือนข้างบน

รันทดสอบในเครื่อง: `vercel dev` (ใส่ค่าใน `.env` ตาม `.env.example`)

## แก้ปัญหาเบื้องต้น
| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| “Apps Script ไม่ได้ตอบกลับเป็น JSON” | ยังไม่ได้ Deploy เวอร์ชันใหม่ / ไม่ได้ตั้งสิทธิ์ Anyone / ใช้ URL `/dev` แทน `/exec` |
| “Unauthorized” | `API_KEY` ใน Vercel ไม่ตรงกับ Script property |
| ตารางว่างทั้งเดือน | ไม่มีชีท `Data_Log_yyyy_MM` ของเดือนนั้น (ตอบ `[]` ตามเดิม) |
| เกณฑ์ที่แสดงไม่ตรงกับที่แก้ | แก้ที่ `LOCATIONS` ใน code.gs เท่านั้น — หน้าเว็บดึงไปใช้เอง |
