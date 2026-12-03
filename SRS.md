# SRS TandaIU - Sprint 1 sampai Sprint 4 (Dokumen Terpadu)

**Status:** Gabungan baseline Sprint 1, Sprint 2, Sprint 3, dan Sprint 4 versi revisi PIC (29 November 2026) **Tanggal penggabungan:** 1 Desember 2026 **Tujuan:** Satu acuan lengkap untuk tim dan AI coding assistant. Bagian IV (Sprint 4) memakai versi revisi dan menggantikan Bagian IV pada SRS terpadu 27 November 2026.

## Panduan memakai dokumen ini

1. **Prioritas jika ada konflik:** Sprint 4 revisi > Sprint 3 > Sprint 2 > Sprint 1. Sprint baru memperluas sprint lama, bukan menghapusnya; fitur lama harus tetap kompatibel.
2. **Kode kebutuhan:**
   - Sprint 1: `FR-xx`, `UI-xx`, `NFR-xx`, `AT-xx`
   - Sprint 2: `SRS-01` s.d. `SRS-16`
   - Sprint 3: `S3-SRS-xx`, `S3-NFR-xx`, `S3-AT-xx`
   - Sprint 4: `S4-SRS-xx`, `S4-UI-xx`, `S4-AT-xx`, keputusan terbuka `K-xx`
3. **Kepemilikan file:** setiap file punya satu pemilik (Bagian IV §12). Jangan mengedit file milik PIC lain; ajukan kebutuhan lewat kontrak/interface.
4. **Jangan menebak keputusan terbuka** (K-01 s.d. K-06 di Bagian IV §19). Tandai sebagai blocker.
5. **Path bertanda _direncanakan_** belum tentu ada. Verifikasi struktur repository sebelum membuat file.
6. **Batasan prototipe Sprint 1** (data lokal, tanpa login) hanya berlaku pada Sprint 1. Sprint 2 dst. memakai Firebase.
7. **Lampiran** di akhir dokumen mencatat asumsi yang mengikuti perilaku kode Sprint 3.

### Glosarium

| Istilah                         | Arti                                                                                                       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Asisten                         | Role lama (`asisten`/`assistant`). Sprint 4 memecahnya menjadi Aslab dan Asprak; tidak dimigrasi otomatis. |
| Aslab                           | Asisten laboratorium. Mengelola laboratorium, anggota, enrollment, dan dashboard dalam scope-nya.          |
| Asprak                          | Asisten praktikum. Mengelola kelas, jadwal, sesi, presensi, dan izin yang ditugaskan.                      |
| Praktikan                       | Mahasiswa peserta praktikum.                                                                               |
| Sesi                            | Pelaksanaan satu jadwal; status `terjadwal` → `dibuka` → `ditutup`.                                        |
| Enrollment                      | Keikutsertaan mahasiswa pada kelas praktikum (`enrollments/{classId}_{uid}`).                              |
| Penugasan Asprak                | Penugasan Asprak per kelas (`asprakAssignments/{classId}_{uid}`, maksimal 2 Asprak aktif per kelas).       |
| Fine / tagihan / bill / invoice | Entitas denda yang sama: dokumen `fines/{sessionId}_{uid}`.                                                |
| Payment                         | Transaksi gateway (Midtrans), dokumen `payments/{paymentId}`, terpisah dari fine.                          |

### Tim lintas sprint

| Nama                  | NIM            | Sprint 1                 | Sprint 2              | Sprint 3                                 | Sprint 4                                              |
| --------------------- | -------------- | ------------------------ | --------------------- | ---------------------------------------- | ----------------------------------------------------- |
| Olivia Oktaviani      | 24060124120050 | Fondasi, state, navigasi | Presensi realtime     | Project Manager                          | Sesi Asprak, izin, tagihan, Midtrans                  |
| Husni Ulyaa Khanifah  | 24060124120021 | Daftar/detail sesi       | Auth & role           | Presensi lokasi, validasi backend, rekap | Project Manager                                       |
| Nabila Kayla Rafa     | 24060124120022 | Buka/tutup, rekap        | Project Manager       | Maps & info aktivitas                    | Aslab, laboratorium, dashboard                        |
| Nadia Azura Nurhaniya | 24060124120019 | Presensi, riwayat        | CRUD & Security Rules | Push notification                        | Presensi, keterlambatan, tagihan, notifikasi          |
| Khanza Qaila          | 24060124120011 | Project Manager          | Izin & AI-sentimen    | Laboratorium & relasi sesi               | Enrollment/Asprak/transfer per kelas, history keuangan |

_Catatan administrasi:_ NIM Nabila pada naskah Sprint 1 tertulis 13 digit (`2406012412002`), dikoreksi menjadi `24060124120022`. Perlu konfirmasi dengan yang bersangkutan.

---

# BAGIAN I - SPRINT 1 (Baseline Prototipe)

**Acuan:** SRS v1.0, 21 Oktober 2026. Prototipe React Native (Expo + TypeScript + Expo Router), Android sebagai perangkat demo utama.

## 1. Tujuan dan ruang lingkup

Asisten membuka/menutup sesi praktikum dan memantau presensi. Praktikan melihat jadwal, presensi, dan riwayat kehadiran. Dua sudut pandang dipilih lewat pemilihan peran pada satu aplikasi. Target: selesai maksimal H+4 setelah kegiatan praktikum.

**Batasan Sprint 1:**

- Data jadwal, sesi, praktikan bersifat lokal/dummy (React state). Boleh kembali ke kondisi awal saat aplikasi dimuat ulang.
- Tanpa server, basis data, login sungguhan, atau sinkronisasi antarperangkat.
- Peran dipilih dalam aplikasi; praktikan dipilih dari data dummy agar identitas konsisten.
- Status sesi langsung tercermin pada layar yang memakai state yang sama.

**Di luar ruang lingkup:** autentikasi/otorisasi produksi, GPS/QR, bukti foto, persetujuan izin/sakit, ekspor laporan, notifikasi, administrasi jadwal, backend, sinkronisasi realtime.

## 2. Asumsi kerja

1. Expo + React Native + TypeScript + Expo Router; Android demo utama.
2. Sesi `ditutup` tidak dapat dibuka lagi. Alur: `terjadwal` → `dibuka` → `ditutup`.
3. Data awal minimal: dua sesi dan dua praktikan.
4. Waktu hadir diambil dari jam perangkat saat konfirmasi, disimpan sebagai ISO timestamp, ditampilkan format lokal.
5. Asisten demo satu identitas dummy; praktikan memilih identitas sebelum masuk.

## 3. Alur navigasi

```
Pemilihan peran
├─ Asisten → Daftar jadwal → Detail sesi → Buka/Tutup sesi
│                                   └→ Rekap presensi
└─ Praktikan (pilih identitas) → Daftar jadwal → Detail sesi → Presensi
                                             └→ Riwayat pribadi
```

Navigasi harus bisa kembali dan ganti peran. State sesi tetap ada saat ganti peran. Tombol dan judul mengikuti peran.

## 4. Kebutuhan fungsional

| ID    | PIC    | Kebutuhan                                                                 | Kriteria penerimaan                                                                             |
| ----- | ------ | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| FR-01 | Olivia | Pilih sudut pandang asisten/praktikan; praktikan memilih identitas dummy. | Memilih peran membuka halaman tepat; identitas aktif terlihat; aksi mengikuti peran baru.       |
| FR-02 | Husni  | Daftar jadwal untuk kedua peran.                                          | Item menampilkan praktikum, kelas, waktu, status sesi; menekan item membuka detail yang sesuai. |
| FR-03 | Husni  | Detail sesi untuk kedua peran.                                            | Menampilkan praktikum, kelas, waktu, status, aksi sesuai peran dan status.                      |
| FR-04 | Nabila | Asisten membuka sesi `terjadwal`.                                         | Ada konfirmasi; setelah setuju status `dibuka`; batal tidak mengubah status.                    |
| FR-05 | Nabila | Asisten menutup sesi `dibuka`.                                            | Ada konfirmasi; status `ditutup`; presensi nonaktif; tidak bisa dibuka lagi.                    |
| FR-06 | Nadia  | Praktikan presensi hanya saat sesi `dibuka`.                              | Konfirmasi, umpan balik berhasil; catatan memuat `sessionId`, `praktikanId`, waktu hadir.       |
| FR-07 | Nadia  | Cegah presensi ganda.                                                     | Aksi kedua nonaktif/ditolak; catatan tetap satu; praktikan lain tetap bisa presensi.            |
| FR-08 | Nabila | Rekap sederhana per sesi untuk asisten.                                   | Daftar hadir + waktu; jumlah sesuai catatan unik.                                               |
| FR-09 | Nadia  | Praktikan melihat riwayat sendiri.                                        | Hanya catatan identitas aktif.                                                                  |
| FR-10 | Husni  | Keadaan kosong dan petunjuk jelas.                                        | Daftar/rekap/riwayat kosong dan alasan presensi tidak tersedia terlihat.                        |
| FR-11 | Olivia | Form/pilihan, modal konfirmasi/informasi, navigasi.                       | Buka/tutup/presensi minta konfirmasi; batal dan kembali bekerja.                                |
| FR-12 | Olivia | Perubahan data lokal merender ulang layar terkait.                        | Daftar/detail/rekap/riwayat menampilkan nilai terbaru tanpa reload.                             |

### Aturan bisnis dan transisi

| Kondisi awal              | Aksi                 | Hasil                               |
| ------------------------- | -------------------- | ----------------------------------- |
| `terjadwal`               | Asisten buka sesi    | `dibuka`                            |
| `dibuka`                  | Asisten tutup sesi   | `ditutup`                           |
| `terjadwal`/`ditutup`     | Praktikan presensi   | Ditolak, tidak ada catatan          |
| `dibuka`, belum hadir     | Praktikan konfirmasi | Satu catatan baru, waktu perangkat  |
| `dibuka`, sudah hadir     | Praktikan ulang      | Ditolak, catatan awal tidak berubah |
| Status lain/aksi berulang | Buka/tutup           | Tidak mengubah status               |

Pemeriksaan aturan dilakukan pada **fungsi pengubah state**, bukan hanya menonaktifkan tombol.

## 5. Kontrak data

```ts
type SessionStatus = "terjadwal" | "dibuka" | "ditutup";
type PracticumSession = {
  id: string;
  practicumName: string;
  className: string;
  startsAt: string;
  endsAt: string;
  status: SessionStatus;
};
type Praktikan = { id: string; name: string; studentCode?: string };
type Attendance = {
  sessionId: string;
  praktikanId: string;
  attendedAt: string;
};
```

State: `sessions`, `praktikans`, `attendances`, `activeRole`, `activePraktikanId`. Mutasi: `openSession(id)`, `closeSession(id)`, `checkIn(sessionId, praktikanId)`, masing-masing mengembalikan `{ ok, reason }`. Rekap dan riwayat diturunkan dari `attendances`, bukan salinan terpisah. Identitas praktikan memakai ID stabil, bukan nama.

## 6. UI dan kualitas

| ID     | Kebutuhan                                                                            | PIC           |
| ------ | ------------------------------------------------------------------------------------ | ------------- |
| UI-01  | Flexbox; terbaca pada layar Android kecil dan lebar, potret, tanpa teks terpotong.   | Husni         |
| UI-02  | Gaya konsisten (`StyleSheet.create`/pola terpusat); warna status disertai teks.      | Husni         |
| UI-03  | Tombol aksi utama jelas, berlabel; kondisi nonaktif disertai alasan.                 | Husni         |
| UI-04  | Waktu hadir format lokal konsisten.                                                  | Olivia        |
| NFR-01 | Jalan lokal di Android (`npm install`, `npx expo start`) tanpa jaringan.             | Olivia        |
| NFR-02 | Perubahan state langsung terlihat.                                                   | Olivia        |
| NFR-03 | Tidak crash pada daftar kosong, identitas belum dipilih, batal modal, aksi berulang. | Pemilik layar |

## 7. Skenario uji Sprint 1

| ID    | Langkah                                     | Hasil                                            | Cakupan       |
| ----- | ------------------------------------------- | ------------------------------------------------ | ------------- |
| AT-01 | Asisten → daftar → detail sesi terjadwal    | Data cocok                                       | FR-01–03      |
| AT-02 | Buka sesi; batal sekali, lalu konfirmasi    | Batal tidak mengubah; konfirmasi jadi `dibuka`   | FR-04, 11–12  |
| AT-03 | Praktikan A → detail → presensi             | Konfirmasi, waktu hadir, pesan berhasil          | FR-01, 06, 12 |
| AT-04 | A presensi lagi                             | Tidak ada catatan kedua                          | FR-07         |
| AT-05 | Asisten → rekap                             | A muncul sekali dengan waktu                     | FR-08, 12     |
| AT-06 | Praktikan B lihat riwayat, presensi         | Riwayat B tidak memuat A                         | FR-06, 09     |
| AT-07 | Asisten tutup sesi; praktikan buka detail   | `ditutup`, presensi tidak tersedia, alasan jelas | FR-05, 06, 12 |
| AT-08 | Sesi terjadwal, rekap/riwayat/daftar kosong | Pesan kosong, tidak crash                        | FR-10, NFR-03 |
| AT-09 | Dua ukuran layar Android                    | Konten terbaca, tombol bisa ditekan              | UI-01–03      |

**Definisi selesai:** FR-01–12 dan AT-01–09 lulus pada demo Android, `npm install` + `npx expo start` berjalan, tidak ada crash alur utama. Kebutuhan yang belum lulus dicatat dengan alasan, tidak dihapus diam-diam.

## 8. Pembagian file Sprint 1

| Area                                                                              | Pemilik |
| --------------------------------------------------------------------------------- | ------- |
| `src/types/`, `src/data/`, `src/state/`, `src/app/_layout.tsx`, layar pilih peran | Olivia  |
| `src/features/schedule/`, layar daftar/detail, komponen kartu/status              | Husni   |
| `src/features/assistant/`, rekap, modal buka/tutup                                | Nabila  |
| `src/features/praktikan/`, riwayat, modal/aksi presensi                           | Nadia   |

Jadwal kerja: minggu persiapan (sepakati kontrak) → H (kerangka) → H+1 (FR-01/02/03, modal, presensi terhubung) → H+2 (FR selesai) → H+3 (integrasi, AT-01–09) → H+4 (perbaikan akhir, demo). Urutan demo: asisten buka sesi → praktikan A presensi → asisten lihat rekap → asisten tutup sesi → cegah presensi ganda → riwayat B → keadaan kosong.

---

# BAGIAN II - SPRINT 2 (Auth, CRUD, Presensi Realtime, Izin + AI)

**Periode:** 13–17 November 2026 (berakhir 23:59 WIB). Firebase Auth + Firestore menggantikan data lokal Sprint 1.

## 1. Tim dan branch

| Programmer | Fokus                                   | Branch                               |
| ---------- | --------------------------------------- | ------------------------------------ |
| Husni      | Auth & role                             | `feature/sprint-2-auth-role`         |
| Olivia     | Presensi realtime                       | `feature/sprint-2-presensi-realtime` |
| Nadia      | CRUD kelas/jadwal/sesi + Security Rules | `feature/sprint-2-crud-praktikum`    |
| Khanza     | Izin + AI-sentimen                      | `feature/sprint-2-izin-ai`           |

Target: semua fitur selesai 17 Nov 23:59 WIB; CI hijau (`npm test`, `npx expo lint`, `npx expo doctor`); tag `sprint-2-complete`.

## 2. Data dummy (single source of truth)

Semua modul mengambil data dari file berikut; jangan hardcode nilai lain.

| File                            | Isi                                                                                                            |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `src/data/assistantIdentity.ts` | `{ name: 'Lily Collins', studentCode: '24060124123450', role: 'assistant' }`                                   |
| `src/data/praktikans.ts`        | Praktikan dummy, mis. `p1` Andi Pratama (`24060124120001`, smt 3), `p2` Budi Santoso (`24060124120002`, smt 1) |
| `src/data/dosen.ts`             | `dos-01` Nurul Hidayati, S.Kom., M.Kom.; `dos-02` Dimas Setiawan, S.Kom., M.Cs.                                |
| `src/data/courses.ts`           | Sama dengan Sprint 1                                                                                           |
| `src/data/sessions.ts`          | `s5` Struktur Data C1 (`dibuka`), `s6` Manajemen Basis Data B2 (`terjadwal`), tanggal 2026-10-27               |
| `src/data/attendances.ts`       | `[]`                                                                                                           |
| `src/data/permits.ts`           | `perm-01` (s5, p1, alasan demam, sentimen positif, `pending`)                                                  |

## 3. Helper/kontrak (read-only, dikelola PM)

