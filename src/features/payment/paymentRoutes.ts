/**
 * Rute tagihan dan riwayat pembayaran (kontrak Bagian 10 SRS).
 * Dipakai layar Olivia dan handler notifikasi milik Nadia.
 */
export const PAYMENT_ROUTES = {
  fineList: '/praktikan/fines',
  fineDetail: '/praktikan/fines/[fineId]',
  paymentHistory: '/praktikan/payments',
  paymentDetail: '/praktikan/payments/[paymentId]',
} as const;

function encodeId(value: string): string {
  return encodeURIComponent(value.trim());
}

export function fineDetailHref(fineId: string): string {
  return `${PAYMENT_ROUTES.fineList}/${encodeId(fineId)}`;
}

export function paymentHistoryHref(paymentId?: string | null): string {
  const id = paymentId?.trim();
  return id
    ? `${PAYMENT_ROUTES.paymentHistory}?paymentId=${encodeId(id)}`
    : PAYMENT_ROUTES.paymentHistory;
}

export function paymentDetailHref(paymentId: string): string {
  return `${PAYMENT_ROUTES.paymentHistory}/${encodeId(paymentId)}`;
}
