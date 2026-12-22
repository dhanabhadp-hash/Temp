/* ================================================================
   Service Worker — ระบบติดตามอุณหภูมิและความชื้นสัมพัทธ์ ห้องยา รพ.สบปราบ
   - แคชทรัพยากรstatic ใช้งานได้ออฟไลน์
   - กลยุทธ์แคช: Cache-first สำหรับหน้า/แอสเซต, Network-first สำหรับ API
   - แจ้งอัปเดตเมื่อมีเวอร์ชันใหม่
   ================================================================ */

const CACHE_NAME = "sabprab-temp-humidity-v1";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/manifest.json",
  "/icon-192.svg",
  "/icon-512.svg",
  "/icon-maskable.svg",
  "/apple-touch-icon.svg"
];

const API_PREFIX = "/api/";
const OFFLINE_FALLBACK = "/index.html";

// ติดตั้ง service worker และแคช static assets ทันที
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn("[SW] แคชบางรายการไม่สำเร็จ:", err);
      });
    })
  );
});

// เมื่อ activate: ควบคุมแท็บทั้งหมดทันที ลบแคชเก่า
self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((keys) => {
        return Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        );
      })
    ])
  );
});

// จับทุก request ที่ผ่าน service worker
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // ข้าม request ที่ไม่ใช่ http/https (เช่น chrome-extension)
  if (!url.protocol.startsWith("http")) return;

  // --- API: network-first, ถ้าเน็ตขาดใช้แคชเก่า (stale) ---
  if (url.pathname.startsWith(API_PREFIX)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const cloned = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, cloned));
          return response;
        })
        .catch(() => {
          return caches.match(request).then((cached) => {
            if (cached) return cached;
            return new Response(
              JSON.stringify({ error: "ไม่มีการเชื่อมต่ออินเทอร์เน็ต กรุณาลองใหม่เมื่อออนไลน์" }),
              { status: 503, headers: { "Content-Type": "application/json" } }
            );
          });
        })
    );
    return;
  }

  // --- หน้าเว็บและแอสเซต: cache-first ---
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (!response || response.status !== 200 || response.type === "opaque") {
          return response;
        }
        const cloned = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, cloned));
        return response;
      }).catch(() => {
        // offline fallback สำหรับหน้า HTML
        if (request.destination === "document" || request.headers.get("Accept")?.includes("text/html")) {
          return caches.match(OFFLINE_FALLBACK);
        }
        return new Response("ทรัพยากรนี้ไม่พร้อมใช้งานออฟไลน์", { status: 503 });
      });
    })
  );
});

// แจ้งหน้าเว็บเมื่อมี service worker เวอร์ชันใหม่พร้อมใช้งาน
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});