- **`src/lib/firebase.ts`:** `initializeApp` dengan env `EXPO_PUBLIC_FIREBASE_*`; ekspor `auth` dan `db`. Semua modul mengimpor dari sini.
- **`src/lib/currentSession.ts`:** `getCurrentUser(): CurrentUser { uid, name, email, role: 'assistant' | 'praktikan', studentCode? }`. Mengembalikan user Firebase bila ada (role sementara `praktikan`), jika tidak mock `p1`. Role asli harus dibaca dari `users/{uid}`; hanya fungsi ini yang diubah saat auth nyata siap.
- **`src/lib/aiClient.ts`:** `analyzeSentiment(text): Promise<'positif'|'netral'|'negatif'>`. Memanggil API bila `FAKE_API_URL` terisi; jika gagal/kosong, fallback kata kunci (bagus/jelas/senang → positif; kecewa/sulit/buruk → negatif; lainnya netral) dengan latensi simulasi 600 ms. Hanya Khanza yang memanggilnya di `permitService.ts`.

## 4. Isolasi folder

| Area                                                                                                               | Pemilik                 |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| `src/app/auth/`, `src/features/auth/`, `src/services/authService.ts`                                               | Husni                   |
| `src/app/assistant/manage/`, `src/features/crud/`, `src/services/practicumService.ts`                              | Nadia                   |
| `src/app/assistant/attendance/`, `src/features/attendance/`, `src/services/attendanceService.ts`                   | Olivia                  |
| `src/app/assistant/permits/`, `src/app/praktikan/permit/`, `src/features/permit/`, `src/services/permitService.ts` | Khanza                  |
| `src/lib/*`, `src/data/*`                                                                                          | PM (read-only bagi dev) |

Aturan: hanya pemilik folder yang mengedit. `_layout.tsx` hanya diubah PM pada Day 0.

## 5. Kebutuhan fungsional Sprint 2

### Husni - Auth & Role

| Kode   | User story                                                                                        |
| ------ | ------------------------------------------------------------------------------------------------- |
| SRS-01 | Pengguna registrasi (email, password, nama, peran praktikan/asisten); tersimpan di `users/{uid}`. |
| SRS-02 | Login email+password; diarahkan ke dashboard sesuai peran.                                        |
| SRS-03 | Logout; kembali ke login.                                                                         |
| SRS-04 | Semua layar kecuali `/auth/*` menolak akses bila belum login atau role tidak cocok (guard).       |

Deliverable: `firebase.ts`, UI `src/app/auth/*`, `ProtectedRoute.tsx`, `authService.ts` (signIn, signUp, signOut), unit test `auth.*`. Acceptance: `users/{uid}` berisi `{uid, name, email, role, studentCode}`; guard sesuai role; logout ke `/auth/login`; test dan lint bersih.

### Nadia - CRUD & Security

| Kode   | User story                                                                             |
| ------ | -------------------------------------------------------------------------------------- |
| SRS-05 | Asisten CRUD kelas, jadwal, sesi.                                                      |
| SRS-06 | Saat membuat sesi wajib memilih dosen pengampu (Nurul Hidayati atau Dimas Setiawan).   |
| SRS-07 | Security rules: write hanya `role=="assistant"`; read untuk semua user terautentikasi. |

Deliverable: `src/types/praktikum.ts`, hooks `useClasses/useSchedules/useSessions` (`onSnapshot`), UI `manage/*`, `firestore.rules`, test `crud.*`. Acceptance: CRUD tanpa error; praktikan hanya read (write ditolak rules); realtime lintas client; rules lulus `firebase emulators:exec "npm test"`.

### Olivia - Presensi Realtime

| Kode   | User story                                                             |
| ------ | ---------------------------------------------------------------------- |
| SRS-08 | Asisten membuka (`dibuka`) dan menutup (`ditutup`) sesi.               |
| SRS-09 | Praktikan presensi satu kali pada sesi `dibuka`.                       |
| SRS-10 | Semua pihak melihat rekap realtime (nama, waktu, status) tanpa reload. |
| SRS-11 | Sistem menolak presensi ganda.                                         |

Deliverable: `attendanceService.ts` (open/close, check-in, listener), UI `assistant/attendance/*` dan `praktikan/attendance.tsx`, `AttendanceSummary.tsx`, test `attendance.*`. Acceptance: status `dibuka` terlihat semua client; `attendances/{uid}` tercipta dan tombol tidak aktif lagi; sesi `ditutup` → tombol disabled; rekap realtime.

### Khanza - Izin & AI

| Kode   | User story                                                                   |
| ------ | ---------------------------------------------------------------------------- |
| SRS-12 | Praktikan mengajukan izin dengan alasan; tersimpan di `permits/{permitId}`.  |
| SRS-13 | Alasan dikirim ke AI; sentimen positif/negatif/netral disimpan bersama izin. |
| SRS-14 | Asisten melihat semua izin + sentimen; menyetujui/menolak.                   |
| SRS-15 | Praktikan melihat status izin realtime.                                      |
| SRS-16 | Kegagalan AI ditangani (fallback `netral`/`unknown`) tanpa memutus alur.     |

Deliverable: `permitService.ts` (create, update status, listener), UI `praktikan/permit.tsx` dan `assistant/permits.tsx`, hook `usePermit.ts`, test `permit.*`. Acceptance: dokumen izin lengkap dengan `sentiment`; AI via `analyzeSentiment()`, gagal → `netral` + warning UI; asisten ubah status `approved`/`rejected`; praktikan lihat realtime.

## 6. Dependensi dan proses merge

Auth → (Presensi, Izin, CRUD); CRUD → (Presensi, Izin). Urutan merge PM: baseline → auth → crud → presensi → izin; jalankan `npm test` setelah tiap merge. Selanjutnya: tag `v2-security-rules`, smoke test end-to-end (asisten buka sesi → praktikan presensi → asisten rekap; praktikan izin → asisten review → praktikan lihat status), tag `sprint-2-complete`. PR yang mengubah file di luar folder pemilik ditolak.

## 7. Risiko Sprint 2

| Risiko                               | Mitigasi                                              |
| ------------------------------------ | ----------------------------------------------------- |
| `_layout.tsx` diedit banyak orang    | Hanya PM pada Day 0                                   |
| Versi paket berbeda                  | `npx expo install firebase` setelah baseline          |
| Field koleksi baru tanpa kesepakatan | Struktur didefinisikan di kontrak; perubahan lewat PM |
| Rules tidak sinkron                  | Nadia menulis; review Husni dan PM                    |
| AI endpoint belum ada                | Mock fallback di `aiClient.ts` + warning UI           |

Checklist PR: branch benar; hanya folder sendiri; impor helper (tanpa duplikasi); minimal satu unit test per hook/service; `npm run lint && npx tsc --noEmit` bersih; label `ready-for-review`.

---

# BAGIAN III - SPRINT 3 (Presensi Berbasis Lokasi, Laboratorium, Maps, Push Notification)

**Versi:** revisi 20 November 2026. Fitur Sprint 1–2 (auth, CRUD kelas/jadwal, presensi dasar, izin) tetap dipakai; Sprint 3 hanya menyesuaikan bagian yang perlu untuk integrasi.

## 1. Tujuan dan ruang lingkup

Praktikan presensi saat sesi `dibuka` dan perangkat berada dalam radius laboratorium. **Validasi sesi, radius, dan presensi ganda dilakukan di backend** saat presensi dicatat, bukan hanya di UI. Sprint juga mencakup pengelolaan lokasi laboratorium, hubungan sesi–laboratorium, Maps, info praktikum berlangsung/berikutnya, rekap kehadiran asisten (dengan info lokasi), dan push notification.

**Di luar ruang lingkup:** presensi QR (opsional), penghapusan laboratorium, navigasi/rute di Maps.

**Asumsi teknis:**

1. React Native, Firebase Auth, Firestore, FCM.
2. Validasi presensi dan push memerlukan backend (Cloud Functions). Ketersediaan paket Firebase dipastikan di awal sprint; bila tidak ada, alternatif disepakati tertulis.
3. API key Maps dan kredensial lain dikelola di luar repository.

## 2. Aktor

| Aktor            | Hak akses                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Asisten          | Kelola lokasi laboratorium, tentukan laboratorium sesi, lihat info laboratorium, buka sesi (fitur lama), lihat rekap kehadiran. |
| Praktikan        | Presensi berbasis lokasi, lihat Maps dan info praktikum, terima notifikasi.                                                     |
| Sistem (backend) | Validasi presensi saat dicatat; kirim push saat data relevan berubah.                                                           |

## 3. Pembagian tugas

| Programmer | Fokus                                                    | Kode         |
| ---------- | -------------------------------------------------------- | ------------ |
| Husni      | Halaman presensi, validasi lokasi backend, rekap asisten | S3-SRS-01–04 |
| Khanza     | Lokasi/radius laboratorium dan relasi sesi–laboratorium  | S3-SRS-05–08 |
| Nabila     | Maps dan info aktivitas laboratorium                     | S3-SRS-09–12 |
| Nadia      | Push notification dan penanganan kegagalan               | S3-SRS-13–16 |

## 4. Kebutuhan fungsional

### 4.1 Husni - Presensi, Validasi Lokasi, Rekap

**S3-SRS-01 - Halaman presensi dan rekap asisten.** Halaman presensi praktikan terpisah dari detail sesi (menampilkan praktikum, kelas, waktu, laboratorium, radius, status sesi, tombol presensi). Rekap per sesi untuk asisten memperluas rekap lama.

- Praktikan dapat membuka halaman; info sesi dan laboratorium tampil; tidak menggantikan detail sesi.
- Asisten melihat daftar praktikan yang berhasil presensi + waktu + jarak dari laboratorium.
- Presensi ditolak tidak muncul sebagai hadir; rekap update saat ada presensi baru; hanya asisten berwenang yang dapat mengakses.

**S3-SRS-02 - Pemeriksaan status sesi.** Presensi hanya saat `dibuka`; sesi `ditutup` → tombol tidak dapat dipakai; status diperiksa ulang di backend; aturan pembukaan sesi tidak diubah.

**S3-SRS-03 - Pengambilan lokasi perangkat.**

- Minta izin lokasi sesuai mekanisme perangkat; ambil latitude/longitude.
- Timeout 15 detik → pesan + opsi coba lagi.
- Akurasi lebih buruk dari 50 m tidak dipakai; minta coba lagi.
- Izin ditolak/layanan lokasi mati/koordinat tidak tersedia → pesan sesuai jenis kegagalan; lokasi gagal tidak pernah dianggap valid.

**S3-SRS-04 - Validasi radius di backend.**

- Client mengirim koordinat + identitas sesi; backend menentukan hasil.
- Identitas praktikan diambil dari Firebase Auth di backend, bukan dari data client; tanpa autentikasi valid ditolak.
- Backend memverifikasi role `praktikan` dari sumber tepercaya (`users/{uid}` atau custom claims), bukan role dari client atau `getCurrentUser()` (mock). Akun asisten ditolak.
- Koordinat dan radius laboratorium diambil dari Firestore; jarak dihitung dengan Haversine.
- Berhasil hanya jika sesi `dibuka`, jarak ≤ radius, dan belum presensi pada sesi sama. Selain itu ditolak.
- Client tidak dapat menulis kehadiran berhasil langsung (Firestore Rules; koordinasi sesuai §8.1).
- Mock location ditolak bila terdeteksi.
- Data presensi menyimpan koordinat, `distanceMeters`, `accuracyMeters`, waktu presensi.
- Aplikasi menampilkan jarak, radius, dan alasan penolakan.
- Mekanisme backend (Cloud Functions callable atau setara) dipilih di awal sprint bersama Nadia.

### 4.2 Khanza - Laboratorium dan Relasi Sesi

**S3-SRS-05 - Tambah laboratorium.** Nama, koordinat, radius. Latitude −90… 90, longitude −180…180; nama wajib dan unik; radius wajib (laboratorium tanpa radius tidak dipakai presensi); validasi sebelum simpan.

**S3-SRS-06 - Kelola laboratorium.** Asisten berhak mengubah informasi, menonaktifkan (dengan konfirmasi) dan mengaktifkan kembali. Laboratorium nonaktif tidak dapat dipilih untuk sesi baru/yang diedit; data dan riwayat tetap tersimpan. Perubahan status divalidasi backend/Rules. Tidak ada penghapusan permanen.

**S3-SRS-07 - Radius.** Angka positif, maksimum 500 m; menjadi acuan validasi backend; berlaku pada validasi berikutnya.

**S3-SRS-08 - Penyimpanan dan hubungan sesi.** Data laboratorium persisten di Firestore; perubahan dibatasi asisten berwenang via Rules. Setiap sesi menyimpan `laboratoryId` pada data sesi yang ada (tanpa koleksi sesi baru). Asisten memilih laboratorium saat membuat/mengatur sesi. Sesi tanpa laboratorium tidak dapat dipakai presensi dan ditampilkan dengan keterangan jelas. Data laboratorium pada sesi mengikuti data terbaru.

### 4.3 Nabila - Maps dan Info Aktivitas

**S3-SRS-09 - Maps laboratorium.** Peta dengan marker dari data Firestore (bukan koordinat statis); pesan sesuai bila data belum ada/gagal dimuat.

**S3-SRS-10 - Posisi pengguna.** Minta izin bila perlu; marker berbeda dari laboratorium; update tiap 5 detik atau perpindahan ≥ 10 m; berhenti saat halaman tidak aktif; lokasi tidak tersedia → info sesuai, marker laboratorium tetap tampil.

**S3-SRS-11 - Info marker.** Pilih marker → nama dan info lokasi; info praktikum (S3-SRS-12) tampil pada detail yang sama; mengikuti data terbaru.

**S3-SRS-12 - Praktikum berlangsung dan berikutnya.** Status sesi menjadi acuan utama, rentang jadwal pelengkap.

- _Berlangsung:_ sesi laboratorium berstatus `dibuka` sampai ditutup, walau di luar rentang jadwal.
- Bila tidak ada `dibuka`: jadwal yang rentangnya mencakup waktu sekarang dan sesinya belum `ditutup` tampil sebagai berlangsung dengan status apa adanya.
- Sesi `ditutup` tidak tampil sebagai berlangsung.
- _Berikutnya:_ jadwal dengan waktu mulai terdekat setelah sekarang, sesi belum dibuka/ditutup, dan tidak sedang tampil sebagai berlangsung.
- Lebih dari satu sesi berlangsung → semua tampil, `dibuka` di atas.
- Tampilkan nama praktikum, kelas, waktu, status; keterangan bila kosong; update maksimal 5 detik pada jaringan normal.

### 4.4 Nadia - Push Notification

**S3-SRS-13 - Izin notifikasi dan registrasi perangkat.** Minta izin (termasuk runtime Android terbaru); token diperoleh saat registrasi; dikaitkan dengan akun aktif (satu pengguna boleh banyak token); diperbarui saat berubah; **dihapus/dinonaktifkan saat logout**; penolakan izin tidak mengganggu fungsi utama.

**S3-SRS-14 - Notifikasi aktivitas praktikum.** Dipicu backend (Firestore trigger + FCM), bukan client. Praktikan di kelas terkait menerima notifikasi saat sesi dibuka dan saat jadwal berubah. Isi memuat praktikum, kelas, perubahan. Tidak dikirim ke pengguna tidak terkait. Menekan notifikasi membuka halaman sesuai. Diterima saat app terbuka, latar belakang, maupun tertutup. Kegagalan kirim tidak membatalkan perubahan sesi/jadwal.

**S3-SRS-15 - Notifikasi hasil izin.** Dipicu backend saat status izin berubah dan tersimpan; praktikan pengaju menerima notifikasi diterima/ditolak dengan status keputusan; menekan membuka halaman izin; kegagalan notifikasi tidak mengubah keputusan.

**S3-SRS-16 - Penanganan kegagalan.** Pesan sesuai jenis kegagalan (izin ditolak, token gagal, kirim gagal, jaringan); kegagalan lokasi tidak membuat presensi berhasil; kegagalan notifikasi tidak membatalkan data utama; token tidak valid tidak disimpan sebagai aktif; gangguan jaringan → pesan + coba lagi tanpa crash; fitur lain tetap bisa dipakai. Menyediakan pola pesan error bersama (lokasi/izin ditangani pemilik S3-SRS-03 dan 10).

## 5. Aturan bisnis Sprint 3

1. Presensi hanya pada sesi `dibuka`.
2. Praktikan harus dalam radius laboratorium.
3. Satu praktikan satu presensi per sesi.
4. Koordinat dan radius laboratorium menjadi acuan validasi.
5. Lokasi laboratorium hanya dikelola asisten berhak.
6. Data laboratorium adalah sumber untuk presensi dan Maps.
7. Posisi pengguna tampil hanya bila izin dan layanan lokasi tersedia.
8. Info praktikum berasal dari jadwal dan sesi tersimpan.
9. Notifikasi hanya ke pengguna relevan.
10. Kegagalan notifikasi tidak boleh membatalkan perubahan data utama.
11. Lokasi gagal diperoleh ≠ memenuhi radius.
12. Aturan presensi sprint sebelumnya dipertahankan.
13. Validasi sesi, radius, presensi ganda di backend; UI hanya pelengkap.
14. Sesi tanpa laboratorium tidak dapat dipakai presensi.

## 6. Data dan integrasi

