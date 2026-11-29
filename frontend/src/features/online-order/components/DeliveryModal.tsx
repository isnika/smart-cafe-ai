import { useState, type FormEvent } from 'react';
import { Button, Input, Modal } from '@/shared/ui';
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
  const [edited, setEdited] = useState<Partial<Record<'receiverName' | 'phone' | 'addressLine', boolean>>>({});
  const [blurred, setBlurred] = useState<Partial<Record<'receiverName' | 'phone' | 'addressLine', boolean>>>({});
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
    draft.addressLine,
    (value) => validateDelivery({ ...draft, addressLine: value }).addressLine,
    { touched: !!edited.addressLine, blurred: !!blurred.addressLine },
  );
  const set = (k: 'receiverName' | 'phone' | 'addressLine') => (e: { target: { value: string } }) =>
    setDraft((d) => {
      const next = { ...d, [k]: e.target.value };
      setErrors((current) => ({ ...current, [k]: undefined }));
      // Sửa chuỗi địa chỉ → toạ độ đã lưu không còn đúng.
      if (k === 'addressLine') {
        delete next.latitude;
        delete next.longitude;
      }
      return next;
    });
  const setField = (k: 'receiverName' | 'phone' | 'addressLine') => (e: { target: { value: string } }) => {
    setEdited((current) => ({ ...current, [k]: true }));
    setBlurred((current) => ({ ...current, [k]: false }));
    set(k)(e);
  };
  const blurField = (k: 'receiverName' | 'phone' | 'addressLine') => () => {
    setEdited((current) => ({ ...current, [k]: true }));
    setBlurred((current) => ({ ...current, [k]: true }));
  };
  const focusField = (k: 'receiverName' | 'phone' | 'addressLine') => () => {
    setBlurred((current) => ({ ...current, [k]: false }));
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    const found = validateDelivery(draft);
    setErrors(found);
    if (Object.keys(found).length === 0) onSave(normalizeDelivery(draft));
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <Input label="Tên người nhận" value={draft.receiverName} onChange={setField('receiverName')} onFocus={focusField('receiverName')} onBlur={blurField('receiverName')} error={receiverNameError ?? errors.receiverName} autoComplete="name" />
      <Input label="Số điện thoại" value={draft.phone} onChange={setField('phone')} onFocus={focusField('phone')} onBlur={blurField('phone')} error={phoneError ?? errors.phone} inputMode="tel" autoComplete="tel" />
      <Input label="Địa chỉ" value={draft.addressLine} onChange={setField('addressLine')} onFocus={focusField('addressLine')} onBlur={blurField('addressLine')} error={addressLineError ?? errors.addressLine} autoComplete="street-address" />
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
