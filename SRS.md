# SRS TandaIU — Sprint 4 (Revisi Pembagian PIC)

**Status:** Revisi spesifikasi Sprint 4 setelah pertukaran tanggung jawab Nadia dan Olivia\
**Tanggal revisi:** 29 November 2026\
**Anggota PIC:** Nabila, Khanza, Nadia, Olivia

## Ringkasan perubahan dari versi sebelumnya

Dokumen ini menggantikan Bagian IV (Sprint 4) pada SRS terpadu tanggal 27 November 2026. Isi Sprint 1, 2, dan 3 tidak diubah.

| Perubahan | Versi sebelumnya | Versi ini |
| --- | --- | --- |
| Daftar PIC | Nabila, Jura, Khanza, Olive | Nabila, Khanza, Nadia, Olivia |
| Nabila | S4-SRS-01–08A | Tidak berubah |
| Khanza | S4-SRS-09–14 | Tidak berubah |
| Nadia Azura Nurhaniya | Tidak ada di Sprint 4 | S4-SRS-17–19 dan S4-SRS-25–26 |
| Olivia Oktaviani | S4-SRS-15–20 (sebagai "Olive") | S4-SRS-15–16, S4-SRS-20–24, dan S4-SRS-27 |
| Jura | S4-SRS-21–27 | Tidak lagi tercantum sebagai PIC |

Akibat teknis dari pertukaran ini, yang diatur pada bagian-bagian di bawah:

1. Pembuatan tagihan denda (Nadia, S4-SRS-19) dan pembatalan tagihan saat izin disetujui (Olivia, S4-SRS-20) kini dipegang dua orang. Keduanya dikoordinasikan melalui kontrak state tagihan pada Bagian 7–8 dan skenario uji balapan S4-AT-21A.
2. Pembayaran Midtrans (Olivia) dan notifikasi pembayaran (Nadia) kini dipegang dua orang. Kontrak payload dan rute ada pada Bagian 10.
3. Berkas bersama yang sebelumnya dimiliki Jura (`_layout.tsx`, `src/lib/firebase.ts`, `functions/src/index.ts`) ditetapkan ulang pada Bagian 12.
4. Fungsi buka/tutup sesi (Olivia) dan presensi/rekap (Nadia) sebelumnya berada dalam satu pemilik. Aturan pemisahannya ada pada Bagian 12.
5. Konsumen roster sesi dari modul enrollment Nabila kini Nadia (S4-SRS-17), bukan Olivia.
6. Beban kerja dihitung ulang: tetap 34 poin per anggota (Bagian 5).

Asumsi: "Olive" pada versi sebelumnya adalah Olivia Oktaviani (24060124120050), dan Jura tidak lagi menjadi anggota tim Sprint 4. Jika asumsi ini salah, pembagian beban perlu dihitung ulang.

## 1. Pendahuluan

Sprint 4 memperluas aplikasi TandaIU dari pengelolaan asisten semester dan praktikan menjadi pemisahan tanggung jawab Aslab serta Asprak. Sprint ini menambahkan konfigurasi laboratorium lintas ruang, distribusi anggota, dashboard laboratorium, kalkulasi keterlambatan, tagihan denda, pembayaran Midtrans Sandbox, dan notifikasi pembayaran.

Dokumen ini ditulis berdasarkan audit kode aktual pada versi sebelumnya dan tidak diaudit ulang untuk revisi ini. Dokumen Sprint 1–3 tetap menjadi riwayat kebutuhan.

## 2. Tujuan dan ruang lingkup

1. Menyediakan peran Aslab dengan kewenangan mengelola laboratorium dalam cakupannya.
2. Memastikan role lama `asisten`/`assistant` dipetakan secara tegas ke Asprak atau Aslab.
3. Menyediakan alur single dan bulk insert yang terpisah untuk laboratorium, praktikan, dan Asprak.
4. Menyediakan dashboard realtime Aslab dari data jadwal dan sesi Firestore yang benar.
5. Membatasi Asprak pada kelas, jadwal, sesi, presensi, dan izin yang ditugaskan.
6. Menghitung keterlambatan, membuat tagihan idempotent, dan menjaga izin disetujui tidak menghasilkan denda.
7. Mengintegrasikan Midtrans Sandbox melalui backend yang aman.
8. Melengkapi carry-over push notification Sprint 3 dan menambahkan notifikasi tagihan serta pembayaran.

Di luar ruang lingkup: perubahan model sentimen; perubahan permanen identitas akademik sesi; pemindahan jadwal saat anggota dipindah laboratorium; penyimpanan secret Midtrans di React Native.

## 3. Aktor dan hak akses

| Aktor | Hak akses Sprint 4 |
| --- | --- |
| Aslab | Mengelola akun/role Aslab dalam ruang lingkupnya, laboratorium, anggota, lokasi/radius/grace period, serta dashboard seluruh laboratorium yang dikelolanya. Tidak boleh memindahkan jadwal atau mengubah pelaksanaan sesi. |
| Asprak | Melihat dan mengelola kelas, jadwal, sesi, presensi, dan izin yang ditugaskan kepadanya. Tidak dapat mendistribusikan anggota, memindahkan anggota antarlaboratorium, atau mengubah konfigurasi global laboratorium. |
| Praktikan | Mengikuti kelas/laboratorium, melakukan presensi, mengajukan izin, melihat tagihan, melakukan pembayaran melalui backend, serta melihat riwayat transaksi miliknya. |
| Backend terautentikasi | Memvalidasi role, kepemilikan ruang lingkup, transaksi Midtrans, webhook, idempotensi tagihan, dan pengiriman notifikasi. |

### Pemetaan role lama

| Kondisi akun saat ini | Role baru | Migrasi |
| --- | --- | --- |
| Profil `users/{uid}.role = 'asisten'` atau `assistant` | Belum otomatis menjadi Aslab atau Asprak | Admin/aslab berwenang menetapkan role baru setelah pemeriksaan custom assignment. Akun lama dipertahankan selama proses migrasi sebagai role kompatibilitas, tetapi rute baru tidak boleh menganggapnya berhak penuh. |
| Asisten pemilik kelas/sesi | Asprak pada kelas dan laboratorium yang ditugaskan | Isi data assignment (`assignedLaboratoryIds`, `assignedClassIds`, `assignedScheduleIds`) berdasarkan `assistantUid` lama. |
| Asisten pengelola laboratorium lintas scope | Aslab atau tetap Asprak sesuai keputusan operasional | Tidak boleh migrasi otomatis berdasarkan nama role lama. Buat field assignment Aslab dan catat audit migrasi. |
| `praktikan` | Praktikan | Tidak berubah. Kebutuhan enrollment dan studentCode tetap dipakai. |

Migrasi data pengguna tidak dilakukan lewat dokumen ini. Migrasi memakai script/admin terpisah yang disetujui pada sprint implementasi.

## 4. Kondisi implementasi awal berdasarkan audit repository

Tabel ini diambil dari audit pada versi sebelumnya. Kolom "Pemilik" diperbarui mengikuti pembagian baru.

| Modul | Pemilik | Kondisi saat audit | Bukti/catatan |
| --- | --- | --- | --- |
| Auth dan role | Nabila | Sebagian | `asisten` dan `assistant` dapat dipakai sebagai role lama; belum ada `aslab`/Asprak terpisah. `assistantSemesterParity` masih menjadi claim Asisten. |
| Laboratorium | Nabila | Sebagian | CRUD, lokasi/radius, lantai, aktif/nonaktif tersedia di `laboratoryService.ts`, `LaboratoryFormScreen.tsx`, dan rules `laboratories`. Belum ada scope Aslab, bulk import, grace period, atau assignment. |
| Kelas, jadwal, sesi | Olivia (daftar dan buka/tutup) | Sebagian | CRUD, Firestore, dan realtime tersedia. Sesi memiliki `assistantUid`, laboratorium, jadwal, dan status. Belum ada model assignment Aslab/Asprak yang eksplisit. |
| Enrollment | Nabila | Sebagian | `enrollmentService.ts` dan `enrollments` mendukung pendaftaran praktikan ke kelas. Arus distribusi laboratorium/bulk transfer belum tersedia. |
| Presensi | Nadia | Sebagian | Firebase callable functions memvalidasi identitas, status, enrollment, lokasi, QR, dan presensi ganda. Belum ada keterlambatan/denda/izin disetujui dalam tagihan. |
| Izin | Olivia | Sebagian | Izin, satu izin per sesi, review Asprak/Asisten tersedia. Belum ada relasi keputusan izin ke keputusan denda. |
| Push notification | Nadia | Sebagian | Android permission, token `deviceTokens`, refresh, logout removal, tiga backend trigger, navigation, dan unit test tersedia. iOS/web di luar implementasi Android saat ini. Kegagalan dan pengujian production perlu diverifikasi. |
| Midtrans dan denda | Olivia (pembayaran), Nadia (pembuatan tagihan) | Belum tersedia | Tidak ada koleksi, service, endpoint, webhook, atau dependency Midtrans pada repository. |
| Backend Firebase | Nadia (entrypoint) | Sebagian | `functions/` berisi callable attendance functions dan Firestore triggers untuk notification; `firebase.json` mengonfigurasi Functions dan emulator. Functions tidak berjalan pada Firebase Spark. |

### UI saat ini

Tema saat ini memakai dua keluarga font: Comfortaa untuk wordmark dan Nunito Sans untuk teks. Untuk Sprint 4, aplikasi memakai **satu keluarga font sans-serif, Nunito Sans**, untuk seluruh elemen termasuk brand/wordmark. Project sudah memiliki Nunito Sans 400/600/700/800 dan tidak memerlukan dependency font baru. Comfortaa tidak dipakai pada layar Sprint 4 maupun elemen brand baru. Identitas pink dan token warna yang ada dipertahankan, tetapi layar generic berisi kartu berulang dikurangi. Hierarchy berbasis konteks: header ringkas, ringkasan operasional, tabel/list padat, form bertahap, status jelas, serta empty/loading/error/success yang konsisten.

## 5. Pembagian tugas empat anggota

| PIC | NIM | Cakupan | Kebutuhan |
| --- | --- | --- | --- |
| Nabila Kayla Rafa | 24060124120022 | Manajemen role Aslab; data laboratorium (tambah satuan, edit, nonaktif, upload CSV/Excel, lokasi, radius, toleransi telat); dashboard overview realtime; pendaftaran mahasiswa ke jadwal praktikum (enrollment) | S4-SRS-01 s.d. S4-SRS-08A |
| Khanza Qaila | 24060124120011 | Distribusi anggota laboratorium (tambah satuan, upload massal CSV untuk praktikan dan Asprak, pindah lab); dashboard riwayat aktivitas laboratorium dan laporan keuangan denda | S4-SRS-09 s.d. S4-SRS-14 |
| Nadia Azura Nurhaniya | 24060124120019 | Pemantauan presensi realtime; penghitungan status telat otomatis; pembuatan tagihan denda Rupiah; push notification untuk jadwal, sesi, izin, tagihan, dan status pembayaran | S4-SRS-17 s.d. S4-SRS-19, S4-SRS-25 s.d. S4-SRS-26 |
| Olivia Oktaviani | 24060124120050 | Daftar jadwal dan buka-tutup sesi untuk Asprak; pembatalan denda otomatis saat izin disetujui; halaman tagihan praktikan; integrasi pembayaran denda lewat Midtrans Sandbox di backend | S4-SRS-15 s.d. S4-SRS-16, S4-SRS-20 s.d. S4-SRS-24, S4-SRS-27 |

### Rincian beban (skala 1/2/3/5/8)