- **Laboratorium (minimal):** `laboratoryId`, `name`, `latitude`, `longitude`, `radius` (meter), `createdAt`, `updatedAt`.
- **Sesi:** tambah `laboratoryId`.
- **Presensi:** tambah `latitude`, `longitude`, `distanceMeters`, `accuracyMeters`, waktu presensi bila belum ada.
- **Token perangkat:** uid, token, platform, waktu update; satu pengguna banyak token; dihapus saat logout.
- Jangan membuat koleksi/model yang menduplikasi sesi, jadwal, atau presensi.

## 7. Non-fungsional dan parameter

| ID        | Kebutuhan                                                                      |
| --------- | ------------------------------------------------------------------------------ |
| S3-NFR-01 | Android dan iOS sesuai dukungan library/konfigurasi.                           |
| S3-NFR-02 | Data lokasi dan token hanya diakses sesuai hak; validasi penting di backend.   |
| S3-NFR-03 | Memakai sumber data yang sudah berlaku.                                        |
| S3-NFR-04 | Kegagalan lokasi/jaringan/notifikasi ditangani dengan pesan jelas tanpa crash. |
| S3-NFR-05 | Perubahan sesi/jadwal/laboratorium tercermin dalam batas waktu §7.             |
| S3-NFR-06 | Lokasi hanya untuk presensi dan Maps; minta izin dulu.                         |
| S3-NFR-07 | Umpan balik jelas (loading, hasil, error).                                     |

| Parameter                    | Nilai awal                      |
| ---------------------------- | ------------------------------- |
| Timeout lokasi               | 15 detik                        |
| Akurasi maksimum presensi    | 50 m                            |
| Radius laboratorium maksimum | 500 m                           |
| Update posisi di Maps        | 5 detik atau 10 m               |
| Perubahan data tercermin     | maks. 5 detik (jaringan normal) |

## 8. Batas implementasi

| Programmer | Batas                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Husni      | Halaman presensi, integrasi layanan lokasi, validasi backend, metadata lokasi, rekap asisten. Tidak mengambil alih CRUD laboratorium. |
| Khanza     | Data/layanan/UI laboratorium, `laboratoryId` pada sesi. Tidak mengubah alur presensi atau Maps.                                       |
| Nabila     | Maps, marker, posisi pengguna, info praktikum. Tidak mengambil alih data laboratorium.                                                |
| Nadia      | Registrasi token, layanan notifikasi, backend pemicu. Tidak mengubah keputusan izin atau alur sesi.                                   |

### 8.1 Ketentuan berkas

1. Periksa file yang ada sebelum membuat baru; gunakan ulang/perluas.
2. Tidak membuat service/model/context/koleksi yang menduplikasi implementasi lama.
3. Perubahan file bersama dikoordinasikan dengan pemilik modul.
4. Konfigurasi Firebase, auth, navigasi utama, dan Firestore Rules tidak diubah sembarangan; Rules hanya diubah bila perlu dan terkoordinasi.
5. Jangan hapus/ganti implementasi sprint lama yang masih dipakai.
6. Jangan memasukkan API key/secret ke repository; path baru dikonfirmasi dengan struktur repo.
7. Backend dipisah per fungsi: validasi presensi (Husni), trigger notifikasi (Nadia); konfigurasi bersama dikoordinasikan.

## 9. Ketergantungan

1. Husni butuh koordinat/radius dari Khanza.
2. Nabila butuh data laboratorium (Khanza) serta jadwal dan sesi.
3. Nadia butuh data pengguna, sesi, jadwal, izin untuk menentukan penerima.
4. Husni dan Nabila butuh `laboratoryId` pada sesi dari Khanza.
5. Husni dan Nadia memakai backend yang sama.
6. Khanza menyelesaikan skema dan data contoh lebih awal; lainnya memakai data contoh yang sama.
7. Rekap (S3-SRS-01) bergantung pada metadata lokasi dari S3-SRS-04.

## 10. Skenario uji Sprint 3

| ID       | Skenario                                                                                                    | Hasil                                                                      |
| -------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| S3-AT-01 | Praktikan buka halaman presensi                                                                             | Info praktikum tampil                                                      |
| S3-AT-02 | Presensi saat sesi ditutup                                                                                  | Ditolak                                                                    |
| S3-AT-03 | Izin lokasi diberikan                                                                                       | Koordinat diperoleh                                                        |
| S3-AT-04 | Izin lokasi ditolak                                                                                         | Presensi tidak dapat dilanjutkan                                           |
| S3-AT-05 | Dalam radius                                                                                                | Presensi dapat dilanjutkan                                                 |
| S3-AT-06 | Di luar radius                                                                                              | Ditolak                                                                    |
| S3-AT-07 | Asisten tambah laboratorium                                                                                 | Tersimpan                                                                  |
| S3-AT-08 | Ubah koordinat/radius                                                                                       | Data terbaru tersimpan                                                     |
| S3-AT-09 | Buka Maps                                                                                                   | Marker laboratorium tampil                                                 |
| S3-AT-10 | Aktifkan lokasi                                                                                             | Marker posisi pengguna tampil                                              |
| S3-AT-11 | Pilih marker                                                                                                | Info laboratorium tampil                                                   |
| S3-AT-12 | Jadwal/sesi berubah                                                                                         | Info aktivitas diperbarui                                                  |
| S3-AT-13 | Izin notifikasi diberikan                                                                                   | Token terdaftar                                                            |
| S3-AT-14 | Sesi dibuka                                                                                                 | Pengguna terkait menerima notifikasi                                       |
| S3-AT-15 | Jadwal berubah                                                                                              | Pengguna terkait menerima notifikasi                                       |
| S3-AT-16 | Izin diterima                                                                                               | Praktikan menerima notifikasi                                              |
| S3-AT-17 | Izin ditolak                                                                                                | Praktikan menerima notifikasi                                              |
| S3-AT-18 | Jaringan terputus saat ambil data                                                                           | Penanganan kesalahan tampil                                                |
| S3-AT-19 | Kirim notifikasi gagal                                                                                      | Data utama tetap tersimpan                                                 |
| S3-AT-20 | Izin lokasi/notifikasi ditolak                                                                              | Fitur lain tetap bisa dipakai                                              |
| S3-AT-21 | Presensi berhasil                                                                                           | Asisten melihat kehadiran, waktu, jarak                                    |
| S3-AT-22 | Client kirim data presensi langsung/di luar radius                                                          | Backend menolak                                                            |
| S3-AT-23 | Presensi dua kali                                                                                           | Kedua ditolak                                                              |
| S3-AT-24 | Asisten pilih laboratorium pada sesi                                                                        | Tersimpan; presensi dan Maps memakainya                                    |
| S3-AT-25 | Sesi tanpa laboratorium                                                                                     | Presensi tidak bisa, keterangan tampil                                     |
| S3-AT-26 | Lokasi lambat/akurasi rendah                                                                                | Pesan + coba lagi; tidak diproses                                          |
| S3-AT-27 | Logout                                                                                                      | Token dihapus; notifikasi akun lama tidak diterima                         |
| S3-AT-28 | Tekan notifikasi                                                                                            | Halaman terkait terbuka                                                    |
| S3-AT-29 | Sesi dibuka satu kelas                                                                                      | Hanya praktikan kelas itu menerima                                         |
| S3-AT-30 | Laboratorium tanpa praktikum berlangsung/berikutnya                                                         | Keterangan kosong tampil                                                   |
| S3-AT-31 | Client kirim identitas praktikan lain                                                                       | Dicatat atas akun terautentikasi                                           |
| S3-AT-32 | (a) sesi `dibuka` di luar jadwal; (b) jadwal berjalan, sesi belum dibuka; (c) jadwal berjalan, sesi ditutup | (a) berlangsung; (b) berlangsung dengan status asli; (c) tidak berlangsung |
| S3-AT-33 | Akun asisten kirim presensi                                                                                 | Backend menolak                                                            |

## 11. Definition of Done Sprint 3

Semua FR anggota terimplementasi; integrasi tidak merusak fitur lama; validasi presensi (status, radius, ganda) di backend; laboratorium tersimpan dan setiap sesi terhubung ke laboratorium; Maps menampilkan laboratorium dan posisi pengguna; info aktivitas mengikuti jadwal/sesi; rekap memuat info lokasi; push teruji untuk semua pemicu; kondisi gagal teruji; S3-AT-01–33 dijalankan; tidak ada credential/file debug di repository.

## 12. Lampiran asumsi Sprint 3

### A. Cakupan data laboratorium

1. Laboratorium **global**: tanpa `assistantUid`, tanpa semester/parity, tidak difilter per semester.
2. “Asisten berwenang” = `isAssistant()`: profil `users/{uid}` role `asisten` + claim `assistantSemesterParity` (`ganjil`/`genap`). Tidak ada kepala asisten/koordinator.
3. Rules `laboratories`: read untuk semua terautentikasi; create/update hanya `isAssistant()`; tidak ada pembatasan per laboratorium. Setiap asisten dapat mengubah laboratorium mana pun.
4. Tidak ada penghapusan laboratorium di UI maupun Rules.

### B. Atribut dan validasi

5. Atribut: `name`, `latitude`, `longitude`, `radius`, `lantai`, `createdAt`, `updatedAt` (tanpa atribut lain).
6. `lantai`: bilangan bulat ≥ 1. `radius`: bilangan bulat 1–500 m.
7. Nama wajib, unik tanpa membedakan huruf besar-kecil setelah trim; keunikan diperiksa di layanan.
8. `createdAt`/`updatedAt` string ISO 8601 dari klien. ID otomatis Firestore (ID tetap untuk data contoh).
9. Sesi hanya menyimpan `laboratoryId`; koordinat/radius selalu dibaca dari laboratorium terbaru. `distanceMeters` pada presensi dibekukan.

### C. Data contoh

10. Tiga laboratorium: ID `lab-b`, `lab-c`, `lab-d`; lantai 2; radius 500 m; koordinat sama `-7.0482469, 110.4407531` (Tembalang, Semarang), titik gedung dan **belum diverifikasi** per ruangan. Laboratorium AP belum disertakan.
11. Marker bertumpuk pada Maps adalah urusan modul Maps. Data contoh disediakan lewat migration, bukan konstanta UI.

### D. Hubungan sesi–laboratorium

12. `laboratoryId` wajib saat sesi dibuat; tidak boleh dikosongkan saat diubah. Sesi lama tanpa laboratorium tetap tampil dengan keterangan.
13. `schedules` tidak punya `laboratoryId` pada Sprint 3 (`room` hanya teks bebas).
14. Sesi yang menunjuk laboratorium tidak ditemukan diperlakukan seperti tanpa laboratorium.
15. Tidak ada validasi bentrok penggunaan laboratorium; hanya peringatan di form sesi.

### E. Teknis

16. Koordinat diisi manual atau lewat tombol lokasi perangkat (`expo-location`); pilih titik lewat peta ditunda. Tombol lokasi lebih diutamakan karena rentang tidak mendeteksi salah tanda.
17. `expo-location` dipasang sekali dan dipakai bersama presensi; memerlukan development build (bukan Expo Go).

### F. Status dan hak edit sesi

18. `getEffectiveSessionStatus`: sesi `terjadwal` dengan `endsAt` lewat dianggap `ditutup` untuk tampilan/hak edit, tanpa menulis ke Firestore.
19. Tombol pindah jadwal hanya untuk sesi efektif `terjadwal` milik asisten. Form edit menolak sesi non-`terjadwal`, termasuk lewat deep link.
20. Form sesi tidak mengubah status; hanya tanggal, jam, laboratorium, dan `scheduleId`.
21. Identitas akademik sesi (kelas, `courseId`, praktikum, dosen, semester, `semesterParity`, `assistantUid`) tetap saat dipindahkan.
22. `scheduleId` diturunkan otomatis oleh `resolveScheduleIdForSession` (jadwal asisten sama, parity sama, `dayOfWeek` dan `startTime` persis sama); tanpa kecocokan, `scheduleId` dihapus.

### G. Penghapusan dan riwayat

23. Sesi `dibuka` ditutup dulu; sesi `ditutup` jadi riwayat, tidak dipindah/dihapus dari daftar kelola.
24. `deleteSchedule` menghapus semua sesi terhubung beserta `attendances`, `permits`, `reviews`, `attendanceQrTokens`; Rules mengizinkan asisten pemilik sesi.
25. `deleteClass` ditolak bila masih ada jadwal atau sesi `terjadwal`/`dibuka`; sisa sesi `ditutup`, enrollment, dan turunannya ikut terhapus.
26. Presensi tidak dihapus dalam alur normal: pembatalan = `status` `dibatalkan`. Penghapusan hanya sebagai cascade oleh asisten pemilik.
27. Aturan hapus asisten: `assistantOwnsClass(classId)` (kelas), `sessionRecordInAssistantScope(resource.data)` (jadwal/sesi), `assistantOwnsSession(...)` (turunan sesi).

### H. Laboratorium dan pembuatan sesi

28. Status laboratorium memakai `isActive`; dokumen lama tanpa field dianggap aktif. Laboratorium nonaktif tidak dapat dipilih saat membuat/memindah sesi; sesi lama yang menunjuknya harus dipindah ke laboratorium aktif sebelum disimpan.
29. Perubahan laboratorium tidak menulis ulang riwayat presensi.
30. Tombol Tambah Sesi tetap ada di Kelola › Sesi; form baru selalu membuat sesi `terjadwal` dan mewajibkan laboratorium aktif.
31. Form kelas/jadwal/sesi/laboratorium tidak memakai bottom navigation (header tersembunyi, tombol simpan di FormScaffold).

---

# BAGIAN IV - SPRINT 4

**Fokus:** Aslab, distribusi anggota laboratorium, dashboard operasional, sesi Asprak, keterlambatan dan denda, Midtrans Sandbox, penyelesaian push notification. **PIC:** Nabila, Khanza, Nadia, Olivia. Jura tidak lagi menjadi PIC.

Asumsi revisi: “Olive” pada versi sebelumnya = Olivia Oktaviani (24060124120050), dan Jura bukan lagi anggota Sprint 4. Bila salah, beban perlu dihitung ulang.

## Ringkasan pembagian SRS Sprint 4

### A. Per PIC

| PIC                   | NIM            | Kebutuhan (FR)          | Jumlah FR | Fokus                                                                                                | Beban |
| --------------------- | -------------- | ----------------------- | :-------: | ---------------------------------------------------------------------------------------------------- | :---: |
| Nabila Kayla Rafa     | 24060124120022 | S4-SRS-01–08, 08A       |     9     | Role Aslab, laboratorium (single + bulk), lokasi/radius/grace period, dashboard overview, enrollment |  34   |
| Khanza Qaila          | 24060124120011 | S4-SRS-09–14            |     6     | Distribusi anggota (praktikan/Asprak, single + bulk, transfer), dashboard history dan keuangan       |  34   |
| Nadia Azura Nurhaniya | 24060124120019 | S4-SRS-17–19, 25–26     |     5     | Monitoring presensi, keterlambatan, pembuatan tagihan, push notification                             |  34   |
| Olivia Oktaviani      | 24060124120050 | S4-SRS-15–16, 20–24, 27 |     8     | Daftar sesi, buka/tutup, izin dan pembatalan denda, tagihan praktikan, Midtrans                      |  34   |

### B. Per kebutuhan (FR)

| FR         | Judul                                        | PIC    | UI     | AT         |
| ---------- | -------------------------------------------- | ------ | ------ | ---------- |
| S4-SRS-01  | Role dan assignment Aslab                    | Nabila | UI-01  | AT-01, 02  |
| S4-SRS-02  | Single insert laboratorium                   | Nabila | UI-02  | AT-03      |
| S4-SRS-03  | Kelola informasi dan status laboratorium     | Nabila | UI-03  | AT-04      |
| S4-SRS-04  | Bulk insert laboratorium per mata kuliah     | Nabila | UI-04  | AT-05      |
| S4-SRS-05  | Konfigurasi lokasi, radius, cakupan presensi | Nabila | UI-05  | AT-06      |
| S4-SRS-06  | Grace period laboratorium                    | Nabila | UI-06  | AT-07      |
| S4-SRS-07  | Dashboard overview Aslab                     | Nabila | UI-07  | AT-08      |
| S4-SRS-08  | Scope realtime dan validasi dashboard        | Nabila | UI-07  | AT-09      |
| S4-SRS-08A | Setup enrollment mahasiswa oleh Aslab        | Nabila | UI-07A | AT-09A–09E |
| S4-SRS-09  | Single insert praktikan                      | Khanza | UI-08  | AT-10      |
| S4-SRS-10  | Bulk insert praktikan                        | Khanza | UI-09  | AT-11      |
| S4-SRS-11  | Single insert Asprak                         | Khanza | UI-10  | AT-12      |
| S4-SRS-12  | Bulk insert Asprak                           | Khanza | UI-11  | AT-13      |
| S4-SRS-13  | Transfer praktikan dan Asprak                | Khanza | UI-12  | AT-14      |
| S4-SRS-14  | Dashboard history dan riwayat keuangan       | Khanza | UI-13  | AT-15      |
| S4-SRS-15  | Daftar kelas, jadwal, sesi Asprak            | Olivia | UI-14  | AT-16      |
| S4-SRS-16  | Buka dan tutup sesi                          | Olivia | UI-15  | AT-17      |
| S4-SRS-17  | Monitoring dan pengelolaan presensi          | Nadia  | UI-16  | AT-18      |
| S4-SRS-18  | Perhitungan keterlambatan                    | Nadia  | UI-17  | AT-19      |
| S4-SRS-19  | Tagihan denda idempotent                     | Nadia  | UI-18  | AT-20, 21A |
| S4-SRS-20  | Izin disetujui dan pembatalan denda          | Olivia | UI-19  | AT-21, 21A |
| S4-SRS-21  | Daftar dan rincian tagihan praktikan         | Olivia | UI-20  | AT-22      |
| S4-SRS-22  | Transaksi Midtrans lewat backend             | Olivia | UI-21  | AT-23      |
| S4-SRS-23  | Status pembayaran, webhook, verifikasi       | Olivia | UI-22  | AT-24      |
| S4-SRS-24  | Riwayat transaksi dan pembayaran             | Olivia | UI-23  | AT-25      |
| S4-SRS-25  | Carry-over push notification Sprint 3        | Nadia  | UI-24  | AT-26      |
| S4-SRS-26  | Notifikasi tagihan dan pembayaran            | Nadia  | UI-25  | AT-27      |
| S4-SRS-27  | Security Midtrans                            | Olivia | UI-26  | AT-28      |

