import React, { forwardRef, useLayoutEffect, useRef, useState } from "react";
import {
  computeCaretForDigits,
  countDigitsBeforeCaret,
  deleteDigitAcrossSeparator,
  formatMoneyInput,
  parseMoneyInput,
} from "../utils/moneyInput";

export interface MoneyInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "type" | "value" | "onChange" | "inputMode"
  > {
  /** Canonical raw integer string (e.g. "150000000", "-50000000", "", "-") */
  value: string;
  /** Emits the clean canonical raw integer string whenever user edits */
  onValueChange: (raw: string) => void;
  /** Allow leading negative sign (e.g. Club Bank Balance) */
  allowNegative?: boolean;
  /** Maximum number of integer digits allowed (default: 12) */
  maxDigits?: number;
}

/**
 * Right-aligned, thousand-separated currency input (`150,000,000` / `-50,000,000`).
 * Keeps underlying state as a clean raw integer string while formatting live with
 * caret preservation and smooth Backspace/Delete across commas.
 */
export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(
  (
    {
      value,
      onValueChange,
      allowNegative = false,
      maxDigits = 12,
      className = "",
      onKeyDown,
      onCompositionStart,
      onCompositionEnd,
      ...rest
    },
    forwardedRef
  ) => {
    const innerRef = useRef<HTMLInputElement | null>(null);
    const pendingCaretRef = useRef<number | null>(null);
    const composingRef = useRef(false);
    const [caretTick, setCaretTick] = useState(0);

    const setRefs = (el: HTMLInputElement | null) => {
      innerRef.current = el;
      if (typeof forwardedRef === "function") {
        forwardedRef(el);
      } else if (forwardedRef) {
        forwardedRef.current = el;
      }
    };

    const displayValue = formatMoneyInput(value, { allowNegative, maxDigits });

    useLayoutEffect(() => {
      const targetPos = pendingCaretRef.current;
      if (targetPos === null) return;
      pendingCaretRef.current = null;
      const el = innerRef.current;
      if (!el || document.activeElement !== el) return;
      const clamped = Math.max(0, Math.min(targetPos, el.value.length));
      try {
        el.setSelectionRange(clamped, clamped);
      } catch {
        // Ignore selection errors on unsupported input states
      }
    }, [displayValue, caretTick]);

    const applyRawWithCaret = (
      rawCandidate: string,
      digitsBefore: number,
      hasMinusBefore: boolean
    ) => {
      const nextRaw = parseMoneyInput(rawCandidate, { allowNegative, maxDigits });
      const nextFormatted = formatMoneyInput(nextRaw, { allowNegative, maxDigits });
      pendingCaretRef.current = computeCaretForDigits(
        nextFormatted,
        digitsBefore,
        hasMinusBefore
      );
      if (nextRaw === value) {
        // Force layout effect to snap caret back even when rejected input leaves `value` unchanged
        setCaretTick((t) => t + 1);
      } else {
        onValueChange(nextRaw);
      }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const nextText = e.target.value;
      if (composingRef.current) {
        onValueChange(parseMoneyInput(nextText, { allowNegative, maxDigits }));
        return;
      }
      const caret = e.target.selectionStart ?? nextText.length;
      const { digits, hasMinus } = countDigitsBeforeCaret(nextText, caret);
      applyRawWithCaret(nextText, digits, hasMinus);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (!e.nativeEvent.isComposing && e.keyCode !== 229) {
        const el = e.currentTarget;
        const start = el.selectionStart;
        const end = el.selectionEnd;
        if (
          start !== null &&
          end !== null &&
          start === end &&
          (e.key === "Backspace" || e.key === "Delete")
        ) {
          const skip = deleteDigitAcrossSeparator(
            el.value,
            start,
            e.key === "Backspace" ? "backspace" : "delete"
          );
          if (skip) {
            e.preventDefault();
            applyRawWithCaret(skip.nextText, skip.digitsBefore, skip.hasMinus);
            onKeyDown?.(e);
            return;
          }
        }
      }
      onKeyDown?.(e);
    };

    return (
      <input
        {...rest}
        ref={setRefs}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        value={displayValue}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onCompositionStart={(e) => {
          composingRef.current = true;
          onCompositionStart?.(e);
        }}
        onCompositionEnd={(e) => {
          composingRef.current = false;
          const nextText = e.currentTarget.value;
          const caret = e.currentTarget.selectionStart ?? nextText.length;
          const { digits, hasMinus } = countDigitsBeforeCaret(nextText, caret);
          applyRawWithCaret(nextText, digits, hasMinus);
          onCompositionEnd?.(e);
        }}
        className={`${className} text-right tabular-nums`.trim()}
      />
    );
  }
);

MoneyInput.displayName = "MoneyInput";
