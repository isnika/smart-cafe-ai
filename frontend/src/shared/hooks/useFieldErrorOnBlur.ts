export interface FieldValidationState {
  context?: string;
  touched?: boolean;
  blurred?: boolean;
}

/** Show validation only after a field has been blurred. */
export function useFieldErrorOnBlur(
  value: string,
  validate: (value: string) => string | undefined,
  state: FieldValidationState = {},
): string | undefined {
  if (!state.blurred || (!value.trim() && !state.touched)) return undefined;
  return validate(value);
}