### C. Titik serah-terima antar-PIC

| Dari (penyedia) | Ke (pengguna)  | Yang diserahkan                                            | Kontrak            |
| --------------- | -------------- | ---------------------------------------------------------- | ------------------ |
| Nabila          | Nadia          | Roster sesi (`subscribeToScheduleRoster`)                  | §8 Kontrak baca    |
| Khanza          | Nabila         | Daftar mahasiswa (`PraktikanDirectoryReader`)              | §8 Kontrak baca    |
| Nabila          | Nadia          | `gracePeriodMinutes` laboratorium                          | S4-SRS-06          |
| Nadia           | Olivia, Khanza | Dokumen `fines` (status awal `unpaid`)                     | §8 `FineSummary`   |
| Olivia          | Nadia, Khanza  | `payments` dan transisi `fines.status`                     | §8 `PaymentResult` |
| Olivia          | Nadia          | Konstanta rute tagihan dan riwayat                         | §10 Kontrak rute   |
| Nadia           | Olivia         | Keputusan tagihan saat izin: `createFineIfLate` cek permit | Aturan Bisnis 23   |
| Olivia          | Nadia          | Pemisahan berkas buka/tutup dari `attendanceService.ts`    | §12                |

## 0. Perubahan dari versi sebelumnya

| Item   | Sebelumnya             | Sekarang                |
| ------ | ---------------------- | ----------------------- |
| Nabila | S4-SRS-01–08A          | Tidak berubah           |
| Khanza | S4-SRS-09–14           | Tidak berubah           |
| Nadia  | Tidak ada di Sprint 4  | S4-SRS-17–19, 25–26     |
| Olivia | S4-SRS-15–20 (“Olive”) | S4-SRS-15–16, 20–24, 27 |
| Jura   | S4-SRS-21–27           | Tidak tercantum         |

Akibat teknis (diatur di bagian terkait):

1. Pembuatan tagihan (Nadia, S4-SRS-19) dan pembatalan tagihan saat izin disetujui (Olivia, S4-SRS-20) dipegang dua orang. Koordinasi lewat kontrak state tagihan (§7–8) dan uji balapan S4-AT-21A.
2. Pembayaran Midtrans (Olivia) dan notifikasi pembayaran (Nadia) dipegang dua orang. Kontrak payload dan rute di §10.
3. Berkas bersama bekas Jura (`_layout.tsx`, `src/lib/firebase.ts`, `functions/src/index.ts`) kini milik Nadia (§12).
4. Buka/tutup sesi (Olivia) dan presensi/rekap (Nadia) dipisah berkasnya (§12).
5. Konsumen roster sesi dari modul enrollment Nabila kini Nadia (S4-SRS-17).
6. Beban tetap 34 poin per anggota.

## 1. Pendahuluan

Sprint 4 memperluas TandaIU dari pengelolaan asisten semester dan praktikan menjadi pemisahan tanggung jawab **Aslab** dan **Asprak**. Fitur: konfigurasi laboratorium lintas ruang, distribusi anggota, dashboard laboratorium, kalkulasi keterlambatan, tagihan denda, pembayaran Midtrans Sandbox, notifikasi pembayaran. Spesifikasi ditulis berdasarkan audit kode versi sebelumnya (tidak diaudit ulang untuk revisi ini).

## 2. Tujuan dan ruang lingkup

1. Role Aslab dengan kewenangan mengelola laboratorium dalam cakupannya.
2. Role lama `asisten`/`assistant` dipetakan tegas ke Asprak atau Aslab.
3. Alur single dan bulk insert terpisah untuk laboratorium, praktikan, Asprak.
4. Dashboard realtime Aslab dari data jadwal dan sesi Firestore yang benar.
5. Asprak dibatasi pada kelas, jadwal, sesi, presensi, izin yang ditugaskan.
6. Hitung keterlambatan, buat tagihan idempotent, izin disetujui tidak menghasilkan denda.
7. Midtrans Sandbox lewat backend aman.
8. Lengkapi carry-over push Sprint 3 + notifikasi tagihan dan pembayaran.

**Di luar ruang lingkup:** perubahan model sentimen; perubahan permanen identitas akademik sesi; pemindahan jadwal saat anggota pindah laboratorium; secret Midtrans di React Native.

## 3. Aktor dan hak akses

| Aktor                  | Hak akses                                                                                                                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Aslab                  | Kelola akun/role Aslab dalam scope, laboratorium, anggota, lokasi/radius/grace period, dashboard seluruh laboratorium yang dikelola. **Tidak boleh** memindahkan jadwal atau mengubah pelaksanaan sesi. |
| Asprak                 | Lihat dan kelola kelas, jadwal, sesi, presensi, izin yang ditugaskan. **Tidak boleh** mendistribusikan anggota, memindah anggota antarlaboratorium, atau mengubah konfigurasi global laboratorium.      |
| Praktikan              | Ikut kelas/laboratorium, presensi, ajukan izin, lihat tagihan, bayar lewat backend, lihat riwayat transaksi sendiri.                                                                                    |
| Backend terautentikasi | Validasi role, kepemilikan scope, transaksi Midtrans, webhook, idempotensi tagihan, kirim notifikasi.                                                                                                   |

### Pemetaan role lama