| PIC | Rincian | Total |
| --- | --- | --: |
| Nabila | Role/scope 5 + laboratorium 5 + bulk laboratorium 8 + konfigurasi 3 + enrollment 8 + dashboard overview 5 | 34 |
| Khanza | Praktikan single/bulk 8 + Asprak single/bulk 8 + transfer 5 + history/filter 8 + integrasi dashboard 5 | 34 |
| Nadia | Monitoring presensi realtime 8 + keterlambatan 5 + tagihan denda idempotent 8 + carry-over push notification 8 + notifikasi tagihan dan pembayaran 5 | 34 |
| Olivia | Daftar sesi 5 + buka/tutup 5 + izin excused dan pembatalan denda 3 + tagihan praktikan dan transaksi Midtrans 8 + webhook, verifikasi, dan security 8 + riwayat pembayaran 5 | 34 |

Skala 1/2/3/5/8 dipakai berdasarkan kompleksitas UI, logic, backend, integrasi, dan pengujian. Beban Nabila dan Khanza tidak berubah. Total keempat anggota sama 34 poin, selisih beban 0%.

Catatan: poin Olivia sebelumnya memuat "presensi 8", "keterlambatan 5", dan "invoice 8" yang kini berpindah ke Nadia. Poin pembayaran (21) yang sebelumnya milik Jura berpindah ke Olivia, dan notifikasi (13) ke Nadia.

## 6. Kebutuhan fungsional per anggota

Setiap FR memiliki satu PIC utama dan dapat berkembang memakai shared contract tanpa mengubah kepemilikan file inti anggota lain.

### 6.1 Nabila — Aslab, Laboratorium, dan Enrollment

#### S4-SRS-01 — Role dan assignment Aslab

- **PIC:** Nabila
- **Aktor:** Aslab, sistem.
- **Deskripsi:** Sistem menyediakan role `aslab` dan membedakan hak Aslab dari Asprak. Aslab hanya mengelola laboratorium/assignment dalam scope yang diberikan.
- **Kriteria penerimaan:** Role lama tidak menjadi Aslab otomatis; role dan scope tervalidasi di backend/Rules; UI menyembunyikan aksi di luar scope.
- **UI:** S4-UI-01 | **AT:** S4-AT-01, S4-AT-02

#### S4-SRS-02 — Single insert laboratorium

- **PIC:** Nabila
- **Aktor:** Aslab.
- **Deskripsi:** Menambah satu laboratorium beserta nama, lantai, lokasi, radius, dan array mata kuliah `courseIds`.
- **Kriteria penerimaan:** Validasi format/range/duplikat, konfirmasi penyimpanan, data baru muncul realtime; satu laboratorium dapat terhubung ke beberapa mata kuliah melalui `courseIds`.
- **UI:** S4-UI-02 | **AT:** S4-AT-03

#### S4-SRS-03 — Kelola informasi dan status laboratorium

- **PIC:** Nabila
- **Aktor:** Aslab.
- **Deskripsi:** Mengubah dan menonaktifkan laboratorium tanpa menghapus riwayat.
- **Kriteria penerimaan:** Scope dan validasi backend ditegakkan; laboratorium nonaktif tidak dipakai sesi baru; riwayat tetap tersimpan.
- **UI:** S4-UI-03 | **AT:** S4-AT-04

#### S4-SRS-04 — Bulk insert laboratorium berdasarkan satu mata kuliah

- **PIC:** Nabila
- **Aktor:** Aslab.
- **Deskripsi:** Alur terpisah mengunggah CSV/Excel untuk satu mata kuliah; template berisi nama laboratorium, lantai, latitude, longitude, radius, gracePeriodMinutes, dan `courseId` konteks upload.
- **Kriteria penerimaan:** Template dapat diunduh; parsing, review scrollable, status per baris, edit/isi field kosong, terima/tolak per baris, notifikasi duplikat/invalid, konfirmasi massal, dan penyimpanan baris diterima satu per satu tanpa menunggu baris lain. `courseId` upload ditambahkan tanpa duplikasi ke array `laboratories/{laboratoryId}.courseIds`, dengan mempertahankan relasi mata kuliah yang sudah ada.
- **UI:** S4-UI-04 | **AT:** S4-AT-05

#### S4-SRS-05 — Konfigurasi lokasi, radius, dan cakupan presensi

- **PIC:** Nabila
- **Aktor:** Aslab.
- **Deskripsi:** Mengatur koordinat, radius, lantai, lokasi yang menjadi cakupan presensi.
- **Kriteria penerimaan:** Range valid; perubahan berlaku pada presensi berikutnya; presensi lama tidak berubah.
- **UI:** S4-UI-05 | **AT:** S4-AT-06

#### S4-SRS-06 — Grace period laboratorium/kebijakan praktikum

- **PIC:** Nabila
- **Aktor:** Aslab.
- **Deskripsi:** Mengatur `gracePeriodMinutes` yang digunakan untuk menentukan tepat waktu atau terlambat.
- **Kriteria penerimaan:** 0 atau bilangan bulat valid; tepat pada batas akhir grace dianggap tepat waktu; perubahan tidak mengubah data presensi lama.
- **UI:** S4-UI-06 | **AT:** S4-AT-07
- **Konsumen:** Nadia memakai nilai ini pada S4-SRS-18.

#### S4-SRS-07 — Dashboard overview Aslab

- **PIC:** Nabila
- **Aktor:** Aslab.
- **Deskripsi:** Menampilkan jumlah laboratorium, praktikan, status setiap laboratorium, nama/lokasi, waktu, jadwal berlangsung dan akan datang.
- **Kriteria penerimaan:** Semua agregat berasal dari koleksi Firestore aktual; realtime; filter mata kuliah mengikutsertakan laboratorium yang `courseIds`-nya memuat mata kuliah terpilih tanpa menghitung satu laboratorium lebih dari sekali; filter hari/minggu/bulan juga tersedia pada history Khanza.
- **UI:** S4-UI-07 | **AT:** S4-AT-08

#### S4-SRS-08 — Real-time scope dan data validasi dashboard

- **PIC:** Nabila
- **Aktor:** Aslab.
- **Deskripsi:** Menentukan query scope Aslab, relasi laboratory→schedule→session→class→enrollment, filter mata kuliah melalui `laboratories.courseIds`, dan penanganan pembaruan realtime.
- **Kriteria penerimaan:** Data lintas laboratorium tidak dapat dibaca bila di luar scope; filter course hanya mencakup laboratorium yang `courseIds`-nya memuat `courseId` terpilih; listener berhenti saat layar tidak aktif; keadaan loading/empty/error tersedia.
- **UI:** S4-UI-07 | **AT:** S4-AT-09

#### S4-SRS-08A — Setup enrollment mahasiswa Aslab untuk jadwal/sesi baru

- **PIC:** Nabila
- **Aktor:** Aslab.
- **Deskripsi:** Nabila bertanggung jawab end-to-end atas UI, logic, validasi, permission, dan pengujian setup enrollment. Aslab mendaftarkan mahasiswa sebagai peserta pada jadwal praktikum tertentu. Ini berbeda dari distribusi laboratorium: distribusi mengelola keanggotaan mahasiswa/Asprak di laboratorium, sedangkan enrollment menghubungkan mahasiswa dengan jadwal/kelas praktikum.
- **Batas akses:** Setup enrollment hanya tersedia bagi role `aslab` melalui guard dan otorisasi backend/Firestore Rules. Role lama `asisten`/`assistant`, Asprak, dan Praktikan tidak dapat membuat, mengubah, atau menghapus enrollment.
- **Kontrak:** Record enrollment memuat `praktikanId`, `classId`, `courseId`, `scheduleIds`, `semester`, `semesterParity`, `active`, `createdAt`, dan `updatedAt`. `praktikanId` berisi Firebase UID mahasiswa. Schedule harus berada pada `classId`/`courseId` yang sama. ID enrollment adalah `{classId}_{uid}`; penambahan jadwal harus atomik dan unik per pasangan `{scheduleId}_{uid}` pada `scheduleIds`, sehingga mahasiswa tidak terdaftar ganda pada jadwal yang sama. Lokasi jadwal bersumber dari `schedules/{scheduleId}.laboratoryId`, bukan dari `laboratoryMembers` atau salinan `laboratoryId` pada enrollment. Sesi baru wajib memiliki `scheduleId`; sesi legacy boleh tidak memilikinya.
- **Alur roster:** Jika sesi memiliki `scheduleId`, roster mengambil enrollment aktif yang cocok pada kedua field `scheduleId` dan `classId`. Untuk sesi legacy tanpa `scheduleId`, reader mengambil kandidat aktif berdasarkan `classId`, lalu memvalidasi jadwal target secara unik dari data sesi/jadwal dan menyaring enrollment berdasarkan `scheduleIds`. Enrollment legacy tanpa `scheduleIds` hanya dapat disertakan jika kelas memiliki satu jadwal yang berlaku atau relasinya sudah dipetakan secara eksplisit; jika roster aman tidak dapat ditentukan, tandai untuk pemeriksaan/pemetaan manual dan jangan mengembalikan seluruh mahasiswa kelas. Perubahan enrollment tidak mengubah distribusi laboratorium secara otomatis, dan perubahan distribusi laboratorium tidak mengubah enrollment jadwal tanpa aksi enrollment eksplisit Aslab.
- **Kriteria penerimaan:** Aslab dapat mendaftarkan mahasiswa ke jadwal praktikum yang tersedia; enrollment terhubung ke mahasiswa dan jadwal/kelas yang benar; role selain Aslab ditolak pada UI maupun backend; mahasiswa yang sama tidak dapat didaftarkan dua kali pada jadwal yang sama; **Nadia** memperoleh roster peserta sesi melalui interface baca enrollment Nabila; penambahan/pemindahan keanggotaan laboratorium tidak mengubah enrollment; penarikan enrollment tidak menghapus riwayat presensi atau enrollment sesi yang telah selesai.
- **UI:** S4-UI-07A
- **Dependency:** role/scope contract yang dibekukan di awal sprint; interface baca mahasiswa milik Khanza; class/schedule/session contract yang dibaca tanpa menunggu implementasi Nadia.
- **AT:** S4-AT-09A (izin role), S4-AT-09B (create dan relasi jadwal), S4-AT-09C (duplikasi), S4-AT-09D (roster Nadia dan independensi dari transfer lab), S4-AT-09E (data legacy)

### 6.2 Khanza — Distribusi Anggota dan Dashboard History

#### S4-SRS-09 — Single insert praktikan

- **PIC:** Khanza
- **Aktor:** Aslab.
- **Deskripsi:** Menambahkan satu praktikan sebagai anggota laboratorium tertentu. Fitur ini mengelola keanggotaan laboratorium saja dan bukan pendaftaran peserta jadwal praktikum.
- **Kriteria penerimaan:** UID/studentCode unik; validasi identitas; keanggotaan ganda pada laboratorium yang sama ditolak; pembuatan keanggotaan tidak membuat atau mengubah enrollment.
- **UI:** S4-UI-08 | **AT:** S4-AT-10
- **Dependency:** interface baca identitas mahasiswa yang dapat dikonsumsi Nabila; tidak ada dependency implementasi pada modul enrollment.

#### S4-SRS-10 — Bulk insert praktikan

- **PIC:** Khanza
- **Aktor:** Aslab.
- **Deskripsi:** Alur bulk terpisah untuk menambahkan praktikan sebagai anggota laboratorium memakai template `studentCode,name,email,semester,laboratoryId`; file ini tidak memuat `classId` atau enrollment.
- **Kriteria penerimaan:** Download template, review scrollable, status per baris, edit/isi kosong, terima/tolak individu, duplikat/invalid diberitahukan, konfirmasi sebelum simpan; penyimpanan hanya mengubah membership laboratorium dan tidak membuat atau mengubah enrollment.
- **UI:** S4-UI-09 | **AT:** S4-AT-11

#### S4-SRS-11 — Single insert Asprak

- **PIC:** Khanza
- **Aktor:** Aslab.
- **Deskripsi:** Menugaskan satu akun Asprak ke satu atau lebih laboratorium/kelas yang valid.
- **Kriteria penerimaan:** Akun role lama diverifikasi/migrasi dinyatakan; scope assignment tersimpan; tidak ada distribusi praktikan dari Asprak.
- **UI:** S4-UI-10 | **AT:** S4-AT-12

