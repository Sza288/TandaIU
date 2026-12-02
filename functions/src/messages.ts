export type NotificationMessage = { title: string; body: string };

export type PermitDecision = 'approved' | 'rejected';

export function resolvePracticumName(input: {
  practicumName?: unknown;
  courseId?: unknown;
}): string {
  const practicumName = typeof input.practicumName === 'string' ? input.practicumName.trim() : '';
  if (practicumName) return practicumName;

  const courseId = typeof input.courseId === 'string' ? input.courseId.trim() : '';
  return courseId || 'Praktikum';
}

function withClassName(name: string, className?: unknown): string {
  const normalized = typeof className === 'string' ? className.trim() : '';
  return normalized ? `${name} (${normalized})` : name;
}

export function buildSessionOpenedMessage(input: {
  practicumName?: unknown;
  courseId?: unknown;
  className?: unknown;
}): NotificationMessage {
  const subject = withClassName(resolvePracticumName(input), input.className);
  return { title: 'Sesi dibuka', body: `${subject} sudah dibuka.` };
}

export function buildScheduleChangedMessage(input: {
  practicumName?: unknown;
  courseId?: unknown;
  className?: unknown;
  changes?: readonly string[];
}): NotificationMessage {
  const subject = withClassName(resolvePracticumName(input), input.className);
  const changes = (input.changes ?? [])
    .map((change) => change.trim())
    .filter((change) => change.length > 0);
  const detail = changes.length > 0 ? changes.join(', ') : 'jadwal diperbarui';
  return { title: 'Jadwal berubah', body: `${subject}: ${detail}.` };
}

export function buildPermitResultMessage(input: {
  status: PermitDecision;
  practicumName?: unknown;
  courseId?: unknown;
  className?: unknown;
}): NotificationMessage {
  const subject = withClassName(resolvePracticumName(input), input.className);
  const statusLabel = input.status === 'approved' ? 'Disetujui' : 'Ditolak';
  return {
    title: 'Hasil pengajuan izin',
    body: `Pengajuan izinmu ${statusLabel} untuk ${subject}.`,
  };
}

function formatRupiah(amount: unknown): string | null {
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    return null;
  }
  const formatted = String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `Rp${formatted}`;
}

export function buildFineCreatedMessage(input: {
  amount?: unknown;
  practicumName?: unknown;
  courseId?: unknown;
  className?: unknown;
}): NotificationMessage {
  const subject = withClassName(resolvePracticumName(input), input.className);
  const formattedAmount = formatRupiah(input.amount);
  const amountPart = formattedAmount ? ` sebesar ${formattedAmount}` : '';
  return {
    title: 'Tagihan denda baru',
    body: `Tagihan denda${amountPart} dibuat untuk ${subject}.`,
  };
}

export function buildPaymentSuccessMessage(input: {
  amount?: unknown;
  practicumName?: unknown;
  courseId?: unknown;
  className?: unknown;
}): NotificationMessage {
  const subject = withClassName(resolvePracticumName(input), input.className);
  const formattedAmount = formatRupiah(input.amount);
  const amountPart = formattedAmount ? ` ${formattedAmount}` : '';
  return {
    title: 'Pembayaran berhasil',
    body: `Pembayaran denda${amountPart} untuk ${subject} berhasil diverifikasi.`,
  };
}

export function buildPaymentFailedMessage(input: {
  status?: unknown;
  amount?: unknown;
  practicumName?: unknown;
  courseId?: unknown;
  className?: unknown;
}): NotificationMessage {
  const subject = withClassName(resolvePracticumName(input), input.className);
  const formattedAmount = formatRupiah(input.amount);
  const amountPart = formattedAmount ? ` ${formattedAmount}` : '';
  const isExpired = input.status === 'expired';
  return {
    title: isExpired ? 'Pembayaran kedaluwarsa' : 'Pembayaran gagal',
    body: isExpired
      ? `Pembayaran denda${amountPart} untuk ${subject} telah kedaluwarsa. Silakan buat transaksi ulang.`
      : `Pembayaran denda${amountPart} untuk ${subject} gagal. Silakan coba lagi.`,
  };
}

export function buildPaymentActionRequiredMessage(input: {
  amount?: unknown;
  practicumName?: unknown;
  courseId?: unknown;
  className?: unknown;
}): NotificationMessage {
  const subject = withClassName(resolvePracticumName(input), input.className);
  const formattedAmount = formatRupiah(input.amount);
  const amountPart = formattedAmount ? ` ${formattedAmount}` : '';
  return {
    title: 'Selesaikan pembayaran',
    body: `Pembayaran denda${amountPart} untuk ${subject} menunggu tindakanmu.`,
  };
}
