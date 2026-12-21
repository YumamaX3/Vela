"use client";

import { useId } from "react";
import { cn } from "@/shared/utils/cn";

export default function Select({
  label,
  options = [],
  value,
  onChange,
  placeholder = "Select an option",
  error,
  hint,
  disabled = false,
  required = false,
  className,
  selectClassName,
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
          {/* Decorative only — the select below carries the real `required`
              attribute, so the requirement is announced once, by the control. */}
          {required && <span aria-hidden="true" className="text-red-500 ml-1">*</span>}
        </label>
      )}
      <div className="relative">
        <select
          id={controlId}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${controlId}-feedback` : undefined}
          value={value}
          onChange={onChange}
          disabled={disabled}
          required={required}
          className={cn(
            "min-w-0 w-full py-2.5 px-3 pr-10 text-sm text-text-main",
            "bg-surface-2 border border-border-strong rounded-[var(--radius-brand)] appearance-none",
            "focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500/40",
            "motion-control disabled:opacity-50 disabled:cursor-not-allowed",
            "text-base sm:text-sm",
            error && "ring-1 ring-red-500 focus:ring-2 focus:ring-red-500/40 border-red-500/40",
            selectClassName
          )}
          {...props}
        >
          <option value="" disabled>
            {placeholder}
          </option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-text-muted">
          <span aria-hidden="true" className="material-symbols-outlined text-xl">expand_more</span>
        </div>
      </div>
      {error && (
        <p id={`${controlId}-feedback`} role="alert" className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1">
          <span className="material-symbols-outlined text-sm">error</span>
          {error}
        </p>
      )}
      {hint && !error && (
        <p id={`${controlId}-feedback`} className="text-xs text-text-muted">{hint}</p>
      )}
    </div>
  );
}