#### S4-SRS-12 — Bulk insert Asprak

- **PIC:** Khanza
- **Aktor:** Aslab.
- **Deskripsi:** Alur bulk terpisah memakai template `email,name,semesterParity,laboratoryId,classId`.
- **Kriteria penerimaan:** Sama dengan proses bulk lain: template, review, status per baris, edit/isi, terima/tolak, duplikat/invalid, konfirmasi.
- **UI:** S4-UI-11 | **AT:** S4-AT-13

#### S4-SRS-13 — Transfer praktikan dan Asprak

- **PIC:** Khanza
- **Aktor:** Aslab.
- **Deskripsi:** Memindahkan satu atau banyak praktikan/Asprak sebagai anggota dari laboratorium asal ke tujuan, dengan riwayat assignment yang dipisah dari riwayat enrollment jadwal dan sesi.
- **Kriteria penerimaan:** Konfirmasi dan actor; anggota praktikan dan Asprak ditangani dengan role validation yang sesuai; jadwal, sesi, enrollment, dan riwayat sesi lama tidak ditulis ulang. Transfer laboratorium tidak otomatis mendaftarkan atau menghapus mahasiswa dari jadwal praktikum.
- **UI:** S4-UI-12 | **AT:** S4-AT-14

#### S4-SRS-14 — Dashboard history dan riwayat keuangan

- **PIC:** Khanza
- **Aktor:** Aslab.
- **Deskripsi:** Menyediakan filter hari/minggu/bulan untuk riwayat aktivitas laboratorium dan riwayat keuangan denda.
- **Kriteria penerimaan:** Query rentang tanggal diterapkan pada jadwal/sesi/transaksi; total denda, status pembayaran, praktikan, sesi, dan laboratorium ditampilkan; data denda hanya berasal dari Firestore.
- **UI:** S4-UI-13 | **AT:** S4-AT-15
- **Dependency:** kontrak `fines` (Nadia membuat dokumen) dan `payments` (Olivia menulis dokumen); Khanza hanya membaca. Selama modul keduanya belum selesai, Khanza memakai mock sesuai kontrak pada Bagian 8.

### 6.3 Nadia — Presensi, Keterlambatan, Tagihan Denda, dan Notifikasi

Nadia memegang sisi presensi dan pembuatan tagihan, serta seluruh push notification. Nadia tidak memegang pembayaran Midtrans, perubahan status tagihan setelah dibuat, maupun keputusan izin; semuanya milik Olivia.

#### S4-SRS-17 — Monitoring dan pengelolaan presensi

- **PIC:** Nadia
- **Aktor:** Asprak.
- **Deskripsi:** Memantau presensi realtime per sesi dan membatalkan data presensi yang salah bila kewenangan mengizinkan. Keputusan izin (setujui/tolak) dikelola Olivia pada S4-SRS-20; layar Nadia hanya menampilkan statusnya.
- **Kriteria penerimaan:**
  - Status presensi `hadir`, `izin` (excused absence), dan `dibatalkan` dibedakan.
  - Peserta tanpa catatan presensi ditampilkan sebagai tidak hadir. Daftar peserta diambil dari roster sesi melalui `EnrollmentReader` milik Nabila.
  - Status izin dibaca dari `permits/{sessionId}_{uid}.status`; layar presensi tidak mengubah keputusan izin.
  - Pembatalan presensi tidak membuat tagihan otomatis ganda.
  - Perubahan tersinkron realtime; Asprak tidak mengubah distribusi anggota.
  - Asprak hanya melihat sesi dalam assignment-nya.
- **UI:** S4-UI-16 | **AT:** S4-AT-18
- **Dependency:** roster dari Nabila (S4-SRS-08A); data sesi dan assignment; kontrak attendance/permit.
- **Keputusan terbuka:** efek pembatalan presensi pada tagihan yang sudah ada (lihat K-01).

#### S4-SRS-18 — Perhitungan keterlambatan

- **PIC:** Nadia
- **Aktor:** Sistem, Asprak.
- **Deskripsi:** Membandingkan waktu presensi terhadap waktu mulai sesi ditambah `gracePeriodMinutes`. Perhitungan dilakukan di backend pada saat presensi dicatat, bukan di aplikasi.
- **Kriteria penerimaan:**
  - Presensi pada atau sebelum `startsAt + gracePeriodMinutes` dianggap tepat waktu.
  - Presensi setelah batas dicatat terlambat.
  - Presensi setelah sesi ditutup ditolak.
  - `gracePeriodMinutes` dibaca dari laboratorium sesi saat presensi dicatat, lalu batas yang dipakai disimpan pada attendance sebagai `graceDeadlineAt` agar perubahan grace berikutnya tidak mengubah presensi lama.
  - Hasil disimpan pada `lateStatus` di attendance.
- **UI:** S4-UI-17 | **AT:** S4-AT-19
- **Dependency:** `gracePeriodMinutes` dari Nabila (S4-SRS-06); sesi dan laboratorium.

#### S4-SRS-19 — Tagihan denda idempotent

- **PIC:** Nadia
- **Aktor:** Sistem.
- **Deskripsi:** Membuat satu tagihan per kejadian keterlambatan dengan UID praktikan, `sessionId`, `attendanceId`, nominal tetap sebagai integer Rupiah (`currency=IDR`), dan status awal `unpaid`.
- **Kriteria penerimaan:**
  - Dokumen `fines/{sessionId}_{uid}` menjadi satu-satunya ID tagihan untuk attendance `attendances/{sessionId}_{uid}`.
  - `amount` integer dan `currency` bernilai `IDR`.
  - Transaksi backend memeriksa keberadaan tagihan sebelum membuatnya sehingga pemanggilan berulang atau bersamaan tidak membuat tagihan kedua.
  - Presensi ganda tidak membuat tagihan ganda.
  - Dalam transaksi pembuatan, backend membaca `permits/{sessionId}_{uid}` dan attendance terkait; jika izin sudah `approved` atau attendance berstatus `izin`, tagihan tidak dibuat.
  - Setelah dibuat, Nadia tidak mengubah status tagihan. Semua transisi status berikutnya dilakukan modul Olivia (Aturan Bisnis butir 21).
  - Pembayaran tidak mengubah attendance.
- **UI:** S4-UI-18 | **AT:** S4-AT-20, S4-AT-21A
- **Dependency:** kontrak `fines`; nominal denda (lihat K-02).

#### S4-SRS-25 — Carry-over push notification Sprint 3

- **PIC:** Nadia
- **Aktor:** Sistem, pengguna.
- **Deskripsi:** Menyelesaikan izin notifikasi, registrasi token, refresh token, penghapusan saat logout, kegagalan jaringan, validasi penerima, navigasi, serta trigger pembukaan sesi, perubahan jadwal, dan keputusan izin.
- **Kriteria penerimaan:** Fitur ditandai oleh bukti di audit: Android saat ini sebagian tersedia; trigger dan test tersedia; sisa implementasi production, kebijakan iOS/web, dan observability ditutup atau didokumentasikan sebagai blocker terukur.
- **UI:** S4-UI-24 | **AT:** S4-AT-26
- **Dependency:** `deviceTokens` dan backend notification yang sudah ada.

#### S4-SRS-26 — Notifikasi tagihan dan pembayaran

- **PIC:** Nadia
- **Aktor:** Sistem, Praktikan.
- **Deskripsi:** Mengirim notifikasi saat tagihan baru dibuat (`fine_created`), pembayaran berhasil (`payment_success`), pembayaran gagal (`payment_failed`), dan pembayaran memerlukan tindakan lanjutan (`payment_action_required`).
- **Kriteria penerimaan:**
  - Notifikasi berbasis backend dan dikirim ke UID pemilik tagihan/transaksi.
  - `fine_created` dipicu pembuatan dokumen `fines`; ketiga event pembayaran dipicu perubahan `payments.status` yang ditulis backend Olivia dan hanya terkirim sekali per perubahan status.
  - Kegagalan notifikasi tidak mengubah status pembayaran atau tagihan.
  - Menekan notifikasi membuka tagihan atau riwayat terkait sesuai rute yang disepakati pada Bagian 10.
- **UI:** S4-UI-25 | **AT:** S4-AT-27
- **Dependency:** kontrak `fines`, `payments`, dan `deviceTokens`; nama rute layar tagihan dan riwayat dari Olivia.

### 6.4 Olivia — Jadwal, Sesi, Izin, Tagihan Praktikan, dan Midtrans

Olivia memegang jadwal dan sesi Asprak, efek keputusan izin pada tagihan, serta seluruh sisi pembayaran. Olivia tidak memegang pembuatan tagihan atau notifikasi; keduanya milik Nadia.

#### S4-SRS-15 — Daftar kelas, jadwal, dan sesi Asprak

- **PIC:** Olivia
- **Aktor:** Asprak.
- **Deskripsi:** Menampilkan hanya kelas, jadwal, dan sesi yang ditugaskan.
- **Kriteria penerimaan:** Scope divalidasi Firestore/backend; Asprak tidak melihat distribusi di luar assignment.
- **UI:** S4-UI-14 | **AT:** S4-AT-16
- **Dependency:** kontrak assignment Asprak.

#### S4-SRS-16 — Buka dan tutup sesi

- **PIC:** Olivia
- **Aktor:** Asprak.
- **Deskripsi:** Membuka sesi saat praktikum dimulai dan menutup setelah selesai melalui transisi `terjadwal` → `dibuka` → `ditutup`.
- **Kriteria penerimaan:** Hanya Asprak pemilik/ditugaskan yang dapat membuka/menutup; sesi realtime; penutupan menolak check-in baru.
- **UI:** S4-UI-15 | **AT:** S4-AT-17
- **Dependency:** kontrak status sesi. Aturan pemisahan berkas dengan Nadia ada pada Bagian 12.

#### S4-SRS-20 — Penanganan izin disetujui dan pembatalan denda

- **PIC:** Olivia
- **Aktor:** Asprak, sistem.
- **Deskripsi:** Saat izin disetujui, backend mencatat izin pada dokumen permit dan attendance terkait dengan status `izin` (excused absence), tanpa mengubahnya menjadi `hadir`, dan tanpa membuat tagihan keterlambatan. Tagihan yang sudah ada dan belum dibayar dibatalkan otomatis.
- **Kriteria penerimaan:**
  - `permits.status=approved` dan `attendances.status=izin` tetap terpisah dari status pembayaran.
  - Penetapan `izin` pada attendance dan pembatalan tagihan dilakukan dalam satu transaksi backend, dipicu perubahan `permits.status` menjadi `approved`.
  - Izin disetujui sebelum tagihan dibuat: tagihan tidak terbentuk (pemeriksaan ini dilakukan transaksi pembuatan milik Nadia pada S4-SRS-19).
  - Tagihan berstatus `unpaid` atau `failed` tanpa transaksi aktif dibatalkan (`FineStatus=cancelled`).
  - Status transaksi gateway tidak diubah oleh keputusan izin.
  - Jika sudah ada transaksi gateway `pending` atau pembayaran terverifikasi `success`, status dan rekonsiliasi/refund tidak ditebak client dan mengikuti keputusan yang belum ditetapkan (K-04).
  - Izin ditolak tetap mengikuti aturan keterlambatan.
  - Pembatalan berulang atau pemicu ganda aman (idempotent).
- **UI:** S4-UI-19 | **AT:** S4-AT-21, S4-AT-21A
- **Dependency:** kontrak `fines` dari Nadia; kontrak permit/attendance.

#### S4-SRS-21 — Daftar dan rincian tagihan

