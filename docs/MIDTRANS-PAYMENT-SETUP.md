# Panduan Integrasi & Pengujian Midtrans Sandbox — TandaIU (Sprint 4)

Dokumen ini menjelaskan konfigurasi, pengujian lokal, webhook, simulasi pembayaran Midtrans Sandbox, dan persyaratan deployment Firebase Cloud Functions untuk fitur pembayaran denda praktikum TandaIU (S4-SRS-21, S4-SRS-22, S4-SRS-23, S4-SRS-24, S4-SRS-27).

---

## 1. Mendapatkan Credential Midtrans Sandbox

1. Daftar atau masuk ke [Midtrans Dashboard](https://dashboard.midtrans.com/).
2. Pastikan environment pada sudut kiri atas dashboard berada di mode **Sandbox** (bukan Production).
3. Buka menu **Settings → Access Keys**.
4. Salin nilai dari tab **Payment**:
   - **Server Key** (diawali `SB-Mid-server-...`) — **HANYA untuk backend Cloud Functions** (`createFinePayment` & `verifyPayment`).
   - **Signature Secret Key** — **HANYA untuk backend Cloud Functions** (`midtransWebhook`, untuk verifikasi `signature_key` SHA-512).
   - **Client Key** (diawali `SB-Mid-client-...`) — kunci publik non-secret; opsional untuk frontend bila memakai Snap.js (tidak dipakai untuk Basic Auth API backend).

> **Keamanan (S4-SRS-27):** `MIDTRANS_SERVER_KEY` dan `MIDTRANS_SIGNATURE_SECRET_KEY` tidak boleh pernah diletakkan di `.env` root frontend, source code React Native, `app.json`, maupun variabel `EXPO_PUBLIC_*`.

---

## 2. Mengatur Environment Variables & Secrets

### A. Untuk Firebase Emulator (Lokal)

1. Buat `functions/.secret.local` (sudah diabaikan oleh `functions/.gitignore`):
   ```env
   MIDTRANS_SERVER_KEY=SB-Mid-server-xxxxxxxxxxxxxxxx
   MIDTRANS_SIGNATURE_SECRET_KEY=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   ```
2. Buat `functions/.env.local`:
   ```env
   MIDTRANS_CLIENT_KEY=SB-Mid-client-xxxxxxxxxxxxxxxx
   MIDTRANS_IS_PRODUCTION=false
   MIDTRANS_FINISH_URL=
   ```
3. (Opsional) Pada root `.env.local` frontend (hanya Client Key publik, JANGAN taruh Server Key/Signature Secret Key):
   ```env
   EXPO_PUBLIC_MIDTRANS_CLIENT_KEY=SB-Mid-client-xxxxxxxxxxxxxxxx
   ```

### B. Untuk Firebase Cloud Functions (Cloud / Blaze)

Simpan kedua secret backend menggunakan Firebase Secret Manager (terikat oleh `defineSecret('MIDTRANS_SERVER_KEY')` dan `defineSecret('MIDTRANS_SIGNATURE_SECRET_KEY')`):

```bash
firebase functions:secrets:set MIDTRANS_SERVER_KEY
firebase functions:secrets:set MIDTRANS_SIGNATURE_SECRET_KEY
```

Untuk variabel non-secret (`MIDTRANS_IS_PRODUCTION=false`, `MIDTRANS_CLIENT_KEY`, `MIDTRANS_FINISH_URL`), simpan pada `functions/.env.<project-id>`.

---

## 3. Menjalankan Backend & Firebase Emulator

Pastikan **Java 21+** (sesuai syarat `scripts/start-firebase-emulators.ps1` dan JAR Cloud Firestore Emulator) serta `npx`/`firebase-tools` tersedia, lalu jalankan:

```bash
# Build Functions dan jalankan unit test backend
npm --prefix functions run build
npm --prefix functions test

# Jalankan Firebase Emulator (Auth, Firestore, Functions)
npm run emulators
# atau langsung dari folder functions:
npm --prefix functions run serve
```

Untuk menjalankan aplikasi Expo terhubung ke Emulator lokal:

```bash
npm run start:emulator
```

---

## 4. Mengatur URL Webhook Midtrans

Endpoint HTTP webhook yang disediakan backend adalah **`midtransWebhook`** (region `us-central1`).

- **Format URL Cloud Functions (Blaze):**
  ```text
  https://us-central1-<FIREBASE_PROJECT_ID>.cloudfunctions.net/midtransWebhook
  ```
- **Format URL Emulator Lokal (untuk uji webhook dengan tunnel):**
  1. Jalankan emulator Functions pada port `5001`.
  2. Ekspos port `5001` dengan HTTPS tunnel (mis. `ngrok http 5001` atau `cloudflared tunnel --url http://127.0.0.1:5001`).
  3. URL webhook menjadi:
     ```text
     https://<tunnel-domain>/<FIREBASE_PROJECT_ID>/us-central1/midtransWebhook
     ```
- **Konfigurasi di Midtrans Dashboard Sandbox:**
  1. Buka **Settings → Configuration**.
  2. Isi **Payment Notification URL** dengan URL `midtransWebhook` di atas.
  3. Klik **Update**.

Backend secara otomatis:
- Memverifikasi `signature_key` menggunakan formula resmi Midtrans `SHA512(order_id + status_code + gross_amount + signature_secret_key)` dengan `MIDTRANS_SIGNATURE_SECRET_KEY` (terpisah dari `MIDTRANS_SERVER_KEY`).
- Mencocokkan `gatewayOrderId` dan nominal terhadap `payments.amount` dan `fines.amount` (`currency=IDR`).
- Menangani webhook berulang secara idempotent (`duplicate: true`) dan mencatat audit log tanpa menyimpan secret.
- Menolak mengaktifkan kembali tagihan yang sudah `cancelled` karena persetujuan izin.

---

## 5. Menjalankan Simulasi Pembayaran Midtrans Sandbox

1. Pastikan terdapat dokumen tagihan pada koleksi `fines/{sessionId}_{uid}` berstatus `unpaid` milik akun praktikan yang login (dibuat otomatis oleh modul presensi/keterlambatan atau melalui seed emulator).
2. Masuk sebagai praktikan di aplikasi TandaIU, buka **Tagihan → Rincian Tagihan**, lalu tekan **Bayar Sekarang**.
3. Backend `createFinePayment` membuat order unik (`TND-...`), meminta Snap Token ke `https://app.sandbox.midtrans.com/snap/v1/transactions`, lalu frontend membuka halaman Snap Sandbox.
4. Pilih metode pembayaran (mis. **Virtual Account BCA/BNI** atau **QRIS**) dan salin nomor VA / kode pembayaran.
5. Buka [Midtrans Sandbox Payment Simulator](https://simulator.sandbox.midtrans.com/), pilih metode pembayaran yang sama, masukkan nomor VA / kode pembayaran, lalu selesaikan pembayaran.
6. Midtrans mengirim callback ke `midtransWebhook` **dan/atau** pengguna menekan **Periksa Status** di aplikasi yang memanggil `verifyPayment` ke `https://api.sandbox.midtrans.com/v2/{order_id}/status`.
7. Verifikasi hasil:
   - `payments/{paymentId}.status` berubah menjadi `success`.
   - `fines/{sessionId}_{uid}.status` berubah menjadi `paid`.
   - `paymentLocks/{fineId}` terhapus otomatis.
   - `paymentAuditLogs` mencatat jejak perubahan status.
   - Halaman **Riwayat Pembayaran** menampilkan transaksi persisten meski aplikasi ditutup dan dibuka ulang.

---

## 6. Persyaratan Deployment Firebase Functions (Blocker K-05)

- **Firebase Spark (gratis) tidak dapat men-deploy Cloud Functions** maupun mengakses egress eksternal ke API Midtrans.
- Deployment `createFinePayment`, `verifyPayment`, `midtransWebhook`, `reviewPermitDecision`, `openSession`, `closeSession`, dan `syncAsprakAccess` ke Google Cloud memerlukan proyek Firebase pada paket **Blaze (pay-as-you-go)**.
- Sesuai **Keputusan Terbuka K-05** pada `SRS.md`, paket billing tidak diubah secara otomatis. Jika tim memilih alternatif hosting Node.js gratis terbatas (Pilihan B pada SRS Bagian 9), diperlukan keputusan PM mengenai verifikasi token Firebase, HTTPS webhook, dan batas uptime.
