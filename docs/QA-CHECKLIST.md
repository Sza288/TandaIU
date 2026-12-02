# QA Checklist Manual — TandaIU (Android)

Checklist verifikasi manual di perangkat Android setelah build EAS (development/preview/production) dan deployment Worker/Hosting.

## Prasyarat Sebelum Uji Perangkat
- [ ] `google-services.json` tersedia di root proyek (atau via EAS secret `GOOGLE_SERVICES_JSON`).
- [ ] `EXPO_PUBLIC_BACKEND_BASE_URL` mengarah ke URL HTTPS Cloudflare Worker Production yang sudah dideploy ulang (memuat `/api/sessions/open`, `/api/sessions/close`, `/api/sessions/qr/issue`, `/api/sessions/qr/revoke`, `/api/attendances/cancel`).
- [ ] `public/.well-known/assetlinks.json` telah diisi SHA-256 signing certificate asli (ambil via `eas credentials -p android` atau Google Play Console → App signing) lalu di-build dan dideploy ke Firebase Hosting (`https://presensi-praktikum-80d68.web.app/.well-known/assetlinks.json` mengembalikan `200 OK` dan `Content-Type: application/json`).
- [ ] Aplikasi di-build ulang menggunakan EAS (`eas build -p android ...`) karena `intentFilters` mengubah konfigurasi native Android (Expo Go tidak cukup).

---

## 1. Peran Aslab
- [ ] **Beranda & Navigasi**: Login sebagai Aslab → masuk ke `/aslab`, terlihat menu ikon **Kelola**, **Distribusi**, **Data Lab**, **Enrollment**, **Transfer**.
- [ ] **Kelola Praktikum (`/assistant/manage`)**:
  - [ ] Dapat membuka tab **Kelas**, **Jadwal**, **Sesi**.
  - [ ] Tambah, ubah, dan hapus **Kelas** berhasil tersimpan di Firestore.
  - [ ] Tambah, ubah, dan hapus **Jadwal** serta **Generate Sesi** berhasil membuat dokumen `sessions`.
  - [ ] Tambah, ubah, dan hapus **Sesi** (status `terjadwal`) berhasil.
- [ ] **Laboratorium & Anggota**: Tambah/ubah laboratorium, kelola anggota lab, transfer anggota, dan impor CSV berfungsi.
- [ ] **Enrollment**: Tambah/kelola enrollment praktikan per kelas berfungsi.
- [ ] **Riwayat & Laporan (`/aslab/history`)**: Keempat tab (**Denda**, **Statistik**, **Kehadiran**, **Audit**) tampil dengan data aktual; filter, sorting, detail denda (`/aslab/fine/[fineId]`), serta ekspor CSV & PDF berfungsi.

---

## 2. Peran Asprak / Asisten
- [ ] **Pembatasan Kelola**: Login sebagai Asprak/Asisten → ikon **Kelola** tidak tampil di Beranda; tombol **Pindah Jadwal** tidak tampil di detail sesi maupun detail jadwal; akses langsung ke `/assistant/manage` ditolak dan diarahkan kembali ke `/assistant`.
- [ ] **Daftar Sesi & Penugasan**:
  - [ ] Asprak dengan `asprakAssignments` aktif melihat daftar sesi kelas/jadwal yang ditugaskan.
  - [ ] Asprak tanpa penugasan melihat pesan jelas (*"Akun Asprak belum memiliki penugasan kelas atau jadwal aktif..."*), bukan *"Sesi tidak ditemukan"*.
- [ ] **Buka & Tutup Sesi**:
  - [ ] Menekan **Buka sesi** mengubah status sesi menjadi `dibuka` (jika Worker endpoint tidak ada, tampil pesan layanan tidak ditemukan, bukan *"Sesi tidak ditemukan"*).
  - [ ] Menekan **Tutup sesi** mengubah status menjadi `ditutup` dan mencabut QR aktif.
- [ ] **QR Presensi**:
  - [ ] Asprak dengan assignment aktif berhasil menerbitkan QR (tanpa error `permission-denied`), QR menampilkan URL `https://presensi-praktikum-80d68.web.app/praktikan/qr-checkin?...` dan diperbarui otomatis sebelum 2 menit.
  - [ ] Mencabut QR dan membatalkan presensi praktikan berhasil.
- [ ] **Monitoring, Izin, Rekap, Ulasan**: Monitoring presensi realtime memperbarui status hadir/terlambat, review izin menyetujui/menolak dengan benar, rekap & ulasan terbaca.

---

## 3. Peran Praktikan
- [ ] **Autentikasi & Jadwal**: Login/registrasi berjalan normal; jadwal mingguan & daftar sesi menampilkan kelas yang di-enroll; akses ke `/aslab/*` dan `/assistant/manage*` ditolak.
- [ ] **Presensi QR (Otomatis)**:
  - [ ] Memindai QR lewat kamera bawaan Android membuka aplikasi TandaIU (App Link), bukan browser.
  - [ ] Memindai QR lewat scanner di dalam app maupun kamera HP otomatis mencatat presensi tanpa menekan tombol, lalu mengarahkan ke dashboard dengan pesan sukses.
  - [ ] Memindai ulang pada sesi yang sama menampilkan pesan *"Kamu sudah melakukan presensi pada sesi ini."* (bukan error mentah).
- [ ] **Presensi Link (Manual via WhatsApp)**:
  - [ ] Membuka `https://presensi-praktikum-80d68.web.app/praktikan/attendance?sessionId=...` di HP dengan app terpasang langsung membuka halaman presensi di dalam app (jika belum login, setelah login tetap kembali ke `sessionId` tersebut).
  - [ ] Membuka URL yang sama di browser tanpa app menampilkan halaman *"Buka di aplikasi TandaIU"* dengan tombol `presensipraktikum://...` dan tidak menjalankan presensi di web.
- [ ] **Izin, Denda & Pembayaran, Riwayat, Ulasan, Maps**:
  - [ ] Pengajuan izin & detail izin berjalan.
  - [ ] Halaman **Tagihan** (`/praktikan/fines`) & **Riwayat Pembayaran** (`/praktikan/payments` lewat Profil) memuat data realtime dan checkout Midtrans Sandbox dapat dimulai.
  - [ ] Riwayat presensi, ulasan, dan peta laboratorium tampil tanpa error.

---

## 4. Uji Push Notification Android
- [ ] **Izin & Registrasi**: Saat pertama login di Android 13+, dialog izin notifikasi muncul; setelah diizinkan, token FCM tercatat di `deviceTokens` Firestore; saat logout token dihapus.
- [ ] **Foreground**: Kirim notifikasi uji (buka sesi oleh Asprak / keputusan izin / denda / status pembayaran, atau dari Firebase Console dengan `data.type`) saat app terbuka → notifikasi tampil di atas layar.
- [ ] **Background**: Tekan notifikasi saat app di background → membuka halaman tujuan yang sesuai (`session_opened` → detail sesi, `permit_result` → detail izin, `fine_created` → detail tagihan, `payment_*` → riwayat pembayaran).
- [ ] **Cold Start (App Mati)**: Tutup paksa app, kirim notifikasi, lalu tekan → app terbuka dan langsung menavigasi ke halaman tujuan.
- [ ] **Belum Login (Deferred Tap)**: Logout, kirim notifikasi, tekan notifikasi → diminta login; setelah login selesai, otomatis melanjutkan ke halaman tujuan notifikasi.