- **PIC:** Olivia
- **Aktor:** Praktikan.
- **Deskripsi:** Menampilkan daftar dan rincian tagihan milik praktikan beserta sesi, tanggal, nominal, dan `FineStatus`.
- **Kriteria penerimaan:** Hanya data milik UID aktif; riwayat tersedia offline setelah dibuka; nominal dan `FineStatus` berasal dari backend; status payment transaction ditampilkan sebagai status terpisah bila ada transaksi.
- **UI:** S4-UI-20 | **AT:** S4-AT-22
- **Dependency:** kontrak `fines`; sebelum modul Nadia selesai, memakai mock `FineSummary`.

#### S4-SRS-22 — Transaksi Midtrans melalui backend

- **PIC:** Olivia
- **Aktor:** Praktikan, backend, Midtrans.
- **Deskripsi:** Client memanggil endpoint backend untuk membuat transaksi; backend memanggil Midtrans Sandbox dan mengembalikan redirect/token.
- **Kriteria penerimaan:** Server key tidak ada di React Native; client tidak menentukan status berhasil; tagihan dapat memiliki satu transaksi aktif; `payments.amount` adalah integer Rupiah dengan `currency=IDR` dan sama dengan fine terkait.
- **UI:** S4-UI-21 | **AT:** S4-AT-23
- **Dependency:** backend dan kontrak fine.

#### S4-SRS-23 — Status pembayaran, webhook, dan verifikasi

- **PIC:** Olivia
- **Aktor:** Midtrans, backend.
- **Deskripsi:** Memproses status transaksi `PaymentStatus` (`pending`, `success`, `failed`, `expired`, `cancelled`) serta callback berulang secara aman. `payment_action_required` adalah event/UI state untuk transaksi yang masih `pending`, bukan nilai status baru.
- **Kriteria penerimaan:** Signature webhook diverifikasi; callback berulang tidak menduplikasi transaksi sukses; status payment dan `FineStatus` berubah hanya sesuai hasil backend terverifikasi dan transisi pada Aturan Bisnis; UI pembayaran disinkronkan realtime atau setelah refresh.
- **UI:** S4-UI-22 | **AT:** S4-AT-24
- **Dependency:** kontrak backend Midtrans.

#### S4-SRS-24 — Riwayat transaksi dan pembayaran

- **PIC:** Olivia
- **Aktor:** Praktikan.
- **Deskripsi:** Menyimpan entitas payment transaction terpisah dari fine bill dan menampilkan riwayat persisten.
- **Kriteria penerimaan:** Informasi sesi, tanggal tagihan, nominal, waktu transaksi, `PaymentStatus`, dan status tagihan `FineStatus` tersedia secara terpisah setelah aplikasi ditutup dan dibuka kembali.
- **UI:** S4-UI-23 | **AT:** S4-AT-25
- **Dependency:** kontrak fine/payment.

#### S4-SRS-27 — Security Midtrans

- **PIC:** Olivia
- **Aktor:** Backend.
- **Deskripsi:** Memastikan secret, signature, replay, ownership, dan idempotensi diproses secara aman pada sisi pembayaran. Keamanan notifikasi (penerima dan kebocoran data antar-UID) menjadi tanggung jawab Nadia pada S4-SRS-25 dan S4-SRS-26.
- **Kriteria penerimaan:** Tidak ada key/secret di aplikasi; webhook validasi signature; replay dedup; log tidak memuat secret; pembayaran hanya dapat dibuat oleh pemilik tagihan.
- **UI:** S4-UI-26 | **AT:** S4-AT-28
- **Dependency:** backend/shared contract.

## 7. Aturan bisnis dan transisi status

1. Transisi sesi tetap `terjadwal` → `dibuka` → `ditutup`. Batas presensi dihitung dari `startsAt`.
2. Presensi sebelum atau tepat pada `startsAt + gracePeriodMinutes` dianggap tepat waktu.
3. Presensi setelah batas grace dianggap terlambat.
4. Presensi setelah sesi ditutup ditolak.
5. Presensi ganda memakai ID deterministik `{sessionId}_{uid}`.
6. Izin disetujui disimpan sebagai `permits.status=approved`; catatan attendance terkait berstatus `izin` (excused absence), bukan `hadir`. Tidak ada boolean `excused` terpisah pada attendance. Peserta tanpa record attendance merupakan tidak hadir, bukan nilai tersimpan `AttendanceStatus`.
7. Izin disetujui tidak menghasilkan tagihan keterlambatan.
8. Setiap keterlambatan menghasilkan paling banyak satu tagihan dengan ID `fines/{sessionId}_{uid}`, sama dengan ID attendance pemicunya. Transaksi backend memeriksa keberadaan tagihan sebelum membuatnya.
9. Pembayaran tidak mengubah status attendance; status tagihan dan transaksi dipisahkan.
10. Payment transaction dan Fine memiliki state terpisah. Hanya backend yang menetapkan state transaksi dari verifikasi Midtrans/webhook; client tidak dapat mengubah status tagihan atau transaksi.
11. Distribusi laboratorium adalah keanggotaan praktikan/Asprak dalam laboratorium; enrollment adalah keikutsertaan mahasiswa pada jadwal praktikum tertentu. Keduanya memiliki alur, kontrak, dan otorisasi terpisah.
12. Transfer praktikan/Asprak tidak menulis ulang jadwal/sesi/enrollment dan tidak mengubah riwayat. Enrollment hanya berubah melalui aksi eksplisit pada modul Aslab, dengan validasi jadwal.
13. Realtime UI menggunakan listener Firestore pada dokumen/scope yang sudah diverifikasi.
14. `FineStatus` menyatakan keadaan tagihan, bukan keadaan satu transaksi gateway: `unpaid` = belum ada pembayaran aktif; `pending` = ada transaksi aktif menunggu hasil/tindakan; `paid` = backend telah memverifikasi sukses; `failed` = percobaan terakhir terminal gagal/kedaluwarsa/dibatalkan dan tagihan tetap dapat dibayar ulang; `cancelled` = tagihan tidak lagi dapat ditagih.
15. `PaymentStatus` menyatakan keadaan satu transaksi: `pending` = menunggu proses gateway atau tindakan pengguna; `success` = sukses terverifikasi backend; `failed` = gateway/backend memverifikasi gagal; `expired` = transaksi kedaluwarsa; `cancelled` = transaksi dibatalkan dan statusnya telah diverifikasi.
16. Hasil transaksi memetakan `PaymentStatus=pending` ke `FineStatus=pending`, `success` terverifikasi ke `paid`, dan terminal `failed|expired|cancelled` ke `failed` selama tagihan tetap payable. Jika tagihan sudah `cancelled` karena izin, callback tidak boleh mengaktifkannya kembali.
17. Transisi tagihan: `unpaid → pending → paid|failed`; `failed → pending` pada percobaan baru; `unpaid|failed → cancelled` hanya jika tagihan dibatalkan sebelum pembayaran terverifikasi sukses. Status `paid` tidak diturunkan oleh callback berulang. Transisi transaksi: `pending → success|failed|expired|cancelled`; callback duplikat tidak membuat transaksi baru atau mengulang perubahan akhir.
18. Relasi mata kuliah laboratorium disimpan pada `laboratories.courseIds` sebagai array ID mata kuliah; satu laboratorium dapat melayani beberapa mata kuliah. Impor satu mata kuliah menambahkan ID tersebut ke array tanpa mengganti relasi lain; filter dashboard mencocokkan `courseId` terpilih dengan anggota `courseIds`.
19. Nominal denda dan transaksi disimpan sebagai integer Rupiah dengan `currency=IDR`. `payments.amount` dan `payments.currency` harus sama persis dengan fine terkait; nominal tidak disimpan sebagai desimal.
20. Sesi baru wajib menyimpan `scheduleId`; sesi legacy boleh tidak memilikinya. Roster sesi dengan `scheduleId` dicari menggunakan pasangan `scheduleId` dan `classId`. Untuk sesi legacy, kandidat diambil berdasarkan `classId` lalu disaring hanya setelah jadwal target dapat ditentukan unik dari data sesi/jadwal yang otoritatif; `classId` saja tidak membuktikan keanggotaan pada jadwal tertentu. Enrollment dengan `scheduleIds` harus memuat jadwal target; enrollment tanpa `scheduleIds` hanya disertakan jika kelas memiliki satu jadwal yang berlaku atau relasinya telah dipetakan eksplisit. Jika validasi tidak dapat memastikan roster, tandai untuk pemeriksaan/pemetaan manual dan jangan gunakan seluruh enrollment kelas sebagai fallback.
21. **(Baru)** Kepemilikan tulis pada `fines`: Nadia hanya membuat dokumen (status awal `unpaid`). Setiap perubahan status sesudahnya (`pending`, `paid`, `failed`, `cancelled`) hanya dilakukan backend modul Olivia melalui satu modul transisi bersama (Bagian 12). Tidak ada modul lain yang menulis `fines.status`.
22. **(Baru)** Kepemilikan tulis pada `attendances`: check-in, `lateStatus`, `graceDeadlineAt`, dan pembatalan presensi dilakukan modul Nadia. Penetapan `status=izin` akibat izin disetujui dilakukan backend Olivia. Jika attendance berstatus `izin` sudah ada, check-in Nadia memperlakukannya sebagai sudah tercatat dan menolak presensi baru.
23. **(Baru)** Pembuatan tagihan (Nadia) dan pembatalan tagihan (Olivia) membaca dan menulis dokumen `fines/{sessionId}_{uid}` dalam transaksi Firestore, sehingga urutan kejadian apa pun (izin disetujui sebelum, sesudah, atau bersamaan dengan keterlambatan) menghasilkan keadaan akhir yang sama: tidak ada tagihan aktif untuk izin yang disetujui.

## 8. Kontrak data serta model Firestore

Kolom wajib mendahului field opsional agar migration dan rules dapat dibaca konsisten. Kolom "Penulis" menunjukkan modul yang boleh menulis dokumen; modul lain hanya membaca.

### Koleksi dan relasi

