# ระบบติดตามอุณหภูมิและความชื้นสัมพัทธ์ — ห้องยา รพ.สบปราบ

```
Google Sheet ─► Apps Script (code.gs)                    Vercel
                ├─ สร้าง/อัปเดตข้อมูลรายวัน               ├─ public/index.html  (Dashboard, ไม่มี CDN)
                ├─ ตรวจค่านอกเกณฑ์ ─► LINE Flex Message   └─ api/data.js        (proxy + แคช + retry)
                └─ JSON API + CacheService (6 ชม.)  ◄──────────┘
```
Frontend อยู่บน Vercel เท่านั้น — Apps Script เป็น API + งานเบื้องหลัง (ไม่เสิร์ฟหน้าเว็บอีกแล้ว ลบไฟล์ HTML ออกจากโปรเจกต์ Apps Script ได้)

## ทำไมเร็วขึ้น (แก้ปัญหา "โหลดช้า / หมดเวลา")
| ชั้น | วิธี |
|---|---|
| เบราว์เซอร์ | ไม่โหลด Tailwind/Chart.js/Font Awesome/Google Fonts (เดิมโหลดจาก CDN 4 แหล่ง) → ไฟล์เดียว ~50KB; แสดงข้อมูลจากแคชในเครื่องทันทีแล้วอัปเดตเบื้องหลัง; โหลดเดือนก่อนหน้าไว้ล่วงหน้า; เรียก API 1 ครั้ง (เดิม 2) |
| Vercel Edge | `s-maxage` + `stale-while-revalidate` → ผู้ใช้ส่วนใหญ่ไม่ต้องรอ Apps Script เลย |
| Vercel Function | ลองใหม่ 1 ครั้งเมื่อช้า, แคชในหน่วยความจำ, ถ้า Apps Script ล้มจะคืนข้อมูลเก่าแทน error |
| Apps Script | `CacheService` เก็บผลของเดือนไว้ 6 ชม. + Trigger อุ่นแคชทุก 30 นาที → ไม่ต้องอ่านชีทตอนผู้ใช้เรียก |

## 1) อัปเดต Apps Script
1. วาง `apps-script/code.gs` ทับ Code.gs เดิม (ลบไฟล์ HTML `Index` ออก)
2. **รันฟังก์ชัน `testLineNotification` หนึ่งครั้งจาก Editor** เพื่ออนุญาตสิทธิ์ใหม่ (UrlFetchApp / CacheService) — ต้องทำก่อน Deploy
3. Deploy → Manage deployments → ✏️ → **New version** → Deploy (Execute as: Me, Anyone) แล้วคัดลอก URL `/exec`
4. ทดสอบ `…/exec?action=ping` ต้องได้ `{"ok":true,...}`
5. รัน `setupTriggers` หนึ่งครั้ง (อัปเดตรายวัน 16:00 / อุ่นแคชทุก 30 นาที / ตรวจค่านอกเกณฑ์ทุกชั่วโมง)

## 2) ตั้งค่า LINE OA (Messaging API)
1. LINE Developers Console → Provider → Channel (Messaging API) → แท็บ **Messaging API** → ออก **Channel access token (long-lived)**
2. Apps Script → Project Settings → **Script properties** เพิ่ม:

| Property | ค่า |
|---|---|
| `LINE_CHANNEL_ACCESS_TOKEN` | token จากข้อ 1 |
| `LINE_TO` | userId / groupId (คั่นหลายค่าด้วย `,`) — **เว้นว่าง = Broadcast ถึงเพื่อนทุกคนของ OA** |
| `DASHBOARD_URL` | `https://ชื่อโปรเจกต์.vercel.app` (ใช้ทำปุ่ม "ดูใน Dashboard") |
| `API_KEY` *(ไม่บังคับ)* | ข้อความสุ่มยาว ๆ ใช้ค่าเดียวกันใน Vercel |

3. รัน `showLineConfigStatus` ตรวจการตั้งค่า แล้วรัน `testLineNotification` → ต้องได้ Flex ตัวอย่างใน LINE
> userId ของคุณดูได้ที่ Channel → Basic settings → "Your user ID"
> ข้อความแจ้งเตือนทั้งหมดนับเป็นโควตาข้อความของ LINE OA — ระบบรวมหลายจุดเป็น Carousel ข้อความเดียว (สูงสุด 12 จุด/ข้อความ) เพื่อประหยัดโควตา

### ระบบแจ้งเตือนทำงานอย่างไร
- ตอน `autoUpdateDailyLog` สร้างข้อมูลของวัน ระบบตรวจทุกค่ากับ `LOCATIONS` (เกณฑ์เดียวกับที่ Dashboard ใช้)
- พบค่านอกเกณฑ์ → ส่ง Flex Message → **เมื่อส่งสำเร็จ** จึงเขียน `ALERT` ลงคอลัมน์สถานะ + รายละเอียดลงหมายเหตุ (กันส่งซ้ำ; ถ้าส่งไม่สำเร็จ Trigger รายชั่วโมงจะลองใหม่)
- `generateHistoryLog` (สร้างย้อนหลัง) **ไม่ส่ง LINE**
- **หมายเหตุสำคัญ:** ตัวสร้างข้อมูลเดิมสุ่มค่า *ในเกณฑ์เสมอ* จึงจะไม่มีการแจ้งเตือนจนกว่าจะมีค่าจริงเข้าชีท หรือเปิดโหมดทดสอบโดยตั้ง Script property `SIMULATE_EXCURSION_RATE` = `0.02` (โอกาส 2% ต่อค่า) — ตั้งเป็น `0` หรือลบออกเมื่อใช้งานจริง

## 3) Deploy บน Vercel
```bash
npm i -g vercel
vercel                              # Framework = Other, ไม่ต้องมี Build Command
vercel env add APPS_SCRIPT_URL      # วาง URL /exec
vercel env add API_KEY              # (ถ้าตั้งไว้)
vercel --prod
```
หรือ push ขึ้น GitHub แล้ว Import ที่ vercel.com แล้วตั้ง Environment Variables เหมือนกัน

## แก้ปัญหาเบื้องต้น
| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| "Apps Script ไม่ได้ตอบกลับเป็น JSON" | ยังไม่ Deploy New version / สิทธิ์ไม่ใช่ Anyone / ใช้ URL `/dev` แทน `/exec` |
| ช้าแค่ครั้งแรกของวัน | Trigger อุ่นแคชยังไม่ตั้ง → รัน `setupTriggers` |
| LINE ไม่ส่ง | ดู Executions → Log: `LINE API error 401` = token ผิด, `400` = userId/groupId ผิด |
| แก้ข้อมูลในชีทแล้วหน้าเว็บยังเป็นค่าเก่า | แคชสูงสุด ~5 นาที (เดือนปัจจุบัน) / 1 วัน (เดือนที่ผ่านมา) |
| เกณฑ์ที่แสดงไม่ตรงกับที่แก้ | แก้ที่ `LOCATIONS` ใน code.gs เท่านั้น — หน้าเว็บรับเกณฑ์จาก API เอง |

## ดูแลชีท
`previewDuplicateRows` (นับแถวซ้ำ) → Make a copy ของชีท → `removeDuplicateRows` (ลบแถวซ้ำ เก็บแถวแรก)