| Kondisi akun                                    | Role baru                                            | Migrasi                                                                                                                                                                     |
| ----------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users/{uid}.role = 'asisten'` atau `assistant` | Belum otomatis Aslab/Asprak                          | Admin/aslab menetapkan role baru setelah pemeriksaan assignment. Role lama dipertahankan sebagai kompatibilitas selama migrasi; rute baru tidak menganggapnya berhak penuh. |
| Asisten pemilik kelas/sesi                      | Asprak pada kelas dan laboratorium yang ditugaskan   | Isi assignment (`assignedLaboratoryIds`, `assignedClassIds`, `assignedScheduleIds`) berdasarkan `assistantUid` lama.                                                        |
| Asisten pengelola laboratorium lintas scope     | Aslab atau tetap Asprak sesuai keputusan operasional | Tidak boleh migrasi otomatis berdasarkan nama role. Buat assignment Aslab dan catat audit.                                                                                  |
| `praktikan`                                     | Praktikan                                            | Tidak berubah.                                                                                                                                                              |

Migrasi data pengguna tidak dilakukan lewat dokumen ini, melainkan script/admin terpisah yang disetujui pada sprint implementasi.

## 4. Kondisi implementasi awal (audit)

| Modul               | Pemilik                                        | Kondisi   | Catatan                                                                                                                                                                                                 |
| ------------------- | ---------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth dan role       | Nabila                                         | Sebagian  | `asisten`/`assistant` masih dipakai; belum ada `aslab`/Asprak. `assistantSemesterParity` masih claim Asisten.                                                                                           |
| Laboratorium        | Nabila                                         | Sebagian  | CRUD, lokasi/radius, lantai, aktif/nonaktif ada di `laboratoryService.ts`, `LaboratoryFormScreen.tsx`, rules `laboratories`. Belum ada scope Aslab, bulk import, grace period, assignment.              |
| Kelas, jadwal, sesi | Olivia (daftar, buka/tutup)                    | Sebagian  | CRUD, Firestore, realtime ada. Sesi punya `assistantUid`, laboratorium, jadwal, status. Belum ada assignment Aslab/Asprak eksplisit.                                                                    |
| Enrollment          | Nabila                                         | Sebagian  | `praktikanEnrollments` menyimpan pendaftaran praktikan per semester (status `pending`/`accepted`/`rejected`), disetujui Aslab; `studentDirectory` diisi saat disetujui. `enrollments` dan distribusi kelas menempatkan praktikan yang sudah disetujui. |
| Presensi            | Nadia                                          | Sebagian  | Callable functions memvalidasi identitas, status, enrollment, lokasi, QR, presensi ganda. Belum ada keterlambatan/denda/izin disetujui dalam tagihan.                                                   |
| Izin                | Olivia                                         | Sebagian  | Izin, satu izin per sesi, review Asprak/Asisten ada. Belum ada relasi keputusan izin ke denda.                                                                                                          |
| Push notification   | Nadia                                          | Sebagian  | Android permission, `deviceTokens`, refresh, hapus saat logout, tiga trigger backend, navigasi, unit test. iOS/web di luar implementasi Android. Kegagalan dan pengujian production perlu diverifikasi. |
| Midtrans dan denda  | Olivia (pembayaran), Nadia (pembuatan tagihan) | Belum ada | Tidak ada koleksi, service, endpoint, webhook, dependency Midtrans.                                                                                                                                     |
| Backend Firebase    | Nadia (entrypoint)                             | Sebagian  | `functions/` berisi callable attendance dan trigger notifikasi; `firebase.json` mengonfigurasi Functions + emulator. Functions tidak berjalan di Spark.                                                 |

### UI

Sprint 4 memakai **satu keluarga font sans-serif: Nunito Sans** untuk semua elemen termasuk brand/wordmark. Comfortaa tidak dipakai lagi. Nunito Sans 400/600/700/800 sudah ada di project (tanpa dependency baru). Identitas pink dan token warna dipertahankan; kurangi kartu berulang. Hierarchy: header ringkas, ringkasan operasional, tabel/list padat, form bertahap, status jelas, state empty/loading/error/success konsisten.

## 5. Pembagian tugas

| PIC                   | NIM            | Cakupan                                                                                                                                                                                             | Kebutuhan               |
| --------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| Nabila Kayla Rafa     | 24060124120022 | Role Aslab; data laboratorium (tambah, edit, nonaktif, upload CSV/Excel, lokasi, radius, toleransi telat); dashboard overview realtime; reader roster sesi                                          | S4-SRS-01–08A           |
| Khanza Qaila          | 24060124120011 | Enrollment & penugasan anggota per kelas (single/multiple insert, bulk CSV praktikan per kelas, bulk CSV global Asprak maks. 2/kelas, transfer antar-kelas); dashboard riwayat & laporan keuangan | S4-SRS-09–14            |
| Nadia Azura Nurhaniya | 24060124120019 | Pemantauan presensi realtime; hitung telat otomatis; pembuatan tagihan denda Rupiah; push notification (jadwal, sesi, izin, tagihan, status pembayaran)                                             | S4-SRS-17–19, 25–26     |
| Olivia Oktaviani      | 24060124120050 | Daftar jadwal dan buka-tutup sesi Asprak; pembatalan denda saat izin disetujui; halaman tagihan praktikan; pembayaran Midtrans Sandbox di backend                                                   | S4-SRS-15–16, 20–24, 27 |

### Beban (skala 1/2/3/5/8)

| PIC    | Rincian                                                                                                                                                              | Total |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----: |
| Nabila | Role/scope 5 + laboratorium 5 + bulk laboratorium 8 + konfigurasi 3 + enrollment 8 + dashboard overview 5                                                            |    34 |
| Khanza | Praktikan single/bulk 8 + Asprak single/bulk 8 + transfer 5 + history/filter 8 + integrasi dashboard 5                                                               |    34 |
| Nadia  | Monitoring presensi realtime 8 + keterlambatan 5 + tagihan idempotent 8 + carry-over push 8 + notifikasi tagihan/pembayaran 5                                        |    34 |
| Olivia | Daftar sesi 5 + buka/tutup 5 + izin excused & pembatalan denda 3 + tagihan praktikan & transaksi Midtrans 8 + webhook, verifikasi, security 8 + riwayat pembayaran 5 |    34 |

Selisih beban antaranggota 0%.

## 6. Kebutuhan fungsional

Setiap FR punya satu PIC utama dan boleh berkembang memakai shared contract tanpa mengubah file inti anggota lain.

### 6.1 Nabila - Aslab, Laboratorium, Enrollment

#### S4-SRS-01 - Role dan assignment Aslab

- **Aktor:** Aslab, sistem.
- **Deskripsi:** Role `aslab`, dibedakan dari Asprak. Aslab hanya mengelola laboratorium/assignment dalam scope.
- **Penerimaan:** Role lama tidak otomatis jadi Aslab; role dan scope divalidasi di backend/Rules; UI menyembunyikan aksi di luar scope.
- **UI:** S4-UI-01 | **AT:** S4-AT-01, 02

#### S4-SRS-02 - Single insert laboratorium

- **Deskripsi:** Tambah satu laboratorium: nama, lantai, lokasi, radius, array `courseIds`.
- **Penerimaan:** Validasi format/range/duplikat; konfirmasi simpan; data baru muncul realtime; satu laboratorium bisa melayani banyak mata kuliah via `courseIds`.
- **UI:** S4-UI-02 | **AT:** S4-AT-03

#### S4-SRS-03 - Kelola informasi dan status laboratorium

- **Deskripsi:** Ubah dan nonaktifkan laboratorium tanpa menghapus riwayat.
- **Penerimaan:** Scope dan validasi backend ditegakkan; laboratorium nonaktif tidak dipakai sesi baru; riwayat tetap.
- **UI:** S4-UI-03 | **AT:** S4-AT-04

#### S4-SRS-04 - Bulk insert laboratorium per mata kuliah

- **Deskripsi:** Alur terpisah upload CSV/Excel untuk satu mata kuliah. Template: nama laboratorium, lantai, latitude, longitude, radius, gracePeriodMinutes, `courseId` konteks upload.
- **Penerimaan:** Template dapat diunduh; parsing; review scrollable; status per baris; edit/isi field kosong; terima/tolak per baris; notifikasi duplikat/invalid; konfirmasi massal; baris diterima disimpan satu per satu tanpa menunggu baris lain. `courseId` ditambahkan tanpa duplikasi ke `laboratories/{id}.courseIds`, relasi lama dipertahankan.
- **UI:** S4-UI-04 | **AT:** S4-AT-05

#### S4-SRS-05 - Konfigurasi lokasi, radius, cakupan presensi

- **Deskripsi:** Atur koordinat, radius, lantai, lokasi.
- **Penerimaan:** Range valid; berlaku pada presensi berikutnya; presensi lama tidak berubah.
- **UI:** S4-UI-05 | **AT:** S4-AT-06

#### S4-SRS-06 - Grace period

- **Deskripsi:** Atur `gracePeriodMinutes` untuk menentukan tepat waktu/terlambat.
- **Penerimaan:** 0 atau bilangan bulat valid; tepat pada batas akhir grace = tepat waktu; perubahan tidak mengubah presensi lama.
- **Konsumen:** Nadia (S4-SRS-18).
- **UI:** S4-UI-06 | **AT:** S4-AT-07

#### S4-SRS-07 - Dashboard overview Aslab

- **Deskripsi:** Tampilkan jumlah laboratorium, praktikan, status tiap laboratorium, nama/lokasi, waktu, jadwal berlangsung dan akan datang.
- **Penerimaan:** Semua agregat dari koleksi Firestore aktual; realtime; filter mata kuliah memasukkan laboratorium yang `courseIds`-nya memuat mata kuliah terpilih tanpa hitung ganda; filter hari/minggu/bulan juga ada pada history Khanza.
- **UI:** S4-UI-07 | **AT:** S4-AT-08

#### S4-SRS-08 - Scope realtime dan validasi dashboard

- **Deskripsi:** Query scope Aslab, relasi laboratory→schedule→session→class→enrollment, filter mata kuliah via `laboratories.courseIds`, penanganan realtime.
- **Penerimaan:** Data lintas laboratorium di luar scope tidak bisa dibaca; filter course hanya laboratorium dengan `courseIds` memuat `courseId` terpilih; listener berhenti saat layar tidak aktif; loading/empty/error tersedia.
- **UI:** S4-UI-07 | **AT:** S4-AT-09

#### S4-SRS-08A - Setup enrollment mahasiswa oleh Aslab

- **Deskripsi:** Nabila end-to-end (UI, logic, validasi, permission, test). Aslab mendaftarkan mahasiswa sebagai peserta jadwal praktikum tertentu. Berbeda dari distribusi: distribusi = keanggotaan di laboratorium; enrollment = keikutsertaan pada jadwal/kelas.
- **Batas akses:** Hanya role `aslab` (guard UI + backend/Rules). `asisten`/`assistant` lama, Asprak, Praktikan tidak dapat membuat/mengubah/menghapus enrollment.
- **Kontrak:** Record: `praktikanId` (Firebase UID), `classId`, `courseId`, `scheduleIds`, `semester`, `semesterParity`, `active`, `createdAt`, `updatedAt`. Schedule harus pada `classId`/`courseId` yang sama. ID enrollment `{classId}_{uid}`; penambahan jadwal atomik dan unik per pasangan `{scheduleId}_{uid}` pada `scheduleIds`. Lokasi jadwal dari `schedules/{scheduleId}.laboratoryId`, bukan dari `laboratoryMembers` atau salinan di enrollment. Sesi baru wajib punya `scheduleId`; sesi legacy boleh tidak.
- **Alur roster:** Sesi dengan `scheduleId` → enrollment aktif yang cocok pada `scheduleId` **dan** `classId`. Sesi legacy tanpa `scheduleId` → kandidat aktif per `classId`, validasi jadwal target unik dari data sesi/jadwal, saring berdasarkan `scheduleIds`. Enrollment legacy tanpa `scheduleIds` hanya disertakan bila kelas punya satu jadwal berlaku atau sudah dipetakan eksplisit. Bila roster aman tidak bisa ditentukan: tandai pemeriksaan/pemetaan manual, **jangan** kembalikan seluruh mahasiswa kelas. Enrollment tidak mengubah distribusi laboratorium, dan sebaliknya, tanpa aksi enrollment eksplisit Aslab.
- **Penerimaan:** Aslab mendaftarkan mahasiswa ke jadwal tersedia; enrollment terhubung ke mahasiswa dan jadwal/kelas benar; role selain Aslab ditolak di UI dan backend; tidak ada pendaftaran ganda pada jadwal sama; **Nadia** memperoleh roster lewat interface baca enrollment Nabila; penambahan/pemindahan membership laboratorium tidak mengubah enrollment; penarikan enrollment tidak menghapus riwayat presensi atau enrollment sesi selesai.
- **Dependency:** kontrak role/scope dibekukan di awal sprint; interface baca mahasiswa Khanza; kontrak class/schedule/session dibaca tanpa menunggu Nadia.
- **UI:** S4-UI-07A | **AT:** S4-AT-09A (izin role), 09B (create & relasi jadwal), 09C (duplikasi), 09D (roster Nadia & independensi dari transfer lab), 09E (legacy)

### 6.2 Khanza - Enrollment Kelas, Penugasan Asprak, Transfer Kelas, dan Dashboard History

> **Koreksi cakupan (revisi per kelas):** Seluruh pengelolaan anggota (praktikan maupun Asprak) menggunakan **scope per kelas (`classes/{classId}`)** seperti enrollment, **bukan** distribusi ke laboratorium (`laboratoryMembers` ditiadakan).

#### S4-SRS-09 - Single dan multiple insert praktikan per kelas

- **Aktor:** Aslab.
- **Deskripsi:** Daftarkan satu (single insert) atau beberapa (multiple insert) praktikan sekaligus ke dalam kelas praktikum terpilih (`enrollments/{classId}_{praktikanId}`).
- **Penerimaan:** Identitas dan semester praktikan cocok dengan `studentDirectory` serta semester kelas; ID dokumen `{classId}_{praktikanId}` mencegah pendaftaran ganda pada kelas yang sama; pengeluaran praktikan dari kelas tidak menghapus riwayat presensi sesi selesai.
- **UI:** S4-UI-08 | **AT:** S4-AT-10

#### S4-SRS-10 - Bulk insert praktikan per kelas (CSV/Excel)

- **Aktor:** Aslab.
- **Deskripsi:** Unggah CSV/Excel untuk satu kelas terpilih dengan format sesuai dokumen Firestore `enrollments` (`studentCode,praktikanName`, opsional `praktikanId`; `classId`, `courseId`, dan `semester` otomatis mengikuti kelas terpilih, atau divalidasi cocok bila disertakan pada kolom CSV).
- **Penerimaan:** Unduh template CSV/Excel, review scrollable, status per baris, edit inline, terima/tolak per baris, deteksi duplikat NIM dan peserta yang sudah terdaftar di kelas tersebut, konfirmasi sebelum simpan ke `enrollments/{classId}_{praktikanId}`.
- **UI:** S4-UI-09 | **AT:** S4-AT-11

#### S4-SRS-11 - Single dan multiple insert Asprak per kelas (maksimal 2 per kelas)

- **Aktor:** Aslab.
- **Deskripsi:** Tugaskan satu atau hingga dua akun Asprak ke kelas praktikum terpilih (`asprakAssignments/{classId}_{uid}`). Setiap kelas dibatasi **maksimal 2 Asprak aktif**.
- **Penerimaan:** Transaksi menolak penambahan apabila jumlah Asprak aktif pada kelas tersebut sudah mencapai 2; Asprak tidak dapat mengubah enrollment atau penugasan.
- **UI:** S4-UI-10 | **AT:** S4-AT-12

#### S4-SRS-12 - Bulk insert Asprak global lintas seluruh kelas

- **Aktor:** Aslab.
- **Deskripsi:** Unggah CSV/Excel secara **global ke seluruh kelas sekaligus** dengan format `email,name,classId` (opsional `uid`).
- **Penerimaan:** Unduh template CSV/Excel, review per baris, edit inline, terima/tolak individu, deteksi duplikat pasangan `(asprak, classId)`, validasi `asprakDirectory` & `classes`, serta **validasi kumulatif maksimal 2 Asprak aktif per kelas** (menggabungkan penugasan aktif di Firestore + baris CSV yang diterima).
- **UI:** S4-UI-11 | **AT:** S4-AT-13

#### S4-SRS-13 - Transfer praktikan dan Asprak antar-kelas

- **Aktor:** Aslab.
- **Deskripsi:** Pindahkan satu atau beberapa praktikan maupun Asprak dari kelas asal (`fromClassId`) ke kelas tujuan (`toClassId`) pada mata kuliah yang sama.
- **Penerimaan:** Berjalan dalam transaksi Firestore atomik; untuk Asprak tetap memvalidasi kuota kelas tujuan maksimal 2 Asprak aktif; jadwal, sesi, dan riwayat presensi lama tidak ditulis ulang.
- **UI:** S4-UI-12 | **AT:** S4-AT-14

#### S4-SRS-14 - Dashboard history dan riwayat keuangan

- **Deskripsi:** Filter hari/minggu/bulan untuk riwayat aktivitas laboratorium dan riwayat keuangan denda.
- **Penerimaan:** Query rentang tanggal pada jadwal/sesi/transaksi; tampil total denda, status pembayaran, praktikan, sesi, laboratorium; data denda hanya dari Firestore.
- **Dependency:** kontrak `fines` (Nadia membuat) dan `payments` (Olivia menulis); Khanza hanya membaca dan memakai mock sesuai §8 sampai modul selesai.
- **UI:** S4-UI-13 | **AT:** S4-AT-15

### 6.3 Nadia - Presensi, Keterlambatan, Tagihan, Notifikasi

Nadia memegang presensi, pembuatan tagihan, dan seluruh push notification. Nadia **tidak** memegang pembayaran Midtrans, perubahan status tagihan setelah dibuat, maupun keputusan izin (milik Olivia).

#### S4-SRS-17 - Monitoring dan pengelolaan presensi

- **Aktor:** Asprak.
- **Deskripsi:** Pantau presensi realtime per sesi dan batalkan presensi salah bila berwenang. Keputusan izin dikelola Olivia (S4-SRS-20); layar Nadia hanya menampilkan statusnya.
- **Penerimaan:**
  - Status `hadir`, `izin` (excused absence), `dibatalkan` dibedakan.
  - Peserta tanpa catatan presensi tampil sebagai tidak hadir; daftar peserta dari roster sesi via `EnrollmentReader` Nabila.
  - Status izin dibaca dari `permits/{sessionId}_{uid}.status`; layar presensi tidak mengubah keputusan izin.
  - Pembatalan presensi tidak membuat tagihan otomatis ganda.
  - Sinkron realtime; Asprak tidak mengubah distribusi anggota; hanya sesi dalam assignment.
- **Dependency:** roster Nabila (S4-SRS-08A); data sesi dan assignment; kontrak attendance/permit.
- **Keputusan terbuka:** efek pembatalan presensi pada tagihan yang ada (K-01).
- **UI:** S4-UI-16 | **AT:** S4-AT-18

#### S4-SRS-18 - Perhitungan keterlambatan

- **Aktor:** Sistem, Asprak.
- **Deskripsi:** Bandingkan waktu presensi dengan `startsAt + gracePeriodMinutes`; dihitung **di backend** saat presensi dicatat.
- **Penerimaan:**
  - Pada/sebelum batas = tepat waktu; sesudah = terlambat; setelah sesi ditutup = ditolak.
  - `gracePeriodMinutes` dibaca dari laboratorium sesi saat presensi; batas disimpan di attendance sebagai `graceDeadlineAt` agar perubahan grace berikutnya tidak mengubah presensi lama.
  - Hasil disimpan di `lateStatus`.
- **Dependency:** `gracePeriodMinutes` (Nabila, S4-SRS-06); sesi dan laboratorium.
- **UI:** S4-UI-17 | **AT:** S4-AT-19

#### S4-SRS-19 - Tagihan denda idempotent

- **Aktor:** Sistem.
- **Deskripsi:** Satu tagihan per kejadian terlambat: UID, `sessionId`, `attendanceId`, nominal tetap integer Rupiah (`currency=IDR`), status awal `unpaid`.
- **Penerimaan:**
  - `fines/{sessionId}_{uid}` satu-satunya ID tagihan untuk `attendances/{sessionId}_{uid}`.
  - `amount` integer, `currency` = `IDR`.
  - Transaksi backend memeriksa keberadaan tagihan sebelum membuat; panggilan berulang/bersamaan tidak membuat tagihan kedua; presensi ganda tidak membuat tagihan ganda.
  - Dalam transaksi, backend membaca `permits/{sessionId}_{uid}` dan attendance; bila izin `approved` atau attendance `izin`, tagihan tidak dibuat.
  - Setelah dibuat, Nadia tidak mengubah status tagihan; semua transisi dilakukan modul Olivia (Aturan Bisnis 21).
  - Pembayaran tidak mengubah attendance.
- **Dependency:** kontrak `fines`; nominal denda (K-02).
- **UI:** S4-UI-18 | **AT:** S4-AT-20, 21A

#### S4-SRS-25 - Carry-over push notification Sprint 3

- **Deskripsi:** Selesaikan izin notifikasi, registrasi/refresh token, hapus saat logout, kegagalan jaringan, validasi penerima, navigasi, serta trigger sesi dibuka, jadwal berubah, keputusan izin.
- **Penerimaan:** Ditandai bukti audit (Android sebagian tersedia; trigger dan test ada); sisa implementasi production, kebijakan iOS/web, dan observability ditutup atau didokumentasikan sebagai blocker terukur.
- **Dependency:** `deviceTokens` dan backend notifikasi yang ada.
- **UI:** S4-UI-24 | **AT:** S4-AT-26

#### S4-SRS-26 - Notifikasi tagihan dan pembayaran

- **Aktor:** Sistem, Praktikan.
- **Deskripsi:** Kirim notifikasi: tagihan dibuat (`fine_created`), pembayaran berhasil (`payment_success`), gagal (`payment_failed`), perlu tindakan (`payment_action_required`).
- **Penerimaan:**
  - Berbasis backend, dikirim ke UID pemilik tagihan/transaksi.
  - `fine_created` dipicu pembuatan dokumen `fines`; tiga event pembayaran dipicu perubahan `payments.status` yang ditulis backend Olivia, terkirim sekali per perubahan status.
  - Kegagalan notifikasi tidak mengubah status pembayaran/tagihan.
  - Menekan notifikasi membuka tagihan/riwayat sesuai rute di §10.
- **Dependency:** kontrak `fines`, `payments`, `deviceTokens`; nama rute dari Olivia.
- **UI:** S4-UI-25 | **AT:** S4-AT-27

### 6.4 Olivia - Jadwal, Sesi, Izin, Tagihan Praktikan, Midtrans

Olivia memegang jadwal/sesi Asprak, efek keputusan izin pada tagihan, dan seluruh sisi pembayaran. Olivia **tidak** memegang pembuatan tagihan atau notifikasi (milik Nadia).

#### S4-SRS-15 - Daftar kelas, jadwal, sesi Asprak

- **Aktor:** Asprak.
- **Deskripsi:** Tampilkan hanya kelas, jadwal, sesi yang ditugaskan.
- **Penerimaan:** Scope divalidasi Firestore/backend; Asprak tidak melihat distribusi di luar assignment.
- **Dependency:** kontrak assignment Asprak.
- **UI:** S4-UI-14 | **AT:** S4-AT-16

#### S4-SRS-16 - Buka dan tutup sesi

- **Aktor:** Asprak.
- **Deskripsi:** `terjadwal` → `dibuka` → `ditutup`.
- **Penerimaan:** Hanya Asprak pemilik/ditugaskan; realtime; penutupan menolak check-in baru.
- **Dependency:** kontrak status sesi; aturan pemisahan berkas dengan Nadia di §12.
- **UI:** S4-UI-15 | **AT:** S4-AT-17

#### S4-SRS-20 - Izin disetujui dan pembatalan denda

- **Aktor:** Asprak, sistem.
- **Deskripsi:** Saat izin disetujui, backend mencatat izin di permit dan attendance terkait berstatus `izin` (excused absence), bukan `hadir`, tanpa tagihan keterlambatan. Tagihan yang sudah ada dan belum dibayar dibatalkan otomatis.
- **Penerimaan:**
  - `permits.status=approved` dan `attendances.status=izin` terpisah dari status pembayaran.
  - Penetapan `izin` dan pembatalan tagihan dalam **satu transaksi backend**, dipicu `permits.status` → `approved`.
  - Izin disetujui sebelum tagihan dibuat → tagihan tidak terbentuk (diperiksa transaksi Nadia, S4-SRS-19).
  - Tagihan `unpaid` atau `failed` tanpa transaksi aktif → `cancelled`.
  - Status transaksi gateway tidak diubah keputusan izin.
  - Bila ada transaksi `pending` atau pembayaran `success`: rekonsiliasi/refund tidak ditebak client; menunggu K-04.
  - Izin ditolak tetap mengikuti aturan keterlambatan.
  - Pembatalan berulang/pemicu ganda aman (idempotent).
- **Dependency:** kontrak `fines` (Nadia); kontrak permit/attendance.
- **UI:** S4-UI-19 | **AT:** S4-AT-21, 21A

#### S4-SRS-21 - Daftar dan rincian tagihan

- **Aktor:** Praktikan.
- **Deskripsi:** Daftar/rincian tagihan: sesi, tanggal, nominal, `FineStatus`.
- **Penerimaan:** Hanya data milik UID aktif; riwayat tersedia offline setelah dibuka; nominal dan `FineStatus` dari backend; status transaksi payment ditampilkan terpisah bila ada.
- **Dependency:** kontrak `fines`; sebelum modul Nadia selesai pakai mock `FineSummary`.
- **UI:** S4-UI-20 | **AT:** S4-AT-22

#### S4-SRS-22 - Transaksi Midtrans lewat backend

- **Aktor:** Praktikan, backend, Midtrans.
- **Deskripsi:** Client memanggil endpoint backend; backend memanggil Midtrans Sandbox dan mengembalikan redirect/token.
- **Penerimaan:** Server key tidak di React Native; client tidak menentukan status berhasil; satu tagihan maksimal satu transaksi aktif; `payments.amount` integer Rupiah, `currency=IDR`, sama dengan fine.
- **UI:** S4-UI-21 | **AT:** S4-AT-23

#### S4-SRS-23 - Status pembayaran, webhook, verifikasi

- **Aktor:** Midtrans, backend.
- **Deskripsi:** Proses `PaymentStatus` (`pending`, `success`, `failed`, `expired`, `cancelled`) dan callback berulang secara aman. `payment_action_required` adalah event/UI state untuk transaksi `pending`, bukan status baru.
- **Penerimaan:** Signature webhook diverifikasi; callback berulang tidak menduplikasi sukses; status payment dan `FineStatus` berubah hanya dari hasil backend terverifikasi sesuai Aturan Bisnis; UI sinkron realtime/refresh.
- **UI:** S4-UI-22 | **AT:** S4-AT-24

#### S4-SRS-24 - Riwayat transaksi dan pembayaran

- **Aktor:** Praktikan.
- **Deskripsi:** Simpan entitas payment terpisah dari fine; tampilkan riwayat persisten.
- **Penerimaan:** Sesi, tanggal tagihan, nominal, waktu transaksi, `PaymentStatus`, `FineStatus` tersedia terpisah setelah app ditutup dan dibuka.
- **UI:** S4-UI-23 | **AT:** S4-AT-25

#### S4-SRS-27 - Security Midtrans

- **Aktor:** Backend.
- **Deskripsi:** Secret, signature, replay, ownership, idempotensi diproses aman di sisi pembayaran. Keamanan notifikasi (penerima, kebocoran antar-UID) menjadi tanggung jawab Nadia (S4-SRS-25, 26).
- **Penerimaan:** Tidak ada key/secret di app; signature webhook divalidasi; replay dedup; log tanpa secret; pembayaran hanya oleh pemilik tagihan.
- **UI:** S4-UI-26 | **AT:** S4-AT-28

## 7. Aturan bisnis dan transisi status

1. Sesi: `terjadwal` → `dibuka` → `ditutup`. Batas presensi dihitung dari `startsAt`.
2. Presensi sebelum/tepat pada `startsAt + gracePeriodMinutes` = tepat waktu.
3. Presensi setelah batas grace = terlambat.
4. Presensi setelah sesi ditutup ditolak.
5. Presensi ganda memakai ID deterministik `{sessionId}_{uid}`.
6. Izin disetujui = `permits.status=approved`; attendance terkait berstatus `izin` (excused absence), bukan `hadir`. Tidak ada boolean `excused`. Peserta tanpa record attendance = tidak hadir (bukan nilai `AttendanceStatus` tersimpan).
7. Izin disetujui tidak menghasilkan tagihan keterlambatan.
8. Setiap keterlambatan menghasilkan paling banyak satu tagihan `fines/{sessionId}_{uid}` (sama dengan ID attendance pemicu). Transaksi backend memeriksa keberadaan tagihan sebelum membuat.
9. Pembayaran tidak mengubah status attendance; status tagihan dan transaksi dipisahkan.
10. Payment dan Fine punya state terpisah. Hanya backend menetapkan state transaksi dari verifikasi Midtrans/webhook; client tidak dapat mengubah status tagihan/transaksi.
11. Seluruh pendaftaran praktikan (`enrollments/{classId}_{uid}`) dan penugasan Asprak (`asprakAssignments/{classId}_{uid}`) berskala **per kelas (`classId`)**; tidak ada distribusi keanggotaan per laboratorium (`laboratoryMembers` dihapus). Satu kelas memiliki **maksimal 2 Asprak aktif**.
12. Transfer anggota (praktikan maupun Asprak) dilakukan secara atomik antar-kelas pada mata kuliah yang sama tanpa menulis ulang jadwal, sesi, atau riwayat presensi lama; untuk Asprak, kelas tujuan tetap divalidasi tidak melebihi maksimal 2 Asprak aktif.
13. Realtime UI memakai listener Firestore pada dokumen/scope yang sudah diverifikasi.
14. **`FineStatus`** (keadaan tagihan): `unpaid` = belum ada pembayaran aktif; `pending` = ada transaksi aktif menunggu hasil/tindakan; `paid` = backend memverifikasi sukses; `failed` = percobaan terakhir terminal gagal/kedaluwarsa/dibatalkan dan tagihan masih bisa dibayar ulang; `cancelled` = tidak lagi dapat ditagih.
15. **`PaymentStatus`** (keadaan satu transaksi): `pending` = menunggu gateway/tindakan pengguna; `success` = sukses terverifikasi backend; `failed` = gateway/backend memverifikasi gagal; `expired` = kedaluwarsa; `cancelled` = dibatalkan dan terverifikasi.
16. Pemetaan: `PaymentStatus=pending` → `FineStatus=pending`; `success` terverifikasi → `paid`; terminal `failed|expired|cancelled` → `failed` selama tagihan payable. Tagihan yang sudah `cancelled` karena izin tidak boleh diaktifkan lagi oleh callback.
17. Transisi tagihan: `unpaid → pending → paid|failed`; `failed → pending` pada percobaan baru; `unpaid|failed → cancelled` hanya sebelum pembayaran sukses terverifikasi. `paid` tidak diturunkan callback berulang. Transisi transaksi: `pending → success|failed|expired|cancelled`; callback duplikat tidak membuat transaksi baru atau mengulang perubahan akhir.
18. Relasi mata kuliah laboratorium di `laboratories.courseIds` (array). Impor satu mata kuliah menambah ID tanpa mengganti relasi lain; filter dashboard mencocokkan `courseId` terpilih dengan anggota `courseIds`.
19. Nominal denda dan transaksi = integer Rupiah, `currency=IDR`; `payments.amount/currency` sama persis dengan fine; bukan desimal.
20. Sesi baru wajib punya `scheduleId`; legacy boleh tidak. Roster dengan `scheduleId` dicari via pasangan `scheduleId`+`classId`. Legacy: kandidat per `classId`, disaring hanya setelah jadwal target unik dapat ditentukan dari data otoritatif; `classId` saja tidak membuktikan keanggotaan jadwal. Enrollment dengan `scheduleIds` harus memuat jadwal target; tanpa `scheduleIds` hanya disertakan bila kelas punya satu jadwal berlaku atau sudah dipetakan eksplisit. Bila tidak pasti: tandai manual, jangan fallback ke seluruh enrollment kelas.
21. **Kepemilikan tulis `fines`:** Nadia hanya membuat dokumen (`unpaid`). Semua perubahan status berikutnya (`pending`, `paid`, `failed`, `cancelled`) hanya oleh backend Olivia lewat satu modul transisi bersama (§12). Tidak ada modul lain menulis `fines.status`.
22. **Kepemilikan tulis `attendances`:** check-in, `lateStatus`, `graceDeadlineAt`, pembatalan presensi = Nadia. `status=izin` akibat izin disetujui = backend Olivia. Bila attendance `izin` sudah ada, check-in Nadia memperlakukannya sebagai sudah tercatat dan menolak presensi baru.
23. Pembuatan tagihan (Nadia) dan pembatalan (Olivia) membaca/menulis `fines/{sessionId}_{uid}` dalam transaksi Firestore, sehingga urutan apa pun (izin sebelum, sesudah, atau bersamaan dengan keterlambatan) menghasilkan keadaan akhir sama: tidak ada tagihan aktif untuk izin disetujui.

## 8. Kontrak data dan model Firestore

Kolom “Penulis” = modul yang boleh menulis; modul lain hanya membaca.

### Koleksi

| Koleksi                                      | Field utama                                                                                                                                                                                                  | Penulis                                                                | Catatan                                                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `users/{uid}`                                | role, name, email, studentCode, active                                                                                                                                                                       | Nabila (role), auth existing                                           | Autentikasi/profile                                                                                       |
| `laboratories/{laboratoryId}`                | name, lantai, latitude, longitude, radius, gracePeriodMinutes, courseIds: string\[\], isActive, createdAt, updatedAt                                                                                         | Nabila                                                                 | `radius` meter; `gracePeriodMinutes` menit; status pakai `isActive`; satu lab banyak mata kuliah          |
| `laboratoryAssignments/{laboratoryId}_{uid}` | uid, role `aslab`, laboratoryId, grantedAt, revokedAt                                                                                                                                                        | Nabila                                                                 | Satu-satunya sumber scope Aslab; tidak diduplikasi sebagai `scopeIds` pada laboratory                     |
| `asprakAssignments/{classId}_{uid}`          | uid, classId, classIds (`[classId]`), scheduleIds, active, createdAt, updatedAt                                                                                                                               | Khanza                                                                 | Penugasan kerja Asprak per kelas (maksimal 2 Asprak aktif per kelas); dipakai oleh `syncAsprakAccess`     |
| `asprakDirectory/{uid}`                      | uid, name, email, semesterParity?, active, updatedAt                                                                                                                                                          | Admin/script migrasi                                                   | Sumber identitas Asprak untuk pemilihan per kelas dan bulk CSV global                                     |
| `praktikanEnrollments/{uid}`                 | uid, name, email, studentCode, semester, semesterParity, status (`pending`/`accepted`/`rejected`), createdAt, updatedAt, decidedAt, decidedBy, rejectionReason                                                  | Praktikan (buat/resubmit), Aslab (keputusan)                          | Pendaftaran praktikan per semester; hanya `accepted` yang masuk `studentDirectory`                        |
| `studentDirectory/{uid}`                     | name, studentCode, semester, semesterParity                                                                                                                                                                   | Admin/seed, Aslab (saat menyetujui pendaftaran)                        | Sumber identitas praktikan; dibuat dari pendaftaran yang disetujui                                        |
| `enrollments/{classId}_{uid}`                | praktikanId, praktikanName, studentCode, classId, courseId, semester, createdAt                                                                                                                               | Khanza, Nabila                                                         | Penempatan praktikan per kelas (distribusi); ID deterministik `{classId}_{uid}` mencegah pendaftaran ganda |
| `classes/{classId}`                          | courseId, className, semester, semesterParity, assistantUid                                                                                                                                                  | existing                                                               | Kelas lama tetap                                                                                          |
| `schedules/{scheduleId}`                     | classId, courseId, dayOfWeek, startTime, endTime, laboratoryId                                                                                                                                               | existing                                                               | `laboratoryId` = lokasi jadwal                                                                            |
| `sessions/{sessionId}`                       | classId, scheduleId?, laboratoryId, assistantUid, startsAt, endsAt, status                                                                                                                                   | Olivia (status via buka/tutup), existing (CRUD)                        | Sesi baru wajib `scheduleId`                                                                              |
| `attendances/{sessionId}_{uid}`              | sessionId, praktikanId, attendedAt, status: AttendanceStatus, attendanceMethod, lateStatus, graceDeadlineAt, latitude, longitude, distanceMeters, accuracyMeters, radiusMeters, laboratoryId, laboratoryName | Nadia (check-in, lateStatus, pembatalan); Olivia (hanya `status=izin`) | Koordinat = posisi saat presensi; jarak/akurasi/radius meter                                              |
| `permits/{sessionId}_{uid}`                  | praktikanId, sessionId, reason, status: PermitStatus, decidedBy, decidedAt                                                                                                                                   | Olivia (keputusan), existing (pengajuan)                               | Terpisah dari attendance dan payment                                                                      |
| `fines/{sessionId}_{uid}`                    | uid, sessionId, attendanceId, amount: integer, currency: `IDR`, status: FineStatus, createdAt, reason                                                                                                        | Nadia (create `unpaid`); Olivia (semua transisi)                       | `fineId` = ID dokumen; satu tagihan per attendance                                                        |
| `payments/{paymentId}`                       | fineId, uid, sessionId, gateway `midtrans`, gatewayOrderId, status: PaymentStatus, amount: integer, currency: `IDR`, createdAt, updatedAt                                                                    | Olivia                                                                 | `paymentId` = ID dokumen terpisah                                                                         |
| `deviceTokens/{installationId}`              | uid, token, platform, updatedAt                                                                                                                                                                              | Nadia                                                                  | Perangkat push                                                                                            |

Prinsip: `laboratoryAssignments` = scope laboratorium Aslab; `asprakAssignments/{classId}_{uid}` = penugasan kerja Asprak per kelas (maksimal 2 Asprak aktif per kelas); `enrollments/{classId}_{uid}` = keikutsertaan praktikan per kelas. Tidak ada koleksi keanggotaan laboratorium (`laboratoryMembers`).

Satuan: latitude/longitude derajat; radius, `distanceMeters`, `accuracyMeters` meter; `gracePeriodMinutes` menit; `amount` integer Rupiah.

### Kontrak baca antarmodul (praktikan dan enrollment)

- **Khanza - `PraktikanDirectoryReader.listEligiblePraktikans({ classId?, courseId?, semester?, semesterParity? })`** → `{ uid, name, studentCode, semester, semesterParity }[]`. Baca-saja; memfilter kandidat berdasarkan semester kelas dan menyembunyikan yang sudah terdaftar aktif pada `classId`.
- **Khanza - `distributionService` (`src/services/distributionService.ts`, UI: Distribusi Anggota):** `enrollPraktikanToClass`, `enrollMultiplePraktikansToClass`, `removePraktikanFromClass`, `transferPraktikanBetweenClasses`, `assignAsprakToClass` (maksimal 2 Asprak aktif per kelas), `removeAsprakFromClass`, dan `transferAsprakBetweenClasses`.
- **Nabila - `EnrollmentReader`:** `subscribeToScheduleRoster({ sessionId, scheduleId?, classId }, onData, onError)` membaca peserta dari `enrollments/{classId}_{uid}` untuk kebutuhan monitoring presensi Nadia.
- **Nadia hanya mengonsumsi `subscribeToScheduleRoster`** pada modul presensi.

### Kontrak tagihan Nadia ↔ Olivia

- `FineSummary` (dibaca Olivia, Khanza, trigger Nadia): `{ fineId, uid, sessionId, attendanceId, amount, currency, status, createdAt, reason }`.
- `PaymentResult` (ditulis Olivia, dibaca Nadia dan Khanza): `{ paymentId, fineId, uid, sessionId, status, amount, currency, updatedAt }`.
- Nadia menyediakan `createFineIfLate(attendanceRef)` di backend; berjalan di dalam transaksi check-in, mengikuti Aturan Bisnis 8, 21, 23.
- Olivia menyediakan `transitionFine(fineId, event)` dan `cancelFineForApprovedPermit(sessionId, uid)`; keduanya **satu-satunya jalur** mengubah `fines.status`.
- Kedua pihak memakai mock yang sama di awal sprint (§13) sampai integrasi nyata lulus uji.

### Shared enums

- `Role`: `aslab | asprak | praktikan` (`asisten`/`assistant` hanya kompatibilitas migrasi).
- `SessionStatus`: `terjadwal | dibuka | ditutup | dibatalkan` (bila migrasi menyetujui).
- `AttendanceStatus`: `hadir | izin | dibatalkan`. `izin` = excused absence saat permit `approved`; tanpa record = tidak hadir; tanpa boolean `excused`.
- `FineStatus`: `unpaid | pending | paid | failed | cancelled`.
- `PaymentStatus`: `pending | success | failed | expired | cancelled`.
- `PermitStatus`: `pending | approved | rejected`.
- `ImportRowStatus`: `pending | valid | invalid | accepted | rejected`.

## 9. Kontrak backend dan Midtrans

**Pemilik: Olivia.**

Backend utama = API terautentikasi + webhook. Firebase Spark tidak menjalankan Cloud Functions; `functions/` dan `firebase.json` sudah ada, tetapi deploy Functions butuh project **Blaze**. Secret Midtrans **tidak boleh** di React Native.

- **Pilihan A (direkomendasikan bila Blaze tersedia):** Firebase Callable/HTTPS Functions + Admin SDK + webhook HTTP; secret sebagai environment/secret terkelola. Memanfaatkan backend yang ada; client tidak mengubah Firestore langsung.
- **Pilihan B (gratis terbatas):** service Node di hosting gratis/edukasi dengan HTTPS dan environment secret. Butuh verifikasi identitas Firebase, webhook, persistence, monitoring. Free tier bisa sleep/berhenti/limit, jadi tidak aman tanpa batasan tertulis.
- Spark saja bukan solusi Midtrans yang berfungsi dan aman. Sampai hosting disetujui, Midtrans = blocker teknis (K-05).

### Endpoint minimum

| Endpoint                        | Auth                          | Respons                                                                                                                                    |
| ------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `createFinePayment({ fineId })` | Firebase ID token             | `{paymentId, gatewayOrderId, transactionToken, redirectUrl, paymentStatus}`                                                                |
| `verifyPayment({ paymentId })`  | Firebase ID token + ownership | `{paymentId, paymentStatus, amount, currency, verifiedAt}`                                                                                 |
| `midtransWebhook`               | Signature + HTTP              | Aman terhadap replay; cari `payments/{paymentId}` via `gatewayOrderId` terdaftar, verifikasi pemilik `uid`, `fineId`, `sessionId`, nominal |

- `fineId` = ID dokumen `fines/{fineId}` (`{sessionId}_{uid}`); “invoice”, “bill”, “tagihan denda” di UI = fine yang sama.
- `paymentId` = ID dokumen `payments`; `gatewayOrderId` unik per payment dan menghubungkan ke Midtrans.
- Webhook dan verify tidak boleh menerima status sukses dari payload client. Status gateway diverifikasi backend, lalu hanya `payments.status` dan `fines.status` yang diperbarui; attendance tidak berubah.
- `createFinePayment` menolak tagihan `cancelled` atau `paid`.
- `amount` integer Rupiah, `currency` selalu `IDR`; webhook memverifikasi nominal terhadap `payments.amount` dan `fines.amount`.

## 10. Kontrak notifikasi

**Pemilik: Nadia.** Payload push berisi `type` + ID entitas sesuai event; tanpa field generik `entityId`; `uid`/role dari payload client tidak dipercaya. Backend menentukan penerima dari `fines.uid`/`payments.uid`.

| Event                     | Payload                                               | Pemicu                                                         |
| ------------------------- | ----------------------------------------------------- | -------------------------------------------------------------- |
| `fine_created`            | `{ type, fineId, sessionId }`                         | Pembuatan dokumen `fines`                                      |
| `payment_success`         | `{ type, paymentId, fineId, sessionId }`              | `payments.status` → `success`                                  |
| `payment_failed`          | `{ type, paymentId, fineId, sessionId, reasonCode? }` | Transaksi terminal `failed`/`expired`                          |
| `payment_action_required` | `{ type, paymentId, fineId, sessionId, reasonCode? }` | Gateway masih `pending`, perlu tindakan pengguna (bukan gagal) |

Payload Sprint 3 tidak berubah: `session_opened` → `sessionId`; `schedule_changed` → `scheduleId`; `permit_result` → `permitId`.

`reasonCode` hanya konteks opsional event (bukan field `payments`/`fines`). Notifikasi dibangun backend, dikirim ke UID pemilik, dedup token. Device token saat ini hanya Android; iOS/web memerlukan development build/infrastruktur sesuai dan tidak boleh dinyatakan berhasil hanya dari Expo Go.

### Kontrak rute navigasi

Trigger/handler navigasi milik Nadia, layar tagihan/riwayat milik Olivia, sehingga:

- Olivia membuat satu berkas konstanta rute pada hari pertama: rute detail tagihan (terima `fineId`) dan rute riwayat pembayaran (terima `paymentId` opsional). Lokasi berkas diverifikasi terhadap struktur repo.
- Nadia mengimpornya di `useNotificationNavigation`: `fine_created` → detail tagihan; tiga event pembayaran → riwayat/detail pembayaran.
- Perubahan nama rute diumumkan ke kedua pihak.

## 11. UI/UX dan design system

- **Satu font: Nunito Sans** untuk semua (brand/wordmark termasuk). Comfortaa tidak dipakai.
- Skala (logical px): Brand 28/700; Display 32/700; Screen title 26/700; Section title 20/700; Subsection 18/600; Item title 16/600; Body 16/400; Secondary 14/400; Button 16/600; Form label 15/600; Input 16/400; Caption 13/400; Metadata 12/400. Tidak ada info penting < 12.
- Ukuran kecil lama dinaikkan pada layar terdampak. Teks mendukung font scaling perangkat.
- Pakai token `src/theme/index.ts`; tanpa warna/spacing ad hoc.
- Hierarchy: title singkat → context bar → ringkasan → aksi utama → detail sekunder.
- Hindari kartu berulang dekoratif; pakai list/table, divider, badge status, action sheet.
- Tiap modul: loading, empty, error + retry, success/undo bila relevan.
- Form bulk: pilih template → upload → review → konfirmasi → hasil. **Tidak ada kontrol yang menyetujui semua baris**; terima per baris independen.
- Mobile-first; tabel lebar scroll horizontal atau berubah ke list/card.
- Animasi singkat dan menghormati reduced motion; tanpa gradient/ikon acak.
- Aksesibilitas: touch target ≥ 44 dp, kontras AA, label, accessible role, pesan error deskriptif.

| UI ID     | Kebutuhan                                             | PIC    |
| --------- | ----------------------------------------------------- | ------ |
| S4-UI-01  | Header/scope dan manajemen role Aslab                 | Nabila |
| S4-UI-02  | Form single laboratorium                              | Nabila |
| S4-UI-03  | Detail/edit/status laboratorium                       | Nabila |
| S4-UI-04  | Wizard bulk laboratorium                              | Nabila |
| S4-UI-05  | Map/koordinat/radius/lokasi                           | Nabila |
| S4-UI-06  | Grace period setting                                  | Nabila |
| S4-UI-07  | Dashboard overview Aslab                              | Nabila |
| S4-UI-07A | Setup enrollment Aslab                                | Nabila |
| S4-UI-08  | Tambah single/multiple praktikan per kelas            | Khanza |
| S4-UI-09  | Wizard bulk CSV/Excel praktikan per kelas             | Khanza |
| S4-UI-10  | Tambah single/multiple Asprak per kelas (maks. 2)     | Khanza |
| S4-UI-11  | Wizard bulk CSV/Excel Asprak global semua kelas       | Khanza |
| S4-UI-12  | Transfer praktikan/Asprak antar-kelas                 | Khanza |
| S4-UI-13  | Dashboard history/filter/financial                    | Khanza |
| S4-UI-14  | Daftar kelas/jadwal/sesi Asprak                       | Olivia |
| S4-UI-15  | Kontrol buka/tutup sesi                               | Olivia |
| S4-UI-16  | Monitoring presensi realtime                          | Nadia  |
| S4-UI-17  | Status keterlambatan                                  | Nadia  |
| S4-UI-18  | Detail tagihan dan status keterlambatan (sisi Asprak) | Nadia  |
| S4-UI-19  | Review izin dengan excused absence                    | Olivia |
| S4-UI-20  | Daftar/rincian tagihan praktikan                      | Olivia |
| S4-UI-21  | Checkout Midtrans                                     | Olivia |
| S4-UI-22  | Status pending/success/failed/action                  | Olivia |
| S4-UI-23  | Riwayat pembayaran                                    | Olivia |
| S4-UI-24  | Notifikasi dan registration state                     | Nadia  |
| S4-UI-25  | Notifikasi fine/payment                               | Nadia  |
| S4-UI-26  | Error/security-safe state pembayaran                  | Olivia |

## 12. Pembagian file dan kepemilikan

Path bertanda _direncanakan_ belum ada; verifikasi struktur repo sebelum membuat. Setiap file utama punya satu owner; daftar ini mengalahkan deskripsi folder yang lebih luas.

| PIC    | Area                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nabila | `src/features/crud/LaboratoryFormScreen.tsx`, `src/services/laboratoryService.ts`, `src/hooks/useLaboratories.ts`, `src/features/assistant/AssistantHomeScreen.tsx`, `src/app/assistant.tsx`, `src/app/assistant/manage/enrollments.tsx`, `src/features/enrollment/EnrollmentManagementScreen.tsx`, `src/services/enrollmentService.ts`, `src/hooks/useEnrollments.ts` (enrollment = UI, logic, validasi, permission, test)                                                                                                                                                                                                                                                                                                                          |
| Khanza | `src/features/distribution/` (`AslabDistributionScreen.tsx`, impor CSV/Excel, transfer antar-kelas, history keuangan), `src/services/distributionService.ts`, `src/hooks/useDistribution.ts`, `src/app/aslab/distributions.tsx`, `src/app/aslab/distribution-bulk.tsx`, `src/app/aslab/distribution-transfer.tsx`                                                                                                                                                                                                                                                                                                                                                                                                   |
| Nadia  | Presensi/rekap: `src/app/assistant/attendance/index.tsx`, `src/app/assistant/attendance/[sessionId].tsx`, `src/features/assistant/AssistantAttendanceSummary.tsx`, `src/features/assistant/ClassRecapScreen.tsx`, `src/features/assistant/RekapScreen.tsx`, `src/services/attendanceService.ts`, `src/hooks/useAttendanceRecords.ts`; backend callable attendance + keterlambatan + tagihan (_direncanakan:_ `functions/src/fines/`). Notifikasi: `src/features/notification/`, `src/hooks/useNotificationNavigation.ts`, `useNotificationRegistration.ts`, `useNotificationStatus.ts`, `src/services/notificationService.ts`, `functions/src/sessionOpened.ts`, `scheduleChanged.ts`, `permitResult.ts`, trigger baru fine/payment (_direncanakan_) |
| Olivia | Izin: `src/services/permitService.ts`, `src/features/permit/AssistantPermitsScreen.tsx`. Daftar jadwal/sesi dan buka/tutup: layar/service terkait (verifikasi berkas aktual). Pembayaran (_direncanakan_): `src/features/payment/`, `src/services/paymentService.ts`, `src/hooks/useFines.ts`. Backend (_direncanakan_): `functions/src/payments/` (Midtrans, webhook, `fineTransitions`, `cancelFineForApprovedPermit`)                                                                                                                                                                                                                                                                                                                             |

### File bersama

- `src/types/praktikum.ts`, `src/types/index.ts`: **Khanza** (review Nabila/Nadia/Olivia); lainnya hanya mengonsumsi.
- `firestore.rules`: **Nabila** koordinator; Khanza/Nadia/Olivia mengirim kebutuhan rules dan test (Olivia: `fines`/`payments`; Nadia: `attendances`/`deviceTokens`), tidak edit langsung.
- `src/app/_layout.tsx`: **Nadia** (dahulu Jura). Olivia menyampaikan kebutuhan opsi stack layar pembayaran ke Nadia.
- `src/lib/firebase.ts`: **Nadia**, tanpa secret.
- `functions/src/index.ts`: **Nadia**; hanya re-export. PR hari pertama menambah `export * from './payments'`; setelah itu Olivia mengelola ekspor lewat barrel `functions/src/payments/index.ts` miliknya.
- `src/theme/index.ts`: **Nabila** (design token), dengan review UI.
- Modul `fineTransitions`: **Olivia**. Nadia tidak menulis `fines.status` setelah dokumen dibuat.
- Enrollment (`EnrollmentManagementScreen.tsx`, `enrollmentService.ts`, `useEnrollments.ts`, `assistant/manage/enrollments.tsx`): **Nabila** satu-satunya; Khanza dan Nadia hanya konsumen interface baca.
- Distribusi anggota & penugasan per kelas (`AslabDistributionScreen.tsx`, `BulkImportScreen.tsx`, `TransferScreen.tsx`, `distributionService.ts`, `useDistribution.ts`): **Khanza**; `EnrollmentReader` sesi tetap kompatibel untuk Nadia.

### Aturan pemisahan buka/tutup sesi dan presensi

Pada Sprint 2, buka/tutup sesi dan check-in berada di `attendanceService.ts`. Sprint 4: buka/tutup = Olivia (S4-SRS-16), presensi/keterlambatan/tagihan = Nadia.

1. Bila buka/tutup masih di `attendanceService.ts` (client) atau callable attendance (backend), Olivia memindahkannya ke berkas miliknya dalam satu PR kecil di awal sprint **tanpa perubahan perilaku** (usulan: `src/services/sessionControlService.ts`; backend `functions/src/sessionControl.ts`).
2. Nadia mengedit `attendanceService.ts` dan callable check-in **setelah PR itu merge**. Sebelumnya Nadia mengerjakan bagian yang tidak menyentuh berkas tersebut (monitoring dengan mock, modul `fines`, notifikasi).
3. Bila sudah terpisah di `main`, langkah ini tidak perlu.

## 13. Strategi pengerjaan paralel

**Awal sprint:**

1. Empat anggota menyepakati role, koleksi, enum, payload endpoint, field dokumen, kontrak tagihan Nadia–Olivia (§8), dan kontrak rute (§10).
2. Khanza menjaga tipe shared dan menyediakan interface baca identitas praktikan; Nabila tidak mengubah implementasi distribusi.
3. Nabila memiliki penuh enrollment dan menyediakan `EnrollmentReader` untuk Nadia; memakai mock `PraktikanDirectoryReader` sampai adapter nyata ada.
4. Nadia membangun UI monitoring dengan mock sessions dan mock `EnrollmentReader`; tidak mengubah service/hook/layar enrollment.
5. Olivia membangun UI sesi, tagihan, payment dengan mock `FineSummary`/`PaymentResult`, backend via emulator, webhook diuji dengan signed fixture.
6. Nadia membangun pembuatan tagihan dengan mock `cancelFineForApprovedPermit`; Olivia membangun pembatalan dengan fixture `fines` sendiri. Uji balapan S4-AT-21A setelah keduanya selesai.

**Integrasi bertahap:**

1. Kontrak role/data/status (termasuk pemisahan membership vs enrollment) disepakati di awal.
2. Nabila dan Khanza mengembangkan enrollment dan membership tanpa saling menunggu.
3. Nadia mengintegrasikan roster nyata Nabila setelah kedua modul lulus test kontrak.
4. Pembuatan tagihan (Nadia) diintegrasikan dengan transisi tagihan (Olivia) setelah unit dan mock contract lulus.
5. Notifikasi baru (Nadia) diuji dengan fixture event; integrasi FCM setelah trigger backend, `PaymentResult` Olivia, dan kontrak device token stabil.
6. Urutan minimum: role → laboratorium/distribusi/enrollment → sesi/presensi → tagihan → payment → notifikasi.
7. E2E terakhir: Firebase emulator (alur data) + Midtrans Sandbox (transaksi); remote push butuh development build yang mendukung FCM.

## 14. Dependency matrix

| Fitur                             | Data contract                                                  | Implementasi (PIC)                           | Backend eksternal               | Uji integrasi                         |
| --------------------------------- | -------------------------------------------------------------- | -------------------------------------------- | ------------------------------- | ------------------------------------- |
| Role/assignment                   | role, assignment                                               | Nabila, Khanza; rules Nabila                 | Firebase Auth/Firestore         | Auth emulators                        |
| Laboratorium/grace                | laboratories                                                   | Nabila                                       | Firestore                       | laboratory/Rules tests                |
| Bulk laboratorium                 | import row                                                     | Nabila                                       | Firestore                       | CSV/import unit                       |
| Bulk praktikan/Asprak             | directory reader + enrollments/asprakAssignments (maks 2/kls)  | Khanza                                       | Firestore                       | CSV/Excel unit + Rules/emulator       |
| Setup enrollment per kelas        | studentDirectory reader, classes, enrollments                  | Khanza, Nabila                               | Firestore                       | emulator + role guard                 |
| Roster sesi                       | EnrollmentReader (classId+scheduleId)                          | Nadia konsumsi; Nabila pemilik               | Firestore realtime              | mock dulu, emulator kemudian          |
| Transfer antar-kelas              | enrollments / asprakAssignments (mata kuliah sama)             | Khanza                                       | Firestore transaction           | unit + emulator                       |
| Dashboard overview                | sessions/schedules/enrollments                                 | Nabila                                       | Firestore realtime              | emulator/listener                     |
| Dashboard history                 | sessions/fines/payments                                        | Khanza (baca)                                | Firestore realtime              | mock, emulator/listener               |
| Daftar sesi, buka/tutup           | sessions, assignment                                           | Olivia                                       | Firestore/Functions             | attendance emulators                  |
| Monitoring presensi               | attendances, permits, roster                                   | Nadia                                        | Firestore realtime              | emulator + mock roster                |
| Keterlambatan + pembuatan tagihan | attendance, `gracePeriodMinutes`, fines                        | Nadia                                        | Functions/Firestore transaction | fine unit/emulator                    |
| Pembatalan tagihan saat izin      | permits, attendances, fines                                    | Olivia (batal), Nadia (buat)                 | Functions/Firestore transaction | emulator; S4-AT-21A                   |
| Tagihan dan Midtrans              | fines, payments                                                | Olivia                                       | Midtrans Sandbox, hosting       | mock webhook/sandbox                  |
| Notifikasi Sprint 3               | deviceTokens, payload                                          | Nadia                                        | FCM/Functions                   | emulator/mock FCM, dev build          |
| Notifikasi tagihan/payment        | fines/payments/deviceTokens                                    | Nadia (trigger), Olivia (data payment, rute) | FCM/Functions                   | fixture event, lalu dev build         |

## 15. Skenario uji penerimaan (AT)

| ID            | Skenario                                                                                                                                                                               | PIC                                  |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| S4-AT-01      | Akun lama `asisten` tidak langsung mendapat dashboard Aslab.                                                                                                                           | Nabila                               |
| S4-AT-02      | Aslab kelola scope-nya; Asprak tidak dapat mengubah laboratorium.                                                                                                                      | Nabila                               |
| S4-AT-03      | Single insert laboratorium valid/duplikat/range tampil tepat.                                                                                                                          | Nabila                               |
| S4-AT-04      | Edit/status laboratorium berhasil; nonaktif tidak dipakai sesi baru.                                                                                                                   | Nabila                               |
| S4-AT-05      | Tiga bulk flow: template terpisah, review baris independen.                                                                                                                            | Nabila, Khanza                       |
| S4-AT-06      | Konfigurasi radius berlaku pada presensi berikutnya.                                                                                                                                   | Nabila                               |
| S4-AT-07      | Presensi tepat pada batas grace = tepat waktu; satu detik sesudah = terlambat.                                                                                                         | Nabila (konfigurasi), Nadia (hitung) |
| S4-AT-08      | Dashboard realtime dari jadwal/sesi; filter course via `courseIds`; tanpa hitung ganda.                                                                                                | Nabila                               |
| S4-AT-09      | Aslab hanya melihat laboratorium dalam scope.                                                                                                                                          | Nabila                               |
| S4-AT-09A     | Hanya `aslab` boleh setup enrollment; Asprak, Praktikan, `asisten`/`assistant` ditolak UI dan backend.                                                                                 | Nabila                               |
| S4-AT-09B     | Aslab mendaftarkan mahasiswa ke jadwal; UID dan schedule benar via classId cocok; roster menerima record pada sesi terkait; sesi tanpa `scheduleId` pakai fallback legacy tervalidasi. | Nabila                               |
| S4-AT-09C     | UID sama pada schedule sama ditolak transaction; tetap bisa didaftarkan ke schedule lain valid.                                                                                        | Nabila                               |
| S4-AT-09D     | Ubah distribusi lab tanpa aksi enrollment; `scheduleIds` dan roster tidak berubah; Nadia membaca roster benar via `EnrollmentReader`.                                                  | Nabila, Khanza, Nadia                |
| S4-AT-09E     | Sesi legacy tanpa `scheduleId`: kandidat `classId` hanya setelah jadwal target unik; ambigu → manual, bukan seluruh kelas.                                                             | Nabila, Nadia                        |
| S4-AT-10      | Single & multiple insert praktikan per kelas valid; duplikat di kelas sama ditolak.                                                                                                    | Khanza                               |
| S4-AT-11      | Bulk CSV/Excel praktikan per kelas (format dokumen `enrollments`) menyimpan baris valid secara independen.                                                                             | Khanza                               |
| S4-AT-12      | Insert Asprak per kelas menyimpan `asprakAssignments/{classId}_{uid}` dan menolak bila kelas sudah memiliki 2 Asprak aktif.                                                            | Khanza                               |
| S4-AT-13      | Bulk CSV/Excel Asprak global lintas kelas memvalidasi `asprakDirectory`, `classId`, dan kuota kumulatif maks. 2 Asprak/kelas.                                                          | Khanza                               |
| S4-AT-14      | Transfer praktikan & Asprak antar-kelas pada mata kuliah yang sama atomik, menjaga kuota maks. 2 Asprak/kelas, dan tidak mengubah jadwal/sesi lama.                                    | Khanza                               |
| S4-AT-15      | Filter hari/minggu/bulan dan riwayat keuangan akurat.                                                                                                                                  | Khanza                               |
| S4-AT-16      | Asprak tidak melihat kelas di luar assignment.                                                                                                                                         | Olivia                               |
| S4-AT-17      | Buka/tutup sesi memicu status realtime.                                                                                                                                                | Olivia                               |
| S4-AT-18      | Presensi ganda dan setelah tutup ditolak; peserta tanpa catatan tampil tidak hadir.                                                                                                    | Nadia                                |
| S4-AT-19      | Keterlambatan dihitung dari `startsAt` + grace.                                                                                                                                        | Nadia                                |
| S4-AT-20      | Keterlambatan menghasilkan satu fine walau dipanggil berulang.                                                                                                                         | Nadia                                |
| S4-AT-21      | Izin disetujui → `attendances.status=izin`; tidak ada fine baru; fine `unpaid`/`failed` tanpa transaksi aktif dibatalkan; status transaksi tidak berubah.                              | Olivia                               |
| **S4-AT-21A** | Uji balapan: pembuatan tagihan (Nadia) vs persetujuan izin (Olivia) pada `{sessionId}_{uid}` sama; tiga urutan: izin dulu, tagihan dulu, bersamaan.                                    | Nadia, Olivia                        |
| S4-AT-22      | Praktikan hanya melihat fine miliknya.                                                                                                                                                 | Olivia                               |
| S4-AT-23      | Create payment hanya backend, mengembalikan redirect token; nilai integer `IDR`; tagihan `cancelled` ditolak.                                                                          | Olivia                               |
| S4-AT-24      | Webhook replay tidak membuat sukses ganda.                                                                                                                                             | Olivia                               |
| S4-AT-25      | Riwayat payment tetap ada setelah restart app.                                                                                                                                         | Olivia                               |
| S4-AT-26      | Carry-over notifikasi lolos permission/token/logout/navigation; remote hanya dinyatakan berhasil lewat dev build/production target yang mendukung.                                     | Nadia                                |
| S4-AT-27      | Notifikasi fine/payment ke UID tepat dan membuka rute benar (§10).                                                                                                                     | Nadia, Olivia                        |
| S4-AT-28      | Secret dan status payment tidak dapat dimanipulasi client.                                                                                                                             | Olivia                               |

### Test case detail

Semua berstatus **Belum dilaksanakan**.

| Test                                | PIC                 | Langkah                                                                                                                                             | Hasil diterima                                                                                                                                          |
| ----------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S4-AT-05a tiga bulk terpisah        | Nabila/Khanza       | Buka laboratorium, praktikan, Asprak dari menu berbeda; unduh tiga template.                                                                        | Nama file, header, alur review, validasi tidak bercampur; impor lab menambah `courseId` ke `courseIds` tanpa mengganti relasi lama.                     |
| S4-AT-05b review baris              | Nabila/Khanza       | Upload file valid+invalid+duplikat+kosong; edit satu baris; terima satu, tolak lainnya.                                                             | List bisa discroll; status per baris berubah; baris diterima tersimpan tanpa menunggu lainnya.                                                          |
| S4-AT-09A akses enrollment          | Nabila              | Buka setup dan panggil mutasi sebagai Aslab, Asprak, Praktikan, `asisten`/`assistant`.                                                              | Hanya Aslab scope-valid yang dapat memutasi; lainnya ditolak di UI dan backend.                                                                         |
| S4-AT-09B relasi mahasiswa/jadwal   | Nabila              | Pilih mahasiswa dari `PraktikanDirectoryReader`, daftarkan ke schedule yang classId-nya cocok, minta roster via sessionId/scheduleId/classId.       | Enrollment mengacu mahasiswa dan jadwal benar; hanya enrollment aktif masuk roster. Sesi baru selalu punya `scheduleId`.                                |
| S4-AT-09C enrollment ganda          | Nabila              | Tambah UID sama dua kali ke schedule sama; ulangi untuk schedule berbeda dalam kelas valid.                                                         | Schedule pertama satu relasi; penambahan kedua idempotent/ditolak; schedule lain tidak dianggap duplikat.                                               |
| S4-AT-09D distribusi independen     | Nabila/Khanza/Nadia | Ambil roster mock; pindah membership lab via service Khanza tanpa enrollment API; baca roster lagi.                                                 | Roster sama; membership dan enrollment terpisah; Nadia hanya pakai reader enrollment.                                                                   |
| S4-AT-09E fallback legacy           | Nabila/Nadia        | Roster sesi lama tanpa `scheduleId` pada kelas dengan dua schedule; validasi target; ulangi saat tidak ada target unik.                             | Roster hanya enrollment cocok schedule target; tanpa `scheduleIds` hanya bila satu schedule berlaku atau sudah dipetakan; ambigu ditandai manual.       |
| S4-AT-14 transfer tanpa jadwal      | Khanza              | Pindahkan satu praktikan dan satu Asprak ke lab lain; bandingkan schedule/session lama.                                                             | Assignment berubah; `scheduleId`, `sessionId`, laboratorium riwayat, attendance lama tidak berubah.                                                     |
| S4-AT-07/19 batas grace             | Nadia               | Presensi tepat `startsAt+grace` dan satu detik sesudahnya.                                                                                          | Pertama tepat waktu; kedua terlambat, dihitung sekali. `graceDeadlineAt` tersimpan; ubah grace sesudahnya tidak mengubah presensi lama.                 |
| S4-AT-20 invoice idempotent         | Nadia               | Panggil pembuatan tagihan dua kali (termasuk dua request bersamaan) untuk attendance sama.                                                          | Hanya `fines/{sessionId}_{uid}`; `attendanceId`/`sessionId` benar; tidak ada tagihan kedua; status awal `unpaid`.                                       |
| S4-AT-21 izin excused               | Olivia              | Setujui permit sebelum tagihan; ulangi saat tagihan `unpaid`/`failed` tanpa transaksi aktif; kasus pending terpisah.                                | Attendance `izin`, bukan `hadir`; tagihan belum ada atau `cancelled`; transaksi gateway tidak berubah. Pending/success ditandai perlu keputusan (K-04). |
| S4-AT-21A balapan                   | Nadia/Olivia        | Di emulator, jalankan pembuatan tagihan dan `cancelFineForApprovedPermit` pada pasangan sama: izin dulu; tagihan dulu; bersamaan (ulang ≥ 20 kali). | Keadaan akhir sama: attendance `izin`, tidak ada tagihan aktif (tanpa dokumen atau `cancelled`); tanpa dokumen ganda; tanpa error tak tertangani.       |
| S4-AT-24 webhook replay             | Olivia              | Kirim callback sukses valid dua kali, lalu status client palsu.                                                                                     | Sukses tercatat sekali; tagihan dikendalikan backend; status palsu ditolak.                                                                             |
| S4-AT-25 riwayat persist            | Olivia              | Tutup app, buka ulang, login sebagai pemilik tagihan.                                                                                               | Sesi, tanggal, nominal, waktu transaksi, status tetap ada.                                                                                              |
| S4-AT-26 remote notification        | Nadia               | Android dev build, dua akun, satu device masing-masing.                                                                                             | Hanya UID pemilik menerima; logout menghapus token; kegagalan kirim tidak memutus proses utama.                                                         |
| S4-AT-27 notifikasi tagihan/payment | Nadia/Olivia        | Buat tagihan; ubah `payments.status` ke `pending`, `success`, `failed` lewat backend Olivia; tekan tiap notifikasi.                                 | Satu notifikasi per perubahan status ke UID pemilik; tiap notifikasi membuka rute benar.                                                                |
| S4-UI-T1 tipografi                  | Semua               | Periksa brand, heading, body, button, form, caption di perangkat kecil/besar, font scaling aktif.                                                   | Satu family Nunito Sans; ukuran sesuai skala; tidak ada teks penting < 12; tanpa overflow.                                                              |
| S4-UI-T2 aksi duplikatif            | Semua               | Audit tiap layar baru/terdampak.                                                                                                                    | Satu aksi utama; aksi sekunder tidak duplikatif; state loading/empty/error/success ada.                                                                 |

## 16. Security dan validasi

- Role dan assignment Aslab/Asprak divalidasi lewat ID token/custom claim/profile di backend dan Firestore Rules.
- Rules menolak pembuatan/ubah laboratorium, enrollment, transfer di luar scope.
- Praktikan hanya membaca fine/payment miliknya.
- Client tidak menulis status payment/fine. Di Rules, `fines` dan `payments` hanya ditulis backend (Admin SDK).
- Secret Midtrans hanya di backend; React Native hanya menyimpan URL, token transaksi, payment ID.
- Webhook diverifikasi, replay dedup, audit log tanpa secret.
- Bulk import dibatasi ukuran, tipe, duplikat, jumlah baris; baris diterima diproses independen.
- Tidak ada manipulasi `izin` menjadi `hadir`.
- Notifikasi memvalidasi penerima; kegagalan notifikasi tidak rollback mutasi utama.

## 17. Definisi selesai Sprint 4

Selesai bila: semua FR dan UI ID punya PIC; tiap acceptance criteria punya AT; tiga bulk flow terpisah tersedia; role dan scope teruji; uji balapan S4-AT-21A lulus; payment backend dan webhook tervalidasi di sandbox; carry-over notifikasi tercatat; K-01 s.d. K-05 diputuskan atau dicatat sebagai blocker.

| Kelompok                                | FR               | PIC    | Status baseline                                                                                        |
| --------------------------------------- | ---------------- | ------ | ------------------------------------------------------------------------------------------------------ |
| Aslab/laboratorium/enrollment/dashboard | S4-SRS-01–08A    | Nabila | Role Aslab belum ada; laboratorium dasar, enrollment dasar, dashboard sebagian ada.                    |
| Distribusi dan history                  | S4-SRS-09–14     | Khanza | Membership, bulk/transfer, role Asprak, history keuangan belum ada.                                    |
| Presensi, keterlambatan, tagihan        | S4-SRS-17–19     | Nadia  | Presensi sebagian; keterlambatan dan tagihan belum ada.                                                |
| Push notification                       | S4-SRS-25–26     | Nadia  | Registrasi dan tiga trigger Sprint 3 sebagian; remote production dan notifikasi payment belum lengkap. |
| Sesi Asprak dan izin                    | S4-SRS-15–16, 20 | Olivia | Sesi/izin sebagian; pembatalan tagihan belum ada.                                                      |
| Midtrans/payment                        | S4-SRS-21–24, 27 | Olivia | Belum ada; arsitektur Blaze vs hosting gratis masih keputusan.                                         |

Hasil tiap kelompok dicatat sebagai Implemented / Blocked / Deferred beserta bukti file/test/build.

## 18. Matriks keterlacakan

| Kelompok                                                   | FR               | PIC    | UI              | AT               |
| ---------------------------------------------------------- | ---------------- | ------ | --------------- | ---------------- |
| Role, laboratorium, bulk lab, grace, enrollment, dashboard | S4-SRS-01–08A    | Nabila | S4-UI-01–07A    | S4-AT-01–09E     |
| Distribusi dan history                                     | S4-SRS-09–14     | Khanza | S4-UI-08–13     | S4-AT-10–15, 09D |
| Daftar sesi, buka/tutup                                    | S4-SRS-15–16     | Olivia | S4-UI-14–15     | S4-AT-16–17      |
| Monitoring presensi, keterlambatan, tagihan                | S4-SRS-17–19     | Nadia  | S4-UI-16–18     | S4-AT-18–20, 21A |
| Izin disetujui, pembatalan tagihan                         | S4-SRS-20        | Olivia | S4-UI-19        | S4-AT-21, 21A    |
| Tagihan praktikan, Midtrans                                | S4-SRS-21–24, 27 | Olivia | S4-UI-20–23, 26 | S4-AT-22–25, 28  |
| Push notification                                          | S4-SRS-25–26     | Nadia  | S4-UI-24–25     | S4-AT-26–27      |

## 19. Catatan revisi dan keputusan terbuka

**Catatan revisi:**

- `asisten`/`assistant` tidak disamakan otomatis dengan Aslab atau Asprak.
- Backend Midtrans mengikuti Firebase Functions bila Blaze; Spark dinyatakan tidak cukup.
- Tiga bulk insert dipisahkan tegas (daftar, template, proses).
- Beban final 34 poin per PIC.
- Data akhir dashboard dan history hanya dari Firestore; dummy tidak boleh jadi hasil akhir.
- **Baru di revisi ini:** pertukaran PIC Nadia–Olivia; Jura dihapus; kolom Penulis; Aturan Bisnis 21–23; kontrak tagihan dan rute; aturan pemisahan buka/tutup vs presensi; pemilik baru `_layout.tsx`, `src/lib/firebase.ts`, `functions/src/index.ts`; skenario S4-AT-21A.

**Keputusan terbuka** (tidak boleh diputuskan diam-diam; butuh keputusan sebelum implementasi bagian terkait):

| ID   | Pertanyaan                                                                                                                                                      | Dampak                                | Pemutus                 |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ----------------------- |
| K-01 | Nasib tagihan yang ada bila presensi pemicunya dibatalkan Asprak: dibatalkan, dibiarkan, atau manual?                                                           | Nadia (S4-SRS-17, 19), Olivia         | PM + dosen pengampu     |
| K-02 | Nominal denda: tetap per kejadian atau bergantung lama telat? (sumber hanya: tetap, integer Rupiah)                                                             | Nadia (S4-SRS-19), Olivia (S4-SRS-22) | PM + dosen pengampu     |
| K-03 | Bila izin disetujui sebelum ada attendance, apakah backend membuat attendance `izin` dan praktikan tidak boleh presensi sesudahnya? (Butir 22 mengasumsikan ya) | Olivia (S4-SRS-20), Nadia             | PM                      |
| K-04 | Izin disetujui setelah ada transaksi `pending` atau pembayaran `success`: rekonsiliasi/refund?                                                                  | Olivia (S4-SRS-20, 23)                | PM + dosen pengampu     |
| K-05 | Hosting backend Midtrans: Firebase Blaze atau layanan gratis terbatas?                                                                                          | Olivia (S4-SRS-22–23, 27), Nadia      | PM                      |
| K-06 | Struktur repo aktual untuk berkas _direncanakan_ dan lokasi fungsi buka/tutup sesi saat ini belum diverifikasi.                                                 | Semua PIC                             | Tiap PIC sebelum coding |

---

# BAGIAN V - KETENTUAN UMUM

1. Isi Sprint 1 dan 2 dipertahankan substansinya dari naskah sumber (diringkas agar mudah dibaca); satu-satunya koreksi isi adalah NIM Nabila.
2. Sprint 3 memperluas, bukan mengganti, sprint sebelumnya. Sprint 4 memperluas Sprint 3.
3. Perubahan requirement dicatat pada bagian sprint terkait dan disetujui pihak bertanggung jawab.
4. Kode kebutuhan lama tidak dipakai ulang tanpa penanda sprint (S3-, S4-).
5. Implementasi mengikuti struktur dan dependensi repository aktual, bukan menganggap semua path rencana sudah ada.
6. Koreksi dari SRS terpadu 27 November: kalimat pengantar yang menyebut “Sprint 3” dua kali telah diperbaiki; deskripsi kedua kini Sprint 4.