| Koleksi | ID/shape utama | Penulis | Relasi |
| --- | --- | --- | --- |
| `users/{uid}` | role, name, email, studentCode, active | Nabila (role), auth existing | Dipakai autentikasi/profile |
| `laboratories/{laboratoryId}` | name, lantai, latitude, longitude, radius, gracePeriodMinutes, courseIds: string\[\], isActive, createdAt, updatedAt | Nabila | `courseIds` berisi ID mata kuliah; satu lab dapat melayani beberapa mata kuliah. `latitude`/`longitude` koordinat desimal; `radius` dalam meter; `gracePeriodMinutes` dalam menit; status memakai `isActive` |
| `laboratoryAssignments/{laboratoryId}_{uid}` | uid, role `aslab`, laboratoryId, grantedAt, revokedAt | Nabila | Satu-satunya sumber scope Aslab; scope tidak diduplikasi sebagai `scopeIds` pada laboratory |
| `asprakAssignments/{laboratoryId}_{uid}` | uid, laboratoryId, classIds, scheduleIds, active | Khanza | Sumber penugasan kerja Asprak; `classIds`/`scheduleIds` menentukan kelas dan jadwal yang boleh dikelola, bukan keanggotaan laboratorium |
| `laboratoryMembers/{laboratoryId}_{uid}` | uid, role `praktikan`/`asprak`, laboratoryId, active, timestamps | Khanza | Sumber keanggotaan laboratorium saja; tidak memberikan hak mengelola kelas/jadwal dan bukan sumber enrollment |
| `studentDirectory/{uid}` | name, studentCode, semester, semesterParity | Khanza | Sumber identitas praktikan; `uid` adalah ID dokumen |
| `enrollments/{classId}_{uid}` | praktikanId, classId, courseId, scheduleIds, semester, semesterParity, active, createdAt, updatedAt | Nabila | Kontrak enrollment Aslab; `praktikanId` menyimpan UID; `scheduleIds` dibatasi pada schedule kelas yang sama; ID deterministik dan transaksi mencegah enrollment ganda |
| `classes/{classId}` | courseId, className, semester, semesterParity, assistantUid | existing | Kelas lama tetap dipakai |
| `schedules/{scheduleId}` | classId, courseId, dayOfWeek, startTime, endTime, laboratoryId | existing | `laboratoryId` menentukan lokasi jadwal |
| `sessions/{sessionId}` | classId, scheduleId?, laboratoryId, assistantUid, startsAt, endsAt, status | Olivia (status via buka/tutup), existing (CRUD) | Sesi baru wajib memiliki `scheduleId`; field opsional hanya untuk sesi legacy |
| `attendances/{sessionId}_{uid}` | sessionId, praktikanId, attendedAt, status: `AttendanceStatus`, attendanceMethod, lateStatus, graceDeadlineAt, latitude, longitude, distanceMeters, accuracyMeters, radiusMeters, laboratoryId, laboratoryName | Nadia (check-in, lateStatus, pembatalan); Olivia (hanya `status=izin` akibat izin disetujui) | `latitude`/`longitude` adalah koordinat saat presensi; jarak, akurasi, dan radius dalam meter; `status=izin` adalah excused absence |
| `permits/{sessionId}_{uid}` | praktikanId, sessionId, reason, status: `PermitStatus`, decidedBy, decidedAt | Olivia (keputusan), existing (pengajuan) | Keputusan disimpan terpisah dari attendance dan payment |
| `fines/{sessionId}_{uid}` | uid, sessionId, attendanceId, amount: integer, currency: `IDR`, status: `FineStatus`, createdAt, reason | Nadia (create, status awal `unpaid`); Olivia (semua transisi status berikutnya) | `fineId` adalah ID dokumen deterministik `{sessionId}_{uid}`, satu tagihan per attendance |
| `payments/{paymentId}` | fineId, uid, sessionId, gateway `midtrans`, gatewayOrderId, status: `PaymentStatus`, amount: integer, currency: `IDR`, createdAt, updatedAt | Olivia | `paymentId` adalah ID dokumen terpisah; amount/currency sama dengan fine terkait |
| `deviceTokens/{installationId}` | uid, token, platform, updatedAt | Nadia | Perangkat push |

`laboratoryAssignments` menentukan scope pengelolaan Aslab; `asprakAssignments` menentukan penugasan Asprak pada kelas/jadwal; `laboratoryMembers` hanya menentukan siapa anggota laboratorium. UID dan laboratoryId dapat muncul pada membership dan assignment yang berbeda karena maknanya berbeda. Keanggotaan tidak memberikan izin mengelola jadwal, assignment tidak membuat enrollment, dan otorisasi tidak boleh menyimpulkan salah satunya dari collection lain.

Field lokasi menggunakan `latitude`/`longitude` numerik dalam derajat koordinat; `laboratories.radius` dan `attendances.radiusMeters`, `distanceMeters`, `accuracyMeters` menggunakan meter; `gracePeriodMinutes` menggunakan menit. `fines.amount` dan `payments.amount` adalah integer Rupiah, dan kedua field `currency` bernilai `IDR`.

### Kontrak baca antarmodul untuk praktikan dan enrollment

- **Interface identitas milik Khanza:** `PraktikanDirectoryReader.listEligiblePraktikans({ laboratoryId?, courseId?, semesterParity? })` mengembalikan daftar `{ uid, name, studentCode, semester, semesterParity }`. Interface bersifat baca-saja; tidak membuat membership maupun enrollment. Nabila memakainya melalui interface atau mock dan tidak mengubah file implementasi distribusi Khanza.
- **Interface enrollment milik Nabila:** `EnrollmentService.addStudentToSchedule({ praktikanUid, scheduleId })`, `removeStudentFromSchedule({ praktikanUid, scheduleId })`, dan `subscribeToScheduleRoster({ sessionId, scheduleId?, classId }, onData, onError)`; `scheduleId` opsional hanya untuk kompatibilitas sesi legacy. Hasil roster berisi `{ praktikanId, praktikanName, studentCode, classId, scheduleId? }`. Semua mutasi hanya menerima actor Aslab yang terotorisasi.
- Pada directory, `uid` adalah ID dokumen `studentDirectory/{uid}`. Input `praktikanUid` mengidentifikasi UID mahasiswa; saat disimpan field koleksi tetap `praktikanId` dan berisi UID yang sama. `laboratoryId` dalam filter directory membatasi konteks keanggotaan saja; tidak membuat atau mengubah enrollment maupun jadwal.
- `enrollments/{classId}_{uid}` tetap menjadi dokumen kompatibel dengan pemeriksaan enrollment presensi. Tambah/hapus jadwal dilakukan dengan transaction, memastikan schedule memang milik class, dan mencegah duplikasi UID pada schedule yang sama.
- Untuk sesi dengan `scheduleId`, reader membatasi roster pada `classId` dan `scheduleId` yang cocok. Untuk sesi legacy tanpa `scheduleId`, reader mengambil kandidat aktif berdasarkan `classId`, lalu menentukan jadwal target secara unik dari relasi sesi/jadwal otoritatif; kandidat dengan `scheduleIds` difilter ke jadwal tersebut. Jika jadwal target tidak dapat ditentukan unik, atau enrollment tanpa `scheduleIds` tidak dapat dipastikan, roster ditandai perlu pemeriksaan/pemetaan manual dan tidak mengembalikan seluruh mahasiswa kelas.
- Distribusi laboratorium dan enrollment tidak saling menulis. `laboratoryMembers` bukan sumber roster jadwal; `enrollments` bukan sumber keanggotaan umum laboratorium.
- **Nadia** mengonsumsi hanya `subscribeToScheduleRoster` dari Nabila untuk peserta sesi pada S4-SRS-17; modul presensi tidak membaca atau mengubah keanggotaan laboratorium secara langsung.

### Kontrak tagihan antara Nadia dan Olivia

- `FineSummary` (dibaca Olivia, Khanza, dan trigger Nadia): `{ fineId, uid, sessionId, attendanceId, amount, currency, status, createdAt, reason }`.
- `PaymentResult` (ditulis Olivia, dibaca Nadia dan Khanza): `{ paymentId, fineId, uid, sessionId, status, amount, currency, updatedAt }`.
- Nadia menyediakan fungsi `createFineIfLate(attendanceRef)` pada backend; fungsi berjalan di dalam transaksi check-in dan mengikuti butir 8, 21, dan 23 Aturan Bisnis.
- Olivia menyediakan fungsi `transitionFine(fineId, event)` dan `cancelFineForApprovedPermit(sessionId, uid)`; keduanya satu-satunya jalur yang mengubah `fines.status`.
- Kedua pihak memakai mock yang sama pada awal sprint (Bagian 13) sampai integrasi nyata lulus uji.

### Shared enums

- `Role`: `aslab | asprak | praktikan`. Nilai lama `asisten`/`assistant` diterima hanya sebagai compatibility selama migrasi.
- `SessionStatus`: `terjadwal | dibuka | ditutup | dibatalkan` bila migration menyetujuinya; transisi utama tidak memperkenalkan status non-transisi tanpa persistency contract.
- `AttendanceStatus`: `hadir | izin | dibatalkan`. `izin` adalah nilai `attendances.status` saat permit berstatus `approved` dan berarti excused absence; peserta tanpa record attendance ditampilkan tidak hadir. Tidak ada field boolean `excused`.
- `FineStatus`: `unpaid | pending | paid | failed | cancelled`. Makna dan transisinya mengikuti butir 14–17 Aturan Bisnis.
- `PaymentStatus`: `pending | success | failed | expired | cancelled`.
- `PermitStatus`: `pending | approved | rejected`.
- `ImportRowStatus`: `pending | valid | invalid | accepted | rejected`.

## 9. Kontrak backend dan Midtrans

Pemilik: Olivia.

### Arsitektur yang direkomendasikan

Backend utama harus berupa API terautentikasi dan webhook. Firebase Spark tidak menyediakan Cloud Functions; repository ini sudah memiliki `functions/` dan `firebase.json`, tetapi deployment Functions memerlukan project Blaze serta biaya/kuota sesuai penggunaan. Implementasi Midtrans tidak boleh memakai secret key langsung pada React Native.

**Pilihan A — direkomendasikan bila proyek dapat menggunakan Blaze:** Firebase Callable/HTTPS Functions menjadi backend Midtrans, dengan Admin SDK dan webhook HTTP; secret disimpan sebagai environment/secret terkelola. Pilihan ini memanfaatkan backend yang sudah ada dan tidak mengubah Firestore langsung dari client.

**Pilihan B — alternatif gratis terbatas:** service/API Node pada hosting gratis/edukasi yang mendukung HTTPS dan environment secret. Alternatif ini memerlukan identitas pengguna Firebase yang diverifikasi, webhook, persistence, dan monitoring. Free tier dapat berhenti, sleep, memiliki limit, atau tidak menyediakan uptime/egress; karena itu bukan pilihan aman tanpa batasan tertulis.

Firebase Spark saja tidak dianggap solusi backend Midtrans yang berfungsi gratis dan aman, karena tidak menjalankan Functions dan tidak memiliki lingkungan tepercaya. Sampai hosting yang disetujui tersedia, Midtrans adalah blocker teknis (K-05).

### Endpoint minimum

| Endpoint | Auth | Respons |
| --- | --- | --- |
| `createFinePayment({ fineId })` | Firebase ID token | `{paymentId, gatewayOrderId, transactionToken, redirectUrl, paymentStatus}` |
| `verifyPayment({ paymentId })` | Firebase ID token, ownership | `{paymentId, paymentStatus, amount, currency, verifiedAt}` |
| `midtransWebhook` | Signature+HTTP | Receipt yang aman terhadap replay; backend mencari `payments/{paymentId}` melalui `gatewayOrderId` yang terdaftar, lalu memverifikasi pemilik `uid`, `fineId`, `sessionId`, dan nominal dari dokumen terkait |

`fineId` merujuk ke ID dokumen `fines/{fineId}` (nilai `{sessionId}_{uid}`); istilah "invoice", "bill", dan "tagihan denda" pada UI merujuk fine yang sama. `paymentId` adalah ID dokumen `payments/{paymentId}`; `gatewayOrderId` unik per payment dan menghubungkan record lokal dengan transaksi Midtrans. Webhook dan verify endpoint tidak boleh menerima status success hanya dari payload client. Status gateway diverifikasi backend, lalu hanya `payments.status` dan `fines.status` yang relevan diperbarui; attendance tidak berubah. `createFinePayment` menolak tagihan berstatus `cancelled` atau `paid`.

Pada respons verify, `amount` adalah integer Rupiah dan `currency` selalu `IDR`; webhook memverifikasi nominal transaksi terhadap `payments.amount` dan `fines.amount`.

## 10. Kontrak notifikasi

Pemilik: Nadia. Payload push berisi `type` dan ID entitas yang sesuai dengan event; tidak memakai field generik `entityId` dan tidak mempercayai `uid`/role dari payload client sebagai otorisasi. Backend menentukan recipient dari dokumen pemilik tagihan/transaksi (`fines.uid`/`payments.uid`).

- `fine_created`: `{ type, fineId, sessionId }`; dipicu pembuatan dokumen `fines`.
- `payment_success`: `{ type, paymentId, fineId, sessionId }`; dipicu `payments.status` menjadi `success`.
- `payment_failed`: `{ type, paymentId, fineId, sessionId, reasonCode? }`; dipicu transaksi terminal `failed` atau `expired`.
- `payment_action_required`: `{ type, paymentId, fineId, sessionId, reasonCode? }`; status gateway masih `pending` dan perlu tindakan pengguna, bukan status gagal.

Payload Sprint 3 dipertahankan tanpa perubahan: `session_opened` membawa `sessionId`, `schedule_changed` membawa `scheduleId`, dan `permit_result` membawa `permitId`.

