import { useState, type FormEvent } from "react";
import { isValidTableCode } from "@/features/dine-in/validators";
import { Button } from "@/shared/ui";
import { useFieldErrorOnBlur } from "@/shared/hooks/useFieldErrorOnBlur";
import { useEnterTable } from "../hooks/useEnterTable";

/** Nhập mã bàn thủ công. Chỉ điều hướng khi server xác nhận mã tồn tại, nên không bao giờ có bàn giả. */
export function TableCodeForm({ onDone }: { onDone?: () => void }) {
  const enterTable = useEnterTable();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [codeEdited, setCodeEdited] = useState(false);
  const [codeBlurred, setCodeBlurred] = useState(false);
  const formatError = useFieldErrorOnBlur(
    code,
    (value) => isValidTableCode(value) ? undefined : "Mã bàn chỉ gồm chữ, số, gạch ngang hoặc gạch dưới.",
    { touched: codeEdited, blurred: codeBlurred },
  );

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const value = code.trim();
    if (!isValidTableCode(value)) {
      setError("Mã bàn chỉ gồm chữ, số, gạch ngang hoặc gạch dưới.");
      return;
    }
    setChecking(true);
    setError(null);
    const failure = await enterTable(value);
    setChecking(false);
    if (failure) setError(failure);
    else onDone?.();
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="space-y-3" noValidate>
      <div>
        <label htmlFor="table-code" className="mb-1 block text-body font-medium text-gray-800">
          Mã bàn
        </label>
        <input
          id="table-code"
          value={code}
          onFocus={() => setCodeBlurred(false)}
          onChange={(e) => {
            setCode(e.target.value);
            setCodeEdited(true);
            setCodeBlurred(false);
            setError(null);
          }}
          onBlur={() => {
            setCodeEdited(true);
            setCodeBlurred(true);
          }}
          placeholder="Ví dụ: QR-B1-T05"
          autoComplete="off"
          autoCapitalize="characters"
          aria-invalid={formatError || error ? true : undefined}
          aria-describedby={formatError || error ? "table-code-error" : undefined}
          className="h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-body-lg text-gray-900 placeholder:text-gray-500 transition-colors focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200"
        />
        {(formatError || error) && (
          <p id="table-code-error" role="alert" className="mt-1 text-caption text-error-strong">
            {formatError ?? error}
          </p>
        )}
      </div>
      <Button type="submit" fullWidth loading={checking} disabled={!code.trim()}>
        Vào bàn
      </Button>
    </form>
  );
}
