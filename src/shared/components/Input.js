"use client";

import { useId } from "react";
import { cn } from "@/shared/utils/cn";

// The shared text field.
//
// `required` reaches the element, and it is worth naming why that line exists:
// the prop used to be destructured out of `props` and then never handed to the
// <input>, so the red asterisk was a promise the browser never kept — native
// validation stayed disengaged on EVERY form that renders this component, for
// as long as no caller passed the prop (which is why it survived unnoticed).
// Spending the attribute again is the whole mending; the asterisk is now
// decorative (`aria-hidden`) because the control itself carries the semantics.
export default function Input({
  label,
  type = "text",
  placeholder,
  value,
  onChange,
  error,
  hint,
  icon,
  disabled = false,
  required = false,
  className,
  inputClassName,
  id,
  ...props
}) {
  const generatedId = useId();
  const controlId = id || generatedId;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      {label && (
        <label htmlFor={controlId} className="text-sm font-medium text-text-main">
          {label}
          {/* Decorative only — the input below carries the real `required`
              attribute, so a screen reader announces the requirement once
              instead of reading a stray "star". */}
          {required && <span aria-hidden="true" className="text-red-500 ml-1">*</span>}
        </label>
      )}
      <div className="relative">
        {icon && (
          <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-text-muted">
            <span aria-hidden="true" className="material-symbols-outlined text-xl">{icon}</span>
          </div>
        )}
        <input
          id={controlId}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${controlId}-feedback` : undefined}
          type={type}
          placeholder={placeholder}
          value={value}
          onChange={onChange}
          disabled={disabled}
          required={required}
          className={cn(
            "min-w-0 w-full py-2.5 px-3 text-sm text-text-main bg-surface-2 rounded-[var(--radius-brand)]",
            "border border-border-strong placeholder-text-muted/70",
            "focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500/40",
            "motion-control disabled:opacity-50 disabled:cursor-not-allowed",
            // iOS zoom fix
            "text-base sm:text-sm",
            icon && "pl-10",
            error && "ring-1 ring-red-500 focus:ring-2 focus:ring-red-500/40 border-red-500/40",
            inputClassName
          )}
          {...props}
        />
      </div>
      {error && (
        <p id={`${controlId}-feedback`} role="alert" className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1">
          {/* Decorative — the message text beside it carries the name. */}
          <span className="material-symbols-outlined text-sm" aria-hidden="true">error</span>
          {error}
        </p>
      )}
      {hint && !error && (
        <p id={`${controlId}-feedback`} className="text-xs text-text-muted">{hint}</p>
      )}
    </div>
  );
}