`reasonCode` adalah konteks opsional event notifikasi yang dibuat backend, bukan field pada `payments` atau `fines`. Notifikasi dibangun backend dan dikirim ke UID pemilik, dengan dedup token. Device token saat ini hanya Android; iOS/web harus dideploy pada development build/infrastruktur yang sesuai dan tidak boleh dinyatakan berhasil hanya dari Expo Go.

### Kontrak rute navigasi (baru)

Karena trigger dan handler navigasi dimiliki Nadia sedangkan layar tagihan dan riwayat dimiliki Olivia, nama rute disepakati di awal sprint:

- Olivia mengusulkan dan membuat satu berkas konstanta rute pada hari pertama: rute detail tagihan (menerima `fineId`) dan rute riwayat pembayaran (menerima `paymentId` opsional). Lokasi berkas diverifikasi terhadap struktur repository.
- Nadia mengimpor konstanta tersebut pada `useNotificationNavigation`. `fine_created` membuka detail tagihan; ketiga event pembayaran membuka riwayat/detail pembayaran.
- Perubahan nama rute setelah disepakati diumumkan kepada kedua pihak.

## 11. Kebutuhan UI/UX dan standar design system

Standar bersama:

- Gunakan **satu keluarga font sans-serif, Nunito Sans, untuk seluruh aplikasi** termasuk brand/wordmark. Comfortaa tidak dipakai pada brand, heading, body, ataupun wordmark Sprint 4.
- Skala ukuran React Native/logical pixels: Brand 28/700; Display 32/700; Screen title 26/700; Section title 20/700; Subsection 18/600; Item title 16/600; Body 16/400; Secondary 14/400; Button 16/600; Form label 15/600; Input 16/400; Caption 13/400; Metadata 12/400. Tidak ada informasi penting di bawah 12.
- Ukuran visual lama yang terlalu kecil dinaikkan pada layar terdampak Sprint 4. Semua teks mendukung font scaling perangkat dan tetap terbaca pada ukuran Android yang berbeda.
- Gunakan token `src/theme/index.ts`; jangan membuat warna/spacing ad hoc untuk modul.
- Hierarchy: title singkat, context bar, ringkasan, action utama, detail sekunder.
- Hindari kartu berulang dekoratif; gunakan list/table, section divider, badge status, dan action sheet.
- Setiap modul memiliki loading skeleton/spinner, empty state, error dengan retry, success/undo bila relevan.
- Form bulk memiliki tahap pilih template → upload → review → konfirmasi → hasil. Tidak ada kontrol bulk yang menyetujui seluruh baris; menerima setiap baris bersifat independen.
- Mobile-first; tabel lebar memakai scroll horizontal atau transform menjadi card/list.
- Animasi sangat singkat dan menghormati reduced motion; tidak ada gradient/ikon acak.
- Aksesibilitas: touch target ≥44 dp, contrast AA, label, accessible role, voice-over/descriptive error.

| UI ID | Kebutuhan | PIC |
| --- | --- | --- |
| S4-UI-01 | Header/scope dan manajemen role Aslab | Nabila |
| S4-UI-02 | Form single laboratorium | Nabila |
| S4-UI-03 | Detail/edit/status laboratorium | Nabila |
| S4-UI-04 | Wizard bulk laboratorium | Nabila |
| S4-UI-05 | Map/koordinat/radius/lokasi | Nabila |
| S4-UI-06 | Grace period setting | Nabila |
| S4-UI-07 | Dashboard overview Aslab | Nabila |
| S4-UI-07A | Setup enrollment Aslab untuk kelas, jadwal, dan sesi baru | Nabila |
| S4-UI-08 | Form single praktikan | Khanza |
| S4-UI-09 | Wizard bulk praktikan | Khanza |
| S4-UI-10 | Form single Asprak | Khanza |
| S4-UI-11 | Wizard bulk Asprak | Khanza |
| S4-UI-12 | Transfer praktikan/Asprak | Khanza |
| S4-UI-13 | Dashboard history/filter/financial | Khanza |
| S4-UI-14 | Daftar kelas/jadwal/sesi Asprak | Olivia |
| S4-UI-15 | Kontrol buka/tutup sesi | Olivia |
| S4-UI-16 | Monitoring presensi realtime | Nadia |
| S4-UI-17 | Status keterlambatan | Nadia |
| S4-UI-18 | Detail tagihan dan status keterlambatan (sisi Asprak) | Nadia |
| S4-UI-19 | Review izin dengan excused absence | Olivia |
| S4-UI-20 | Daftar/rincian tagihan praktikan | Olivia |
| S4-UI-21 | Checkout Midtrans | Olivia |
| S4-UI-22 | Status pending/success/failed/action | Olivia |
| S4-UI-23 | Riwayat pembayaran | Olivia |
| S4-UI-24 | Notifikasi dan registration state | Nadia |
| S4-UI-25 | Notifikasi fine/payment | Nadia |
| S4-UI-26 | Error/security-safe state pembayaran | Olivia |

## 12. Pembagian file dan batas kepemilikan modul

Path berikut adalah path aktual atau area yang harus ditambahkan saat implementasi. Setiap file utama memiliki satu owner. Path yang bertanda *direncanakan* belum ada dan diverifikasi terhadap struktur repository sebelum dibuat.

| PIC | Area utama |
| --- | --- |
| Nabila | `src/features/crud/LaboratoryFormScreen.tsx`, `src/services/laboratoryService.ts`, `src/hooks/useLaboratories.ts`, `src/features/assistant/AssistantHomeScreen.tsx`, `src/app/assistant.tsx`, `src/app/assistant/manage/enrollments.tsx`, `src/features/enrollment/EnrollmentManagementScreen.tsx`, `src/services/enrollmentService.ts`, `src/hooks/useEnrollments.ts`; tanggung jawab enrollment mencakup UI, logic, validasi, permission, dan test |
| Khanza | `src/data/praktikans.ts`, `src/features/assistant/AssistantHistoryScreen.tsx`; modul distribusi laboratorium yang terpisah dan direncanakan: `src/features/laboratoryDistribution/`, `src/services/laboratoryMembershipService.ts`, `src/hooks/useLaboratoryMembers.ts`, `src/app/assistant/manage/laboratory-members.tsx`. Tidak memiliki file atau logic setup enrollment |
| Nadia | Presensi dan rekap: `src/app/assistant/attendance/index.tsx`, `src/app/assistant/attendance/[sessionId].tsx`, `src/features/assistant/AssistantAttendanceSummary.tsx`, `src/features/assistant/ClassRecapScreen.tsx`, `src/features/assistant/RekapScreen.tsx`, `src/services/attendanceService.ts`, `src/hooks/useAttendanceRecords.ts`; backend callable attendance yang sudah ada beserta logika keterlambatan dan pembuatan tagihan (*direncanakan*: modul `functions/src/fines/`). Notifikasi: `src/features/notification/`, `src/hooks/useNotificationNavigation.ts`, `src/hooks/useNotificationRegistration.ts`, `src/hooks/useNotificationStatus.ts`, `src/services/notificationService.ts`, `functions/src/sessionOpened.ts`, `functions/src/scheduleChanged.ts`, `functions/src/permitResult.ts`, serta trigger baru fine/payment (*direncanakan*) |
| Olivia | Izin: `src/services/permitService.ts`, `src/features/permit/AssistantPermitsScreen.tsx`. Daftar jadwal/sesi Asprak dan kontrol buka/tutup: layar dan service terkait (berkas aktual diverifikasi; lihat aturan pemisahan di bawah). Tagihan dan pembayaran praktikan (*direncanakan*): `src/features/payment/`, `src/services/paymentService.ts`, `src/hooks/useFines.ts`. Backend (*direncanakan*): `functions/src/payments/` (endpoint Midtrans, webhook, `fineTransitions`, handler `cancelFineForApprovedPermit`) |

### File bersama dan perubahan dari versi sebelumnya

- `src/types/praktikum.ts`, `src/types/index.ts`: Khanza sebagai pemilik pembaruan tipe shared, dengan review Nabila/Nadia/Olivia; anggota lain mengonsumsi kontrak tanpa mengubah tipe secara langsung.
- `firestore.rules`: Nabila sebagai koordinator; Khanza/Nadia/Olivia menyampaikan kebutuhan rules dan test (Olivia untuk `fines`/`payments`, Nadia untuk `attendances`/`deviceTokens`), tidak mengedit file ini langsung.
- `src/app/_layout.tsx`: **Nadia** (dahulu Jura), karena integrasi navigasi notifikasi berada di sini. Olivia menyampaikan kebutuhan opsi stack untuk layar pembayaran kepada Nadia.
- `src/lib/firebase.ts`: **Nadia** (dahulu Jura), tanpa menyisipkan secret.
- `functions/src/index.ts`: **Nadia** (dahulu Jura). File ini hanya berisi re-export. PR integrasi hari pertama menambahkan `export * from './payments'`; sesudahnya Olivia mengelola ekspor melalui barrel `functions/src/payments/index.ts` miliknya sendiri tanpa mengedit `index.ts`.
- `src/theme/index.ts`: Nabila sebagai pemilik design token dengan review UI.
- Modul transisi tagihan (`fineTransitions`): Olivia. Nadia tidak menulis `fines.status` setelah dokumen dibuat.
- `src/features/enrollment/EnrollmentManagementScreen.tsx`, `src/services/enrollmentService.ts`, `src/hooks/useEnrollments.ts`, `src/app/assistant/manage/enrollments.tsx`: Nabila satu-satunya pemilik; Khanza dan Nadia hanya mengonsumsi kontrak/interface baca.
- `src/features/laboratoryDistribution/`, `src/services/laboratoryMembershipService.ts`, `src/hooks/useLaboratoryMembers.ts`, `src/app/assistant/manage/laboratory-members.tsx`: Khanza satu-satunya pemilik; Nabila tidak mengubah implementasi distribusi.

### Aturan pemisahan buka/tutup sesi dan presensi

Pada Sprint 2, fungsi buka/tutup sesi dan check-in berada dalam `attendanceService.ts`. Pada Sprint 4 buka/tutup menjadi milik Olivia (S4-SRS-16) sedangkan presensi, keterlambatan, dan tagihan menjadi milik Nadia. Agar tidak ada dua orang mengedit satu file:

1. Jika fungsi buka/tutup sesi masih berada di `attendanceService.ts` (client) atau di callable attendance (backend), Olivia memindahkannya ke berkas terpisah miliknya pada satu PR kecil di awal sprint, tanpa perubahan perilaku (nama berkas usulan: `src/services/sessionControlService.ts`; backend: `functions/src/sessionControl.ts`).
2. Nadia mengedit `attendanceService.ts` dan callable check-in setelah PR pemindahan tersebut di-merge. Sebelum itu Nadia mengerjakan bagian yang tidak menyentuh berkas tersebut (layar monitoring dengan mock, modul `fines`, notifikasi).
3. Jika ternyata kedua fungsi sudah berada di berkas terpisah pada `main`, langkah ini tidak diperlukan.

Tidak ada ownership ganda antar file. Daftar kepemilikan pada tabel ini mengalahkan deskripsi area folder yang lebih luas: pemilik fitur lain tidak memperoleh hak mengubah file milik anggota lain.

## 13. Strategi pengerjaan paralel

Pada awal sprint:

1. Empat anggota menyepakati role, koleksi, enum, payload endpoint, dan field dokumen. Kontrak tagihan antara Nadia dan Olivia (Bagian 8) dan kontrak rute (Bagian 10) ikut disepakati pada tahap ini.
2. Khanza menjaga tipe shared dan menyediakan interface baca identitas/direktori praktikan dari modul distribusi; Nabila tidak mengubah implementasi distribusi tersebut.
3. Nabila memiliki penuh modul enrollment dan menyediakan kontrak `EnrollmentReader` untuk roster baca Nadia; implementasi Nabila memakai mock `PraktikanDirectoryReader` dari Khanza sampai adapter nyata tersedia.
4. Nadia mengembangkan UI monitoring presensi memakai mock sessions dan mock `EnrollmentReader`; tidak mengubah service, hook, atau layar enrollment Nabila.
5. Olivia mengembangkan UI daftar sesi, tagihan, dan payment melalui mock `FineSummary` dan `PaymentResult`, serta backend contract melalui emulator; webhook diuji sendiri dengan signed fixture.
6. Nadia mengembangkan pembuatan tagihan dengan mock fungsi `cancelFineForApprovedPermit`; Olivia mengembangkan pembatalan tagihan dengan fixture dokumen `fines` buatan sendiri. Skenario balapan (S4-AT-21A) diuji setelah keduanya selesai.

