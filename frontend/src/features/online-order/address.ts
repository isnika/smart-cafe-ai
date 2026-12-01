import type { Address } from '@/shared/types';
import type { AddressInput } from '@/shared/api/identity';
import type { DeliveryDetails } from './store';

/** Ghép địa chỉ đã lưu thành MỘT chuỗi cho `delivery_address` (Orders lưu snapshot dạng chuỗi, không có address_id). */
export function formatDeliveryAddress(a: Pick<Address, 'addressLine' | 'ward' | 'district' | 'province'>): string {
  return [a.addressLine, a.ward, a.district, a.province]
    .map((part) => part?.trim())
    .filter((part): part is string => !!part)
    .join(', ');
}

/** Địa chỉ đã lưu → thông tin nhận hàng của checkout (kèm toạ độ nếu có). */
export function addressToDelivery(a: Address): DeliveryDetails {
  return {
    receiverName: a.receiverName,
    phone: a.phone,
    addressLine: formatDeliveryAddress(a),
    province: a.province,
    ward: a.ward,
    district: a.district ?? '',
    addressDetail: a.addressLine,
    ...(typeof a.latitude === 'number' && typeof a.longitude === 'number' ? { latitude: a.latitude, longitude: a.longitude } : {}),
  };
}

/** Chuyển địa chỉ checkout thành bản ghi sổ địa chỉ của hồ sơ. */
export function deliveryToAddressInput(d: DeliveryDetails, isDefault: boolean): AddressInput {
  return {
    label: 'Địa chỉ giao hàng',
    receiverName: d.receiverName.trim(),
    phone: d.phone.trim(),
    province: d.province?.trim() ?? '',
    district: d.district?.trim() ?? '',
    ward: d.ward?.trim() ?? '',
    addressLine: (d.addressDetail ?? d.addressLine).trim(),
    latitude: d.latitude ?? null,
    longitude: d.longitude ?? null,
    isDefault,
  };
}

const normalized = (value: string | null | undefined): string => value?.trim().toLocaleLowerCase('vi') ?? '';

/** Không tạo bản ghi trùng khi người dùng lưu lại cùng một địa chỉ. */
export function sameAddress(a: Address, b: AddressInput): boolean {
  return normalized(a.receiverName) === normalized(b.receiverName)
    && normalized(a.phone) === normalized(b.phone)
    && normalized(a.province) === normalized(b.province)
    && normalized(a.district) === normalized(b.district)
    && normalized(a.ward) === normalized(b.ward)
    && normalized(a.addressLine) === normalized(b.addressLine);
}

/** Địa chỉ mặc định, nếu không có thì địa chỉ đầu tiên. */
export const pickDefaultAddress = (list: readonly Address[]): Address | undefined => list.find((a) => a.isDefault) ?? list[0];
