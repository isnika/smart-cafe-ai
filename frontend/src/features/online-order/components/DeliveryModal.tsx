import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Input, Modal } from '@/shared/ui';
import { LocationSelect } from '@/features/profile/components/LocationSelect';
import { listProvinces, listWards } from '@/features/profile/locations';
import { formatDeliveryAddress } from '../address';
import { normalizeDelivery, validateDelivery, type DeliveryErrors } from '../delivery';
import type { DeliveryDetails } from '../store';
import { useFieldErrorOnBlur } from '@/shared/hooks/useFieldErrorOnBlur';

/** Form nhập/sửa thông tin nhận hàng (nút "Thay đổi" ở checkout). */
export function DeliveryModal({
  open,
  initial,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: DeliveryDetails;
  onClose: () => void;
  onSave: (d: DeliveryDetails) => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title="Địa chỉ giao hàng">
      {/* key: mở lại modal thì form khởi tạo lại từ dữ liệu hiện tại */}
      {open && <DeliveryForm key={JSON.stringify(initial)} initial={initial} onClose={onClose} onSave={onSave} />}
    </Modal>
  );
}

function DeliveryForm({ initial, onClose, onSave }: { initial: DeliveryDetails; onClose: () => void; onSave: (d: DeliveryDetails) => void }) {
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<DeliveryErrors>({});
  const [locationError, setLocationError] = useState('');
  const [provinceCode, setProvinceCode] = useState('');
  const [wardCode, setWardCode] = useState('');
  const provinces = useQuery({ queryKey: ['locations-v2', 'provinces'], queryFn: ({ signal }) => listProvinces(signal), staleTime: 3600000 });
  const provinceMatches = provinces.data?.filter((p) => p.name === draft.province) ?? [];
  const selectedProvince = provinceCode || (provinceMatches.length === 1 ? provinceMatches[0].code : '');
  const wards = useQuery({ queryKey: ['locations-v2', 'wards', selectedProvince], enabled: !!selectedProvince, queryFn: ({ signal }) => listWards(selectedProvince, signal), staleTime: 3600000 });
  const wardMatches = wards.data?.filter((w) => w.name === draft.ward) ?? [];
  const selectedWard = wardCode || (wardMatches.length === 1 ? wardMatches[0].code : '');
  const [edited, setEdited] = useState<Partial<Record<'receiverName' | 'phone' | 'addressDetail', boolean>>>({});
  const [blurred, setBlurred] = useState<Partial<Record<'receiverName' | 'phone' | 'addressDetail', boolean>>>({});
  const receiverNameError = useFieldErrorOnBlur(
    draft.receiverName,
    (value) => validateDelivery({ ...draft, receiverName: value }).receiverName,
    { touched: !!edited.receiverName, blurred: !!blurred.receiverName },
  );
  const phoneError = useFieldErrorOnBlur(
    draft.phone,
    (value) => validateDelivery({ ...draft, phone: value }).phone,
    { touched: !!edited.phone, blurred: !!blurred.phone },
  );
  const addressLineError = useFieldErrorOnBlur(
    draft.addressDetail ?? draft.addressLine,
    (value) => value.trim() ? undefined : 'Vui lòng nhập địa chỉ chi tiết',
    { touched: !!edited.addressDetail, blurred: !!blurred.addressDetail },
  );
  const set = (k: 'receiverName' | 'phone' | 'addressDetail') => (e: { target: { value: string } }) =>
    setDraft((d) => {
      const next = { ...d, [k]: e.target.value };
      setErrors((current) => ({ ...current, [k === 'addressDetail' ? 'addressLine' : k]: undefined }));
      // Sửa chuỗi địa chỉ → toạ độ đã lưu không còn đúng.
      if (k === 'addressDetail') {
        delete next.latitude;
        delete next.longitude;
      }
      return next;
    });
  const setField = (k: 'receiverName' | 'phone' | 'addressDetail') => (e: { target: { value: string } }) => {
    setEdited((current) => ({ ...current, [k]: true }));
    setBlurred((current) => ({ ...current, [k]: false }));
    set(k)(e);
  };
  const blurField = (k: 'receiverName' | 'phone' | 'addressDetail') => () => {
    setEdited((current) => ({ ...current, [k]: true }));
    setBlurred((current) => ({ ...current, [k]: true }));
  };
  const focusField = (k: 'receiverName' | 'phone' | 'addressDetail') => () => {
    setBlurred((current) => ({ ...current, [k]: false }));
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    const detail = (draft.addressDetail ?? draft.addressLine).trim();
    const complete = { ...draft, addressDetail: detail, addressLine: formatDeliveryAddress({ addressLine: detail, ward: draft.ward ?? '', district: draft.district ?? '', province: draft.province ?? '' }) };
    const found = validateDelivery(complete);
    if (!detail) found.addressLine = 'Vui lòng nhập địa chỉ chi tiết';
    setErrors(found);
    const validLocation = !!selectedProvince && !!wards.data?.some((w) => w.code === selectedWard && w.provinceCode === selectedProvince && w.name === draft.ward);
    setLocationError(validLocation ? '' : 'Vui lòng chọn tỉnh và phường/xã hợp lệ.');
    if (Object.keys(found).length === 0 && validLocation) onSave(normalizeDelivery(complete));
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <Input label="Tên người nhận" value={draft.receiverName} onChange={setField('receiverName')} onFocus={focusField('receiverName')} onBlur={blurField('receiverName')} error={receiverNameError ?? errors.receiverName} autoComplete="name" />
      <Input label="Số điện thoại" value={draft.phone} onChange={setField('phone')} onFocus={focusField('phone')} onBlur={blurField('phone')} error={phoneError ?? errors.phone} inputMode="tel" autoComplete="tel" />
      <LocationSelect label="Tỉnh / thành phố" placeholder="Chọn tỉnh / thành phố" value={selectedProvince} options={provinces.data ?? []} loading={provinces.isLoading} error={provinces.isError} onRetry={() => void provinces.refetch()} onChange={(code) => { setProvinceCode(code); setWardCode(''); setDraft((d) => ({ ...d, province: provinces.data?.find((p) => p.code === code)?.name ?? '', ward: '', district: '', latitude: undefined, longitude: undefined })); }} />
      <LocationSelect key={selectedProvince} label="Phường / xã" placeholder="Chọn phường / xã" value={selectedWard} options={wards.data ?? []} disabled={!selectedProvince} loading={wards.isLoading} error={wards.isError} onRetry={() => void wards.refetch()} onChange={(code) => { setWardCode(code); setDraft((d) => ({ ...d, ward: wards.data?.find((w) => w.code === code)?.name ?? '', district: '', latitude: undefined, longitude: undefined })); }} />
      {locationError && <p role="alert" className="text-caption text-error-strong">{locationError}</p>}
      <Input label="Địa chỉ chi tiết" placeholder="Số nhà, tên đường" value={draft.addressDetail ?? draft.addressLine} onChange={setField('addressDetail')} onFocus={focusField('addressDetail')} onBlur={blurField('addressDetail')} error={addressLineError ?? errors.addressLine} autoComplete="street-address" />
      <div className="flex gap-2 pt-1">
        <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
          Huỷ
        </Button>
        <Button type="submit" className="flex-1">
          Lưu địa chỉ
        </Button>
      </div>
    </form>
  );
}