Integrasi dilakukan bertahap:

1. Shared contract role/data/status, termasuk pemisahan membership laboratorium dan enrollment jadwal, disepakati pada awal sprint; tipe shared hanya dimodifikasi pemilik file yang ditetapkan.
2. Nabila dan Khanza masing-masing mengembangkan enrollment dan membership dengan interface yang sudah disepakati tanpa saling menunggu.
3. Nadia mengintegrasikan roster nyata dari Nabila setelah kedua modul lulus test kontrak.
4. Pembuatan tagihan (Nadia) diintegrasikan dengan transisi tagihan (Olivia) setelah unit module dan mock contract lulus.
5. Notifikasi baru (Nadia) diuji terhadap fixture event tagihan/payment; integrasi FCM dilakukan setelah backend trigger, `PaymentResult` dari Olivia, dan device token contract stabil.
6. Urutan integrasi minimum: role → laboratorium/distribusi/enrollment → sesi/presensi → tagihan → payment → notifikasi.
7. Pengujian end-to-end terakhir memakai Firebase emulator untuk alur data dan Midtrans Sandbox untuk transaksi; remote push memerlukan development build atau build yang mendukung FCM.

## 14. Dependency matrix

| Fitur | Data contract | Implementasi (PIC) | Backend eksternal | Pengujian integrasi |
| --- | --- | --- | --- | --- |
| Role/assignment | role, assignment | Nabila, Khanza; rules oleh Nabila | Firebase Auth/Firestore | Auth emulators |
| Laboratorium/grace | laboratories | Nabila | Firestore | laboratory/Rules tests |
| Bulk laboratorium | import row | Nabila | Firestore | CSV/import unit |
| Bulk praktikan/Asprak | directory read interface + membership/assignment | Khanza | Firestore | Rules/emulator; tidak membuat enrollment |
| Setup enrollment Aslab | studentDirectory reader, class, schedule, session, enrollments | Nabila | Firestore | emulator enrollment + role guard |
| Roster sesi | EnrollmentReader (classId+scheduleId) | Nadia mengonsumsi; Nabila pemilik | Firestore realtime | mock contract dahulu, emulator kemudian |
| Transfer | assignment ledger/laboratoryMembers | Khanza | Firestore transaction | transfer/emulator; enrollment tidak berubah |
| Dashboard overview | sessions/schedules/enrollments | Nabila | Firestore realtime | emulator/listener |
| Dashboard history | sessions/fines/payments | Khanza (baca) | Firestore realtime | mock contract, emulator/listener |
| Daftar sesi dan buka/tutup | sessions, assignment | Olivia | Firestore/Functions | attendance emulators |
| Monitoring presensi | attendances, permits, roster | Nadia | Firestore realtime | emulator + mock roster |
| Keterlambatan dan pembuatan tagihan | attendance, laboratories.gracePeriodMinutes, fines | Nadia | Functions/Firestore transaction | fine unit/emulator |
| Pembatalan tagihan saat izin disetujui | permits, attendances, fines | Olivia (pembatalan), Nadia (pembuatan) | Functions/Firestore transaction | emulator; uji balapan S4-AT-21A |
| Tagihan dan Midtrans | fines, payments | Olivia | Midtrans Sandbox, hosting | mock webhook/sandbox |
| Notifikasi lama (Sprint 3) | deviceTokens, payload | Nadia | FCM/Firebase Functions | emulator/mock FCM, development build |
| Notifikasi tagihan/payment | fines/payments/deviceTokens | Nadia (trigger), Olivia (data payment, rute) | FCM/Firebase Functions | fixture event, lalu development build |

## 15. Skenario uji penerimaan (AT)

Kolom PIC menunjukkan penyiap utama; modul yang terlibat membantu menjalankan uji.

| ID | Skenario | PIC |
| --- | --- | --- |
| S4-AT-01 | Akun lama `asisten` tidak langsung mendapatkan dashboard Aslab. | Nabila |
| S4-AT-02 | Aslab dapat mengelola scope-nya, Asprak tidak dapat mengubah laboratorium. | Nabila |
| S4-AT-03 | Single insert laboratorium valid/duplikat/range ditampilkan dengan tepat. | Nabila |
| S4-AT-04 | Edit/status laboratorium berhasil; laboratorium nonaktif tidak dipakai sesi baru. | Nabila |
| S4-AT-05 | Tiga bulk flow memiliki template terpisah dan review row independen. | Nabila, Khanza |
| S4-AT-06 | Konfigurasi radius diterapkan pada presensi berikutnya. | Nabila |
| S4-AT-07 | Presensi tepat pada batas grace tepat waktu; satu detik sesudah terlambat. | Nabila (konfigurasi), Nadia (perhitungan) |
| S4-AT-08 | Dashboard menampilkan angka realtime dari jadwal/sesi; filter course menggunakan `laboratories.courseIds` dan satu laboratorium tidak terhitung ganda. | Nabila |
| S4-AT-09 | Aslab hanya melihat laboratorium dalam scope-nya. | Nabila |
| S4-AT-09A | Hanya role `aslab` dapat membuka/mengelola setup enrollment; Asprak, Praktikan, dan role lama `asisten`/`assistant` ditolak oleh UI guard dan backend. | Nabila |
| S4-AT-09B | Aslab mendaftarkan mahasiswa ke jadwal praktikum; enrollment menghubungkan UID dan schedule yang benar melalui classId yang cocok, dan roster menerima record itu pada sesi terkait. Sesi tanpa `scheduleId` memakai fallback legacy tervalidasi. | Nabila |
| S4-AT-09C | Ulangi pendaftaran UID yang sama pada schedule yang sama; transaction menolak duplikat, sementara mahasiswa tetap dapat didaftarkan pada schedule lain yang valid. | Nabila |
| S4-AT-09D | Ubah distribusi mahasiswa antar-laboratorium tanpa aksi enrollment; `scheduleIds` enrollment dan roster jadwal tidak berubah. **Nadia** dapat membaca roster yang benar melalui `EnrollmentReader` mock dan integrasi. | Nabila, Khanza, Nadia |
| S4-AT-09E | Sesi legacy tanpa `scheduleId` memakai kandidat `classId` hanya setelah jadwal target divalidasi unik; roster tidak mencampur mahasiswa dari jadwal lain. Bila tidak aman, roster ditandai untuk pemeriksaan manual dan tidak mengembalikan seluruh kelas. | Nabila, Nadia |
| S4-AT-10 | Insert praktikan valid dan duplikat ditolak. | Khanza |
| S4-AT-11 | Bulk praktikan dapat menyimpan baris diterima secara independen. | Khanza |
| S4-AT-12 | Insert Asprak mengaitkan akun dan assignment dengan benar. | Khanza |
| S4-AT-13 | Bulk Asprak menolak role/kelas di luar scope. | Khanza |
| S4-AT-14 | Transfer praktikan/Asprak tidak mengubah jadwal/sesi lama. | Khanza |
| S4-AT-15 | Filter hari/minggu/bulan dan riwayat keuangan akurat. | Khanza |
| S4-AT-16 | Asprak tidak melihat kelas di luar assignment. | Olivia |
| S4-AT-17 | Buka/tutup sesi memicu status realtime. | Olivia |
| S4-AT-18 | Presensi ganda dan presensi setelah tutup ditolak; peserta tanpa catatan tampil sebagai tidak hadir. | Nadia |
| S4-AT-19 | Keterlambatan dihitung dari `startsAt` + grace. | Nadia |
| S4-AT-20 | Keterlambatan menghasilkan satu fine meskipun proses dipanggil berulang. | Nadia |
| S4-AT-21 | Izin disetujui menghasilkan `attendances.status=izin` (excused absence); tidak ada fine baru, fine `unpaid`/`failed` tanpa transaksi aktif dibatalkan, dan status transaction tidak diubah oleh keputusan izin. | Olivia |
| **S4-AT-21A** | **(Baru)** Uji balapan: jalankan pembuatan tagihan (Nadia) dan persetujuan izin (Olivia) pada pasangan `{sessionId}_{uid}` yang sama dalam tiga urutan: izin lebih dulu, tagihan lebih dulu, dan bersamaan. | Nadia, Olivia |
| S4-AT-22 | Praktikan hanya melihat fine miliknya. | Olivia |
| S4-AT-23 | Create payment hanya bisa dilakukan backend dan mengembalikan redirect token; nilai denda/transaksi berupa integer `IDR`; tagihan `cancelled` ditolak. | Olivia |
| S4-AT-24 | Webhook replay tidak membuat payment sukses ganda. | Olivia |
| S4-AT-25 | Riwayat payment tetap tersedia setelah restart app. | Olivia |
| S4-AT-26 | Carry-over notification lolos permission/token/logout/navigation test; remote hanya dinyatakan berhasil melalui development build/production target yang mendukungnya. | Nadia |
| S4-AT-27 | Notifikasi fine/payment mencapai UID yang tepat dan membuka rute yang benar (kontrak rute Bagian 10). | Nadia, Olivia |
| S4-AT-28 | Secret dan payment status tidak dapat dimanipulasi oleh client. | Olivia |

### Tabel test case detail

