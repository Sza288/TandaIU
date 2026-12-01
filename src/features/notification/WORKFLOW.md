# Workflow Push Notification

```mermaid
flowchart TD
  A["Masuk dengan akun<br/>(useNotificationRegistration.ts)"] -->|"UID tersedia"| B["Minta izin notifikasi<br/>(notificationService.ts)"]
  B -->|"Izin diberikan"| D["Ambil token FCM<br/>(notificationService.ts)"]
  B -->|"Izin ditolak"| C["Lanjutkan tanpa notifikasi<br/>(NotificationRegistrationBanner.tsx)"]
  D -->|"Token valid"| F["Simpan token ke deviceTokens<br/>(notificationService.ts)"]
  D -->|"Token gagal"| E["Tandai token gagal<br/>(notificationService.ts)"]
  A -->|"Logout"| G["Hapus token saat logout<br/>(authService.ts)"]
  F -->|"menulis token"| DB[("deviceTokens<br/>(Firestore)")]
  G -->|"menghapus token"| DB
  A -->|"Asisten mengubah data"| O["Asisten mengubah sesi, jadwal, atau izin<br/>(index.ts)"]
  O -->|"Perubahan data"| H["Saring sesi dibuka, jadwal berubah, izin diterima atau ditolak<br/>(recipients.ts)"]
  DB -->|"token dibaca backend"| I["Tentukan penerima<br/>(recipients.ts)"]
  H -->|"Perubahan cocok"| I
  I -->|"Ada penerima"| K["Kirim FCM<br/>(sendTokens.ts)"]
  I -->|"Penerima kosong"| J["Berhenti tanpa penerima<br/>(recipients.ts)"]
  K -->|"Terkirim"| L["Terima notifikasi<br/>(notificationForegroundHandler.ts)"]
  L -->|"Respons diterima"| M["Terima ketukan notifikasi<br/>(useNotificationNavigation.ts)"]
  M -->|"Rute dikenal"| N["Buka halaman terkait<br/>(notificationRoute.ts, useNotificationNavigation.ts)"]
```
