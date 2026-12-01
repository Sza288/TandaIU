import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFineCreatedMessage,
  buildPaymentActionRequiredMessage,
  buildPaymentFailedMessage,
  buildPaymentSuccessMessage,
  buildPermitResultMessage,
  buildScheduleChangedMessage,
  buildSessionOpenedMessage,
  resolvePracticumName,
} from '../src/messages';

test('nama praktikum jatuh ke courseId bila nama tidak tersedia', () => {
  assert.equal(resolvePracticumName({ practicumName: 'Struktur Data', courseId: 'struktur-data' }), 'Struktur Data');
  assert.equal(resolvePracticumName({ practicumName: '  ', courseId: 'struktur-data' }), 'struktur-data');
  assert.equal(resolvePracticumName({ courseId: '  ' }), 'Praktikum');
});

test('pesan sesi dibuka memuat nama praktikum dan kelas', () => {
  assert.deepEqual(
    buildSessionOpenedMessage({ practicumName: 'Dasar Pemrograman', className: 'A' }),
    { title: 'Sesi dibuka', body: 'Dasar Pemrograman (A) sudah dibuka.' },
  );
  assert.deepEqual(
    buildSessionOpenedMessage({ courseId: 'basis-data' }),
    { title: 'Sesi dibuka', body: 'basis-data sudah dibuka.' },
  );
});

test('pesan jadwal berubah memuat ringkasan perubahan', () => {
  assert.deepEqual(
    buildScheduleChangedMessage({
      courseId: 'basis-data',
      className: 'B',
      changes: ['Hari berubah', 'Ruangan berubah menjadi Lab A'],
    }),
    {
      title: 'Jadwal berubah',
      body: 'basis-data (B): Hari berubah, Ruangan berubah menjadi Lab A.',
    },
  );
  assert.deepEqual(
    buildScheduleChangedMessage({ practicumName: 'Struktur Data', changes: ['  '] }),
    { title: 'Jadwal berubah', body: 'Struktur Data: jadwal diperbarui.' },
  );
});

test('pesan hasil izin memuat status Disetujui atau Ditolak', () => {
  assert.deepEqual(
    buildPermitResultMessage({
      status: 'approved',
      practicumName: 'Struktur Data',
      className: 'C',
    }),
    {
      title: 'Hasil pengajuan izin',
      body: 'Pengajuan izinmu Disetujui untuk Struktur Data (C).',
    },
  );
  assert.deepEqual(
    buildPermitResultMessage({ status: 'rejected', courseId: 'jaringan-komputer' }),
    {
      title: 'Hasil pengajuan izin',
      body: 'Pengajuan izinmu Ditolak untuk jaringan-komputer.',
    },
  );
});

test('pesan tagihan dan pembayaran memuat nominal IDR dan nama praktikum bila tersedia', () => {
  assert.deepEqual(
    buildFineCreatedMessage({
      amount: 25000,
      practicumName: 'Struktur Data',
      className: 'C',
    }),
    {
      title: 'Tagihan denda baru',
      body: 'Tagihan denda sebesar Rp25.000 dibuat untuk Struktur Data (C).',
    },
  );

  assert.deepEqual(
    buildPaymentSuccessMessage({ amount: 25000, courseId: 'basis-data' }),
    {
      title: 'Pembayaran berhasil',
      body: 'Pembayaran denda Rp25.000 untuk basis-data berhasil diverifikasi.',
    },
  );

  assert.deepEqual(
    buildPaymentFailedMessage({ status: 'expired', amount: 15000, practicumName: 'PBO' }),
    {
      title: 'Pembayaran kedaluwarsa',
      body: 'Pembayaran denda Rp15.000 untuk PBO telah kedaluwarsa. Silakan buat transaksi ulang.',
    },
  );

  assert.deepEqual(
    buildPaymentFailedMessage({ status: 'failed', practicumName: 'PBO' }),
    {
      title: 'Pembayaran gagal',
      body: 'Pembayaran denda untuk PBO gagal. Silakan coba lagi.',
    },
  );

  assert.deepEqual(
    buildPaymentActionRequiredMessage({ amount: 25000, practicumName: 'Jarkom', className: 'A' }),
    {
      title: 'Selesaikan pembayaran',
      body: 'Pembayaran denda Rp25.000 untuk Jarkom (A) menunggu tindakanmu.',
    },
  );
});