| Test | PIC | Langkah terukur | Hasil yang diterima | Status |
| --- | --- | --- | --- | --- |
| S4-AT-05a — tiga bulk terpisah | Nabila/Khanza | Buka laboratorium, praktikan, dan Asprak dari menu berbeda; unduh tiga template. | Nama file, header, alur review, dan validasi tidak bercampur; impor lab menambahkan `courseId` ke `courseIds` tanpa mengganti relasi lama. | Belum dilaksanakan |
| S4-AT-05b — review baris | Nabila/Khanza | Upload file valid+invalid+duplikat+field kosong; edit dan lengkapkan satu baris; terima satu dan tolak baris lain. | List tetap dapat discroll; status per baris berubah; baris diterima tersimpan tanpa menunggu baris lain. | Belum dilaksanakan |
| S4-AT-09A — akses enrollment | Nabila | Coba buka setup dan panggil mutasi sebagai role Aslab, Asprak, Praktikan, dan role lama `asisten`/`assistant`. | Hanya Aslab scope-valid yang dapat memutasi; semua role lain ditolak di UI guard dan backend. | Belum dilaksanakan |
| S4-AT-09B — relasi mahasiswa/jadwal | Nabila | Pilih mahasiswa dari `PraktikanDirectoryReader`, daftarkan ke schedule yang classId-nya cocok, lalu minta roster sesi memakai sessionId/scheduleId/classId. | Enrollment mengacu ke mahasiswa dan jadwal yang benar; hanya enrollment aktif terdaftar pada roster sesi. Sesi baru selalu memiliki `scheduleId`. | Belum dilaksanakan |
| S4-AT-09C — enrollment ganda | Nabila | Tambahkan UID yang sama dua kali ke schedule yang sama; ulangi untuk schedule berbeda dalam kelas yang valid. | Schedule pertama memiliki satu relasi UID; penambahan kedua idempotent/ditolak; schedule valid lain tidak dianggap duplikat. | Belum dilaksanakan |
| S4-AT-09D — distribusi independen dan roster | Nabila/Khanza/Nadia | Ambil roster mock; pindahkan anggota keanggotaan lab melalui service Khanza tanpa memanggil enrollment API; baca roster lagi melalui interface Nabila. | Roster schedule tetap sama; membership dan enrollment tetap terpisah; Nadia hanya memakai reader enrollment. | Belum dilaksanakan |
| S4-AT-09E — fallback roster legacy | Nabila/Nadia | Minta roster untuk sesi lama tanpa `scheduleId` pada kelas dengan dua schedule; gunakan relasi legacy otoritatif untuk memvalidasi target, lalu ulangi saat tidak ada target unik. | Roster aman hanya berisi enrollment yang cocok dengan schedule target; mahasiswa schedule lain tidak tercampur. Enrollment tanpa `scheduleIds` hanya disertakan pada kelas dengan satu schedule yang berlaku atau setelah mapping eksplisit. Kasus ambigu ditandai manual. | Belum dilaksanakan |
| S4-AT-14 — transfer tanpa jadwal | Khanza | Pindahkan satu praktikan dan satu Asprak ke lab lain, lalu bandingkan schedule/session lama. | Laboratorium assignment berubah; `scheduleId`, `sessionId`, laboratorium riwayat lama, dan attendance lama tidak berubah. | Belum dilaksanakan |
| S4-AT-07/19 — batas grace | Nadia | Buat presensi pada tepat `startsAt+grace` dan satu detik sesudahnya. | Presensi pertama tepat waktu; presensi kedua terlambat dan dihitung sekali. `graceDeadlineAt` tersimpan; mengubah grace laboratorium sesudahnya tidak mengubah presensi lama. | Belum dilaksanakan |
| S4-AT-20 — invoice idempotent | Nadia | Panggil pembuatan tagihan dua kali untuk `attendances/{sessionId}_{uid}` yang sama, termasuk dua request bersamaan. | Hanya `fines/{sessionId}_{uid}` ada; `attendanceId` dan `sessionId` merujuk attendance/sesi yang sama; tidak ada tagihan kedua; status awal `unpaid`. | Belum dilaksanakan |
| S4-AT-21 — izin excused | Olivia | Setujui permit sebelum tagihan dibuat; ulangi ketika tagihan `unpaid` atau `failed` tanpa transaksi aktif; periksa kasus transaksi pending secara terpisah. | Status attendance `izin` (excused absence), bukan `hadir`; tagihan belum ada atau menjadi `cancelled`; transaksi gateway tidak diubah oleh aksi approve. Kasus pending/success ditandai perlu keputusan (K-04). | Belum dilaksanakan |
| S4-AT-21A — balapan tagihan dan izin | Nadia/Olivia | Pada emulator, jalankan transaksi pembuatan tagihan dan `cancelFineForApprovedPermit` untuk pasangan yang sama dalam urutan: izin dulu; tagihan dulu; bersamaan (ulang minimal 20 kali). | Keadaan akhir sama pada semua urutan: attendance `izin`, tidak ada tagihan aktif (tidak ada dokumen, atau `cancelled`); tidak ada dokumen ganda; tidak ada error tidak tertangani. | Belum dilaksanakan |
| S4-AT-24 — webhook replay | Olivia | Kirim callback sukses valid dua kali, lalu kirim status client palsu. | Payment sukses hanya tercatat sekali; tagihan tetap dikendalikan backend; status palsu ditolak. | Belum dilaksanakan |
| S4-AT-25 — riwayat persist | Olivia | Tutup aplikasi, buka ulang, login sebagai praktikan pemilik tagihan. | Sesi, tanggal tagihan, nominal, waktu transaksi, dan status tetap tersedia. | Belum dilaksanakan |
| S4-AT-26 — remote notification | Nadia | Uji pada Android development build dengan dua akun dan satu device masing-masing. | Hanya UID pemilik menerima payload; logout menghapus token; kegagalan kirim tidak memutus proses utama. | Belum dilaksanakan |
| S4-AT-27 — notifikasi tagihan/payment | Nadia/Olivia | Buat tagihan; ubah `payments.status` menjadi `pending`, `success`, dan `failed` melalui backend Olivia; tekan tiap notifikasi. | Satu notifikasi per perubahan status ke UID pemilik; tiap notifikasi membuka rute yang benar. | Belum dilaksanakan |
| S4-UI-T1 — tipografi | Empat anggota | Periksa brand, heading, body, button, form, dan caption pada perangkat kecil/besar serta font scaling aktif. | Satu family Nunito Sans; ukuran memenuhi skala; tidak ada teks penting <12; tidak ada overflow. | Belum dilaksanakan |
| S4-UI-T2 — aksi duplikatif | Empat anggota | Audit setiap layar baru/terdampak. | Satu aksi utama primer; aksi sekunder tidak duplikatif; state loading/empty/error/success tersedia. | Belum dilaksanakan |

## 16. Security dan validasi

- Role dan assignment Aslab/Asprak divalidasi melalui ID token/custom claim/profile di backend dan Firestore Rules.
- Firestore Rules menolak pembuatan/ubah lab, enrollment, dan transfer di luar scope.
- Praktikan hanya dapat membaca fine/payment miliknya.
- Client tidak dapat menulis status payment success/failed atau menulis fine tanpa transaction guard. Pada tingkat Rules, `fines` dan `payments` hanya dapat ditulis oleh backend (Admin SDK).
- Semua Midtrans secret hanya dikelola backend; React Native hanya menyimpan URL, token transaksi, dan payment ID.
- Webhook diverifikasi, replay dedup, dan audit log disimpan tanpa secret.
- Bulk import dibatasi ukuran, tipe, duplikat, dan row count; row yang diterima diproses independen.
- Tidak ada manipulasi excused menjadi hadir.
- Notifikasi harus memvalidasi recipient; kegagalan notifikasi tidak rollback mutasi utama.

## 17. Definisi selesai Sprint 4

Sprint dinyatakan selesai jika seluruh FR dan UI ID memiliki PIC, setiap acceptance criteria memiliki AT, tiga bulk flow terpisah tersedia, role dan scope teruji, uji balapan S4-AT-21A lulus, payment backend dan webhook tervalidasi pada sandbox, carry-over notifikasi tercatat, dan keputusan terbuka K-01 sampai K-05 sudah diputuskan atau tercatat sebagai blocker.

### Status requirement

| Kelompok | FR | PIC | Status baseline | Ruang hasil |
| --- | --- | --- | --- | --- |
| Aslab/laboratorium/enrollment/dashboard | S4-SRS-01–08A | Nabila | Belum diimplementasikan pada bentuk role Aslab Sprint 4; laboratorium dasar, enrollment dasar, dan dashboard sebagian sudah ada. | Implemented/Blocked/Deferred; bukti file/test |
| Distribusi dan history | S4-SRS-09–14 | Khanza | Membership distribusi, bulk/transfer, role Asprak, dan history keuangan belum tersedia; enrollment class-level existing adalah domain Nabila. | Implemented/Blocked/Deferred; bukti file/test |
| Presensi, keterlambatan, tagihan | S4-SRS-17–19 | Nadia | Presensi sebagian tersedia; keterlambatan dan tagihan belum tersedia. | Implemented/Blocked/Deferred; bukti file/test |
| Push notification | S4-SRS-25–26 | Nadia | Registrasi dan tiga trigger Sprint 3 sebagian tersedia; remote production dan notifikasi payment belum lengkap. | Implemented/Blocked/Deferred; bukti build/test |
| Sesi Asprak dan izin | S4-SRS-15–16, 20 | Olivia | Sesi/izin sebagian tersedia; pembatalan tagihan belum tersedia. | Implemented/Blocked/Deferred; bukti file/test |
| Midtrans/payment | S4-SRS-21–24, 27 | Olivia | Belum tersedia; arsitektur Blaze/free-tier hosting masih keputusan teknis. | Implemented/Blocked/Deferred; bukti endpoint/webhook/test |

## 18. Matriks keterlacakan

| Kebutuhan kelompok | FR | PIC | UI | AT |
| --- | --- | --- | --- | --- |
| Role, laboratorium, bulk lab, grace, enrollment, dashboard Aslab | S4-SRS-01–08A | Nabila | S4-UI-01–07A | S4-AT-01–09E |
| Distribusi anggota dan history | S4-SRS-09–14 | Khanza | S4-UI-08–13 | S4-AT-10–15, S4-AT-09D |
| Daftar sesi dan buka/tutup | S4-SRS-15–16 | Olivia | S4-UI-14–15 | S4-AT-16–17 |
| Monitoring presensi, keterlambatan, tagihan | S4-SRS-17–19 | Nadia | S4-UI-16–18 | S4-AT-18–20, S4-AT-21A |
| Izin disetujui dan pembatalan tagihan | S4-SRS-20 | Olivia | S4-UI-19 | S4-AT-21, S4-AT-21A |
| Tagihan praktikan dan Midtrans | S4-SRS-21–24, 27 | Olivia | S4-UI-20–23, 26 | S4-AT-22–25, 28 |
| Push notification | S4-SRS-25–26 | Nadia | S4-UI-24–25 | S4-AT-26–27 |

## 19. Catatan revisi dan keputusan terbuka

### Catatan revisi

- Role lama `asisten`/`assistant` tidak disamakan otomatis dengan Aslab atau Asprak.
- Backend Midtrans mengikuti Firebase Functions bila project dibiayai Blaze; Firebase Spark dinyatakan tidak cukup.
- Daftar, template, dan proses tiga bulk insert dipisahkan secara tegas.
- Pembagian beban final setiap PIC adalah 34 poin pada skala 1/2/3/5/8.
- Semua data hasil akhir dashboard dan history berasal dari Firestore; dummy tidak boleh menjadi hasil akhir.
- **Baru pada revisi ini:** pertukaran PIC Nadia dan Olivia; Jura tidak lagi tercantum; kolom Penulis pada koleksi; Aturan Bisnis butir 21–23; kontrak tagihan dan kontrak rute; aturan pemisahan buka/tutup sesi dan presensi; pemilik baru `_layout.tsx`, `src/lib/firebase.ts`, dan `functions/src/index.ts`; skenario S4-AT-21A.

### Keputusan terbuka

Hal berikut tidak ditentukan oleh sumber mana pun dan tidak diputuskan secara diam-diam pada dokumen ini. Tiap item perlu keputusan sebelum implementasi bagian terkait.

| ID | Pertanyaan | Dampak | Pemutus yang disarankan |
| --- | --- | --- | --- |
| K-01 | Apa yang terjadi pada tagihan yang sudah ada bila presensi pemicunya dibatalkan oleh Asprak (S4-SRS-17)? Dibatalkan, dibiarkan, atau ditentukan manual? | Nadia (S4-SRS-17, 19), Olivia (transisi tagihan) | PM dan dosen pengampu |
| K-02 | Berapa nominal denda dan apakah tetap per kejadian atau bergantung lama keterlambatan? Sumber hanya menyebut nominal tetap sebagai integer Rupiah. | Nadia (S4-SRS-19), Olivia (S4-SRS-22) | PM dan dosen pengampu |
| K-03 | Jika izin disetujui sebelum ada attendance, apakah backend membuat dokumen attendance berstatus `izin`, dan apakah praktikan tersebut tidak boleh presensi sesudahnya? Butir 22 mengasumsikan ya. | Olivia (S4-SRS-20), Nadia (check-in) | PM |
| K-04 | Bila izin disetujui setelah ada transaksi `pending` atau pembayaran `success`, bagaimana rekonsiliasi atau refund? | Olivia (S4-SRS-20, 23) | PM dan dosen pengampu |
| K-05 | Hosting backend Midtrans: Firebase Blaze atau layanan gratis terbatas? | Olivia (S4-SRS-22–23, 27), Nadia (trigger memakai Functions yang sama) | PM |
| K-06 | Struktur repository aktual untuk berkas bertanda *direncanakan* dan lokasi fungsi buka/tutup sesi saat ini belum diverifikasi ulang pada revisi ini. | Seluruh PIC | Masing-masing PIC sebelum mulai coding |
