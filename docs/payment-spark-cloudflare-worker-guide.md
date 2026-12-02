# Panduan Payment TandaIU — Firebase Spark + Cloudflare Workers Free + Midtrans Sandbox

Panduan ini mencakup arsitektur, konfigurasi rahasia, **lingkungan pengembangan lokal di Windows**, pemisahan level pengujian, deployment **Cloudflare Workers Free**, dan persiapan **EAS Build APK** — dengan **Firebase tetap 100% Spark Plan (gratis, tanpa Blaze/billing)** dan **Midtrans tetap Sandbox**.

---

## 1. Arsitektur Layanan Gratis

| Komponen | Layanan | Keterangan |
|---|---|---|
| Authentication | Firebase Auth (Spark) | Login praktikan/Asprak; frontend mengirim Firebase ID Token (`Bearer`) |
| Database | Cloud Firestore (Spark) | Read realtime di frontend; write transaksi & status hanya via Worker |
| Keamanan Database | Firestore Security Rules | Client dilarang menulis langsung ke `fines`, `payments`, `paymentLocks`, `paymentAuditLogs`, `paymentNotificationOutbox` |
| Backend Pembayaran | Cloudflare Workers Free | Verifikasi Firebase ID Token (RS256 JWKS Web Crypto) + Firestore REST API (OAuth2 Service Account) |
| Payment Gateway | Midtrans Sandbox | Snap API (`app.sandbox.midtrans.com`) & Core API (`api.sandbox.midtrans.com`) |
| Payment Webhook | Cloudflare Workers HTTPS | `POST /api/webhooks/midtrans` (SHA-512 Web Crypto + verifikasi silang Core API) |
| Push Notification | FCM HTTP v1 API | Dipicu lewat outbox idempoten (`paymentNotificationOutbox`) + retry terkelola |
| APK Android | Expo EAS Build | Hanya build APK/AAB Android, bukan backend |

> **Penting:** Folder `functions/` (Firebase Cloud Functions) **tidak di-deploy ke Production** agar Firebase tetap di Spark Plan. `functions/` tetap dipertahankan hanya untuk kompatibilitas pengujian lokal Firebase Emulator.

---

## 2. Struktur Folder `worker/`

```text
worker/
├── package.json                  # Skrip dev, dev:emulator, typecheck, build, test, deploy
├── tsconfig.json                 # TypeScript strict (Cloudflare Workers types)
├── tsconfig.build.json           # Kompilasi test Node 22/24
├── wrangler.toml                 # Konfigurasi default (Spark Production) + [env.emulator] (lokal)
├── .dev.vars.example             # Template secret lokal (TANPA credential asli)
├── src/
│   ├── index.ts                  # Router HTTP, CORS, error handler, scheduled() retry
│   ├── env.ts                    # Validasi env & guard anti-campur Emulator/Production
│   ├── errors.ts                 # Kode error seragam (kompatibel Firebase Functions)
│   ├── auth/firebaseJwt.ts       # Verifikasi Firebase ID Token (JWKS RS256 / Auth Emulator)
│   ├── google/oauth.ts           # Service Account PKCS#8 JWT -> OAuth2 access token (cached)
│   ├── firestore/
│   │   ├── codec.ts              # Encoder/decoder Firestore REST Value & FirestoreTimestamp
│   │   └── restClient.ts         # Firestore REST v1 (get, query, batch, transaksi ACID)
│   ├── payments/
│   │   ├── types.ts              # Tipe status denda & pembayaran, parser nominal IDR integer
│   │   ├── status.ts             # Pemetaan status Midtrans (settlement, capture, pending, expire, dll.)
│   │   ├── signature.ts          # Verifikasi SHA-512 webhook via Web Crypto API
│   │   ├── midtrans.ts           # Klien Snap & Core API Sandbox (guard anti Production key)
│   │   ├── fineTransitions.ts    # Transisi status denda tunggal & pembatalan izin (S4-AT-21A)
│   │   ├── applyStatus.ts        # Transaksi atomik payment + fine + lock + audit + outbox FCM
│   │   ├── createFinePayment.ts  # POST /api/payments/create
│   │   ├── verifyPayment.ts      # POST /api/payments/verify
│   │   └── midtransWebhook.ts    # POST /api/webhooks/midtrans
│   ├── domain/
│   │   ├── access.ts             # Otorisasi role Asprak & legacy asisten
│   │   ├── asprakAccess.ts       # POST /api/asprak/sync-access
│   │   ├── sessionControl.ts     # POST /api/sessions/open & /api/sessions/close (+ FCM)
│   │   └── reviewPermitDecision.ts # POST /api/permits/decision (+ pembatalan denda + FCM)
│   ├── notifications/fcm.ts      # FCM HTTP v1 + Mock Emulator + Outbox + Retry + token cleanup
│   └── utils/base64.ts           # Helper Web Standard (tanpa Node Buffer)
└── test/
    └── worker.test.ts            # Unit & contract test (JWT, OAuth2, SHA-512, 22 skenario)
```

