import { useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { Input } from '@/shared/ui';

function formatDisplayDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
}

function parseDisplayDate(value: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

interface DateFieldProps {
  label: string;
  value: string;
  min?: string;
  max?: string;
  onChange: (value: string) => void;
}

export function DateField({ label, value, min, max, onChange }: DateFieldProps) {
  const pickerRef = useRef<HTMLInputElement>(null);
  const [draftState, setDraftState] = useState(() => ({ sourceValue: value, text: formatDisplayDate(value) }));
  const draft = draftState.sourceValue === value ? draftState.text : formatDisplayDate(value);

  const isAllowed = (date: string) => (!min || date >= min) && (!max || date <= max);
  const updateDraft = (next: string) => {
    setDraftState({ sourceValue: value, text: next });
    const parsed = parseDisplayDate(next);
    if (parsed && isAllowed(parsed)) onChange(parsed);
  };

  return (
    <div>
      <Input
        label={label}
        type="text"
        inputMode="numeric"
        placeholder="dd/mm/yyyy"
        maxLength={10}
        value={draft}
        onChange={(event) => updateDraft(event.target.value)}
        onBlur={() => {
          const parsed = parseDisplayDate(draft);
          if (!parsed || !isAllowed(parsed)) setDraftState({ sourceValue: value, text: formatDisplayDate(value) });
        }}
        rightElement={
          <button
            type="button"
            aria-label={`Mở lịch chọn ${label.toLowerCase()}`}
            onClick={() => {
              const picker = pickerRef.current;
              if (!picker) return;
              if (typeof picker.showPicker === 'function') picker.showPicker();
              else picker.click();
            }}
            className="grid size-8 place-items-center rounded text-gray-500 hover:bg-gray-100"
          >
            <CalendarDays aria-hidden className="size-4" />
          </button>
        }
      />
      <input
        ref={pickerRef}
        type="date"
        aria-label={`Lịch ${label}`}
        aria-hidden="true"
        tabIndex={-1}
        value={value}
        min={min}
        max={max}
        onChange={(event) => onChange(event.target.value)}
        className="sr-only"
      />
    </div>
  );
}
