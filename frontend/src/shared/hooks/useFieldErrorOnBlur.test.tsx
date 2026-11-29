// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useFieldErrorOnBlur } from './useFieldErrorOnBlur';

describe('useFieldErrorOnBlur', () => {
  it('does not validate while focused and validates format when blurred', () => {
    const validate = (value: string) => value.includes('@') ? undefined : 'Email không hợp lệ';
    const { result, rerender } = renderHook(
      ({ value, blurred }) => useFieldErrorOnBlur(value, validate, { touched: true, blurred }),
      { initialProps: { value: 'bad', blurred: false } },
    );

    expect(result.current).toBeUndefined();
    rerender({ value: 'bad', blurred: true });
    expect(result.current).toBe('Email không hợp lệ');

    rerender({ value: 'bad', blurred: false });
    expect(result.current).toBeUndefined();
    rerender({ value: 'bad', blurred: true });
    expect(result.current).toBe('Email không hợp lệ');

    rerender({ value: 'good@example.com', blurred: false });
    expect(result.current).toBeUndefined();
    rerender({ value: 'good@example.com', blurred: true });
    expect(result.current).toBeUndefined();
  });

  it('validates a blank field on blur but not when the page first renders', () => {
    const validate = (value: string) => value ? undefined : 'Vui lòng nhập bắt buộc';
    const { result, rerender } = renderHook(
      ({ touched, blurred }) => useFieldErrorOnBlur('', validate, { touched, blurred }),
      { initialProps: { touched: false, blurred: false } },
    );

    expect(result.current).toBeUndefined();
    rerender({ touched: true, blurred: true });
    expect(result.current).toBe('Vui lòng nhập bắt buộc');
  });

  it('revalidates when a dependent field changes after blur', () => {
    const { result, rerender } = renderHook(
      ({ value, password, blurred }) => useFieldErrorOnBlur(
        value,
        (fieldValue) => fieldValue === password ? undefined : 'Không khớp',
        { context: password, touched: true, blurred },
      ),
      { initialProps: { value: 'first', password: 'first', blurred: true } },
    );

    expect(result.current).toBeUndefined();
    rerender({ value: 'first', password: 'second', blurred: true });
    expect(result.current).toBe('Không khớp');
  });
});