---

## 3. Daftar Endpoint Cloudflare Worker

| Method & Path | Autentikasi | Fungsi |
|---|---|---|
| `GET /health` | Publik | Cek status Worker, mode Emulator/Production, Midtrans Sandbox, FCM mode |
| `POST /api/payments/create` | Firebase ID Token (`praktikan`) | Membuat transaksi Snap Sandbox dengan validasi ownership, nominal Firestore, & `paymentLocks` |
| `POST /api/payments/verify` | Firebase ID Token (`praktikan` pemilik) | Memverifikasi status aktual ke Midtrans Core API Sandbox & sinkronisasi Firestore |
| `POST /api/webhooks/midtrans` | Midtrans SHA-512 Signature + Core API | Menerima callback Midtrans secara idempoten, update atomik, audit log, & outbox FCM |
| `POST /api/asprak/sync-access` | Firebase ID Token (`asprak`) | Sinkronisasi indeks baca `asprakClassAccess` & `asprakScheduleAccess` |
| `POST /api/sessions/open` | Firebase ID Token (`asprak`/`asisten`) | Membuka sesi (`terjadwal` -> `dibuka`) + memicu notifikasi `session_opened` |
| `POST /api/sessions/close` | Firebase ID Token (`asprak`/`asisten`) | Menutup sesi (`dibuka` -> `ditutup`) + mencabut QR aktif |
| `POST /api/permits/decision` | Firebase ID Token (`asprak`/`asisten`) | Keputusan izin atomik + attendance `izin` + pembatalan denda (`S4-AT-21A`/`K-04`) + FCM `permit_result` |
| `POST /api/internal/notifications/retry` | Header `X-Internal-Secret` | Memproses ulang antrean `paymentNotificationOutbox` yang gagal (juga didukung Cron Trigger) |

---

## 4. Konfigurasi Variabel & Cloudflare Secrets

### 4.1. Frontend (`.env` / EAS Environment — TANPA secret)
Lihat [`.env.example`](../.env.example). Variabel kunci:
- `EXPO_PUBLIC_FIREBASE_*`: konfigurasi publik Firebase project (`demo-tandaiu-rules` saat Emulator, `presensi-praktikum-80d68` saat Production Spark).
- `EXPO_PUBLIC_USE_FIREBASE_EMULATOR`: `true` untuk Emulator lokal, `false` untuk Production Spark.
- `EXPO_PUBLIC_BACKEND_BASE_URL`:
  - Kosongkan jika memakai Firebase Functions Emulator (`httpsCallable`).
  - Isi `http://127.0.0.1:8787` (Web lokal) atau `http://<IP-LAN-LAPTOP>:8787` (APK dev di HP) saat memakai Cloudflare Worker lokal.
  - Isi `https://<nama-worker>.<subdomain>.workers.dev` saat Production Spark.
- **DILARANG** menaruh `MIDTRANS_SERVER_KEY`, `MIDTRANS_SIGNATURE_SECRET_KEY`, atau `FIREBASE_PRIVATE_KEY` di variabel `EXPO_PUBLIC_*`.

### 4.2. Backend Cloudflare Worker Secrets (diisi via `wrangler secret put` atau `worker/.dev.vars` lokal)

