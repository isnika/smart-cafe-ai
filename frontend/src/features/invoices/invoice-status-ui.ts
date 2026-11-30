import type {
  InvoiceEmailStatus,
  InvoiceRequestStatus,
} from '@/shared/api/invoice-request';

export type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'error' | 'info' | 'ai';

export const INVOICE_REQUEST_STATUS_META: Record<
  InvoiceRequestStatus,
  { label: string; tone: BadgeTone; description: string }
> = {
  PENDING: {
    label: 'Chờ thu ngân xử lý',
    tone: 'warning',
    description: 'Yêu cầu đã được gửi tới thu ngân chi nhánh để kiểm tra và phát hành.',
  },
  NEED_INFORMATION: {
    label: 'Chờ bổ sung thông tin',
    tone: 'error',
    description: 'Thu ngân cần Quý khách kiểm tra và cập nhật lại thông tin xuất hóa đơn.',
  },
  PROCESSING: {
    label: 'Đang phát hành',
    tone: 'info',
    description: 'Hệ thống đang kết nối nhà cung cấp hóa đơn điện tử để cấp số hóa đơn.',
  },
  ISSUED: {
    label: 'Đã phát hành',
    tone: 'success',
    description: 'Hóa đơn điện tử VAT đã được phát hành thành công.',
  },
  FAILED: {
    label: 'Phát hành thất bại',
    tone: 'error',
    description: 'Quá trình kết nối nhà cung cấp gặp sự cố, thu ngân sẽ đối soát và thực hiện lại.',
  },
  REJECTED: {
    label: 'Đã từ chối',
    tone: 'error',
    description: 'Yêu cầu xuất hóa đơn không hợp lệ và đã bị từ chối.',
  },
  CANCELLED: {
    label: 'Đã hủy',
    tone: 'neutral',
    description: 'Khách hàng đã hủy yêu cầu xuất hóa đơn này.',
  },
};

export const INVOICE_EMAIL_STATUS_META: Record<
  InvoiceEmailStatus,
  { label: string; tone: BadgeTone }
> = {
  NOT_SENT: { label: 'Chưa gửi email', tone: 'neutral' },
  PENDING: { label: 'Đang gửi email', tone: 'info' },
  SENT: { label: 'Đã gửi email', tone: 'success' },
  FAILED: { label: 'Gửi email thất bại', tone: 'error' },
};

export function formatInvoiceDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const normalized = iso.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}