| Nama Secret | Wajib di Lokal (`--env emulator`)? | Wajib di Production? | Kegunaan |
|---|---|---|---|
| `MIDTRANS_SERVER_KEY` | Ya (Sandbox `SB-Mid-server-...`) | Ya (Sandbox `SB-Mid-server-...`) | Basic Auth ke Midtrans Snap API & Core API |
| `MIDTRANS_SIGNATURE_SECRET_KEY` | Ya (Sandbox) | Ya (Sandbox) | Verifikasi SHA-512 `signature_key` webhook masuk |
| `FIREBASE_CLIENT_EMAIL` | Tidak | Ya | Email Service Account GCP untuk Firestore REST & FCM HTTP v1 |
| `FIREBASE_PRIVATE_KEY` | Tidak | Ya | Private key PKCS#8 PEM (`-----BEGIN PRIVATE KEY-----...`) |
| `INTERNAL_CRON_SECRET` | Opsional | Opsional (disarankan) | Proteksi header `X-Internal-Secret` untuk endpoint retry outbox |

---

## 5. Panduan Konfigurasi Firebase Service Account & IAM (Gratis di Spark Plan)

Pembuatan Service Account **tidak memerlukan upgrade ke Blaze Plan**:

1. Buka [Firebase Console](https://console.firebase.google.com/) -> pilih project `presensi-praktikum-80d68`.
2. Masuk ke **Project Settings -> Service accounts -> Manage service account permissions** (membuka Google Cloud IAM).
3. Buat Service Account baru khusus Worker, mis. `tandaiu-worker`.
4. Berikan hanya **2 role least-privilege**:
   - **Cloud Datastore User** (`roles/datastore.user`) -> akses baca/tulis Firestore REST API.
   - **Firebase Cloud Messaging API Admin** (`roles/firebasecloudmessaging.admin`) -> kirim push notification lewat FCM HTTP v1.
5. Buka tab **Keys -> Add Key -> Create new key -> JSON**. Unduh file JSON secara lokal (JANGAN pernah commit ke Git!).
6. Ambil dua field dari file JSON tersebut untuk `wrangler secret put`:
   - `client_email` -> simpan ke secret `FIREBASE_CLIENT_EMAIL`
   - `private_key` -> simpan ke secret `FIREBASE_PRIVATE_KEY`
7. Hapus file JSON lokal setelah secret berhasil dipasang ke Cloudflare.

---

## 6. Panduan Menjalankan Seluruh Lingkungan Testing Lokal di Windows (Tanpa Deploy Worker)

Semua pengujian menggunakan **Firebase Emulator (`demo-tandaiu-rules`) + Cloudflare Worker Lokal (`127.0.0.1:8787`) + Midtrans Sandbox**. Firebase Production **tidak pernah disentuh**.

### Prasyarat
- Node.js 22+ & Java JDK 21+ (untuk Firebase Emulator)
- Dependensi terpasang:
  ```powershell
  npm install
  npm --prefix worker install
  ```
- Salin `worker/.dev.vars.example` menjadi `worker/.dev.vars`, lalu isi **hanya kunci Midtrans Sandbox** (`MIDTRANS_SERVER_KEY` dan `MIDTRANS_SIGNATURE_SECRET_KEY`) serta `INTERNAL_CRON_SECRET=local-dev-cron-secret`.

### Langkah Menjalankan (4 Terminal PowerShell di `D:\TandaIU`)

**Terminal 1 — Jalankan Firebase Emulator (`demo-tandaiu-rules`):**
```powershell
npx firebase-tools emulators:start --only auth,firestore,functions --project demo-tandaiu-rules
```
Pastikan Auth aktif di `127.0.0.1:9099` dan Firestore di `127.0.0.1:8080`.

**Terminal 2 — Jalankan Cloudflare Worker Lokal (Mode Emulator):**
```powershell
npm run worker:dev:emulator
```
Verifikasi Worker aktif dengan membuka `http://127.0.0.1:8787/health` (harus mengembalikan `"emulatorMode": true`, `"midtransEnvironment": "sandbox"`, `"fcmMode": "mock"`).

**Terminal 3 — (Opsional untuk menerima Webhook Midtrans Sandbox langsung ke Worker Lokal) Jalankan Cloudflare Tunnel:**
```powershell
cloudflared tunnel --url http://127.0.0.1:8787
```
Salin URL `https://<subdomain>.trycloudflare.com`, lalu tempelkan ke Midtrans Sandbox Dashboard -> *Settings -> Configuration -> Payment Notification URL*:
```text
https://<subdomain>.trycloudflare.com/api/webhooks/midtrans
```

**Terminal 4 — Jalankan Frontend (Expo Web / Android Dev Client) mengarah ke Worker Lokal + Emulator:**
- **Untuk Web di laptop:**
  ```powershell
  $env:EXPO_PUBLIC_USE_FIREBASE_EMULATOR='true'
  $env:EXPO_PUBLIC_FIREBASE_PROJECT_ID='demo-tandaiu-rules'
  $env:EXPO_PUBLIC_FIREBASE_EMULATOR_HOST='127.0.0.1'
  $env:EXPO_PUBLIC_BACKEND_BASE_URL='http://127.0.0.1:8787'
  $env:EXPO_PUBLIC_FIREBASE_API_KEY='demo-api-key'
  $env:EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN='demo-tandaiu-rules.firebaseapp.com'
  $env:EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET='demo-tandaiu-rules.appspot.com'
  $env:EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID='1234567890'
  $env:EXPO_PUBLIC_FIREBASE_APP_ID='1:1234567890:web:local-emulator'
  npx expo start --web --port 8083 --clear
  ```
- **Untuk APK Development di HP Android (satu jaringan Wi-Fi):**
  Ganti `127.0.0.1` pada `EXPO_PUBLIC_FIREBASE_EMULATOR_HOST` dan `EXPO_PUBLIC_BACKEND_BASE_URL` menjadi IP LAN laptop (mis. `192.168.1.10`), dan jalankan Worker dengan `--ip 0.0.0.0`:
  ```powershell
  npx --prefix worker wrangler dev --env emulator --port 8787 --ip 0.0.0.0
  ```

---

## 7. Pemisahan 3 Level Pengujian

### Level 1 — Pengujian Unit & Integrasi Lokal (Tanpa Koneksi Eksternal)
Menjalankan seluruh test suite lokal tanpa menyentuh Production maupun membuat transaksi Midtrans asli:
```powershell
npm run worker:test
npm --prefix functions test
npm test -- --watchAll=false --testPathIgnorePatterns='firestore\.rules\.test\.ts|firestore\.containment\.rules\.test\.ts'
npx tsc --noEmit
npx expo lint
```
Untuk Firestore Security Rules (butuh Firestore Emulator `127.0.0.1:8080`):
```powershell
$env:EXPO_PUBLIC_USE_RN_FETCH='1'; $env:FIRESTORE_EMULATOR_HOST='127.0.0.1:8080'
npx jest --runInBand --testTimeout=30000 src/__tests__/payment.rules.test.ts
```

### Level 2 — Pengujian Eksternal Midtrans Sandbox (Worker Lokal + Emulator)
Memastikan Terminal 1 (Emulator) dan Terminal 2 (`worker:dev:emulator`) aktif, lalu jalankan:
```powershell
npm run test:emulator:worker
```
Pengujian ini memverifikasi `/health`, Auth Emulator ID token, penolakan akses pengguna lain, pembuatan Snap Sandbox asli (nominal dari Firestore), anti-double-payment lock, verifikasi saat Snap ditutup sebelum bayar, penolakan signature webhook palsu, serta replay idempoten transaksi Sandbox.

### Level 3 — Pengujian Perangkat Android Sebenarnya (EAS APK + Real FCM)
1. Gunakan APK hasil EAS Build yang terhubung ke Cloudflare Worker (lokal LAN atau deployed `.workers.dev`).
2. Login dengan akun praktikan asli, izinkan notifikasi Android (agar `deviceTokens` terisi token FCM asli).
3. Tekan **Bayar Sekarang** secara manual, selesaikan pembayaran di Midtrans Sandbox (QRIS/VA simulator), kembali ke aplikasi, dan verifikasi:
   - Status pembayaran berubah menjadi `Berhasil` (`success`)
   - Status denda berubah menjadi `Lunas` (`paid`)
   - Riwayat & detail pembayaran menampilkan `order_id`, nominal, waktu bayar, dan metode pembayaran
   - Push notification Android (`Pembayaran denda berhasil`) muncul dan membuka halaman riwayat transaksi terkait.

---

## 8. Panduan Deployment Cloudflare Workers Free & Midtrans Sandbox

1. Login ke akun Cloudflare Free:
   ```powershell
   npx --prefix worker wrangler login
   ```
2. Pasang seluruh secrets (nilai tidak pernah masuk repo):
   ```powershell
   npx --prefix worker wrangler secret put MIDTRANS_SERVER_KEY
   npx --prefix worker wrangler secret put MIDTRANS_SIGNATURE_SECRET_KEY
   npx --prefix worker wrangler secret put FIREBASE_CLIENT_EMAIL
   npx --prefix worker wrangler secret put FIREBASE_PRIVATE_KEY
   npx --prefix worker wrangler secret put INTERNAL_CRON_SECRET
   ```
3. (Opsional) Jika menggunakan Expo Web di domain tertentu, isi `ALLOWED_ORIGINS` di `worker/wrangler.toml`. Jika ingin retry outbox FCM otomatis gratis, uncomment bagian `[triggers] crons = ["*/5 * * * *"]` (Cloudflare Workers Free mendukung hingga 5 Cron Triggers gratis).
4. Deploy Worker:
   ```powershell
   npm --prefix worker run deploy
   ```
   Catat URL HTTPS permanen hasil deploy, mis. `https://tandaiu-payment-worker.<subdomain>.workers.dev`.
5. Verifikasi health check:
   ```powershell
   curl https://tandaiu-payment-worker.<subdomain>.workers.dev/health
   ```
   Pastikan `"emulatorMode": false`, `"firebaseProjectId": "presensi-praktikum-80d68"`, `"midtransEnvironment": "sandbox"`, `"fcmMode": "fcm_v1"`.
6. Pasang **Payment Notification URL** di Midtrans Sandbox Dashboard (*Settings -> Configuration*):
   ```text
   https://tandaiu-payment-worker.<subdomain>.workers.dev/api/webhooks/midtrans
   ```

---

## 9. Panduan EAS Build APK Android Setelah Worker Siap

1. Set environment variable untuk profile build EAS (`preview` / `production` di EAS Dashboard atau `eas.json`):
   - `EXPO_PUBLIC_USE_FIREBASE_EMULATOR=false`
   - `EXPO_PUBLIC_FIREBASE_PROJECT_ID=presensi-praktikum-80d68`
   - `EXPO_PUBLIC_FIREBASE_API_KEY=...` (dan konfigurasi publik Firebase Spark lainnya)
   - `EXPO_PUBLIC_BACKEND_BASE_URL=https://tandaiu-payment-worker.<subdomain>.workers.dev`
   - Pastikan `google-services.json` tersedia di EAS secret/file untuk FCM Android.
2. Jalankan EAS Build APK:
   ```powershell
   npx eas-cli@latest build --platform android --profile preview
   ```
3. Instal APK di perangkat Android fisik dan lakukan pengujian manual Level 3.

---

## 10. Keterbatasan Paket Gratis & Mitigasi Jujur

1. **Batas 50 subrequest per request Cloudflare Workers Free**:
   - Transaksi pembayaran & notifikasi single-user (`payment_success`, `payment_failed`, `payment_action_required`, `permit_result`) hanya memakai ~5–10 subrequest -> **aman 100%**.
   - Broadcast kelas besar (`session_opened`) pada FCM HTTP v1 memakai 1 subrequest per token; Worker membatasi pengiriman maksimal **30 token per request** agar tidak pernah melebihi batas 50 subrequest. Jika satu kelas memiliki >30 perangkat aktif, sisanya dicatat di field `truncatedTokenCount` pada `paymentNotificationOutbox`.
2. **Delivery Notifikasi (`paymentNotificationOutbox`)**:
   - `ctx.waitUntil()` bukan durable queue. Oleh karena itu Worker menyimpan dokumen outbox idempoten (`paymentNotificationOutbox/{outboxId}`) di Firestore **di dalam transaksi yang sama** dengan perubahan status pembayaran.
   - Pengiriman langsung dilakukan segera setelah commit; jika gagal sementara, status tercatat `failed` dengan `nextRetryAt` (exponential backoff hingga 5 percobaan) dan dapat diproses ulang via Cloudflare Cron Trigger gratis (`scheduled()`) atau `POST /api/internal/notifications/retry`. Tanpa Cron Trigger aktif, retry tidak berjalan otomatis di latar belakang.
3. **Batas CPU 10 ms/request**:
   - Seluruh operasi kriptografi (RS256 JWKS, Service Account JWT, SHA-512 Midtrans) memakai **Web Crypto API native** + cache memori isolate untuk JWKS & OAuth2 access token agar waktu CPU aktif tetap di bawah batas 10 ms.
