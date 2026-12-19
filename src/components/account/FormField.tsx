"use client";

import type { HTMLAttributes, HTMLInputTypeAttribute } from "react";

export type FormFieldProps = {
  label: string;
  name: string;
  type?: HTMLInputTypeAttribute;
  autoComplete?: string;
  placeholder?: string;
  defaultValue?: string;
  required?: boolean;
  disabled?: boolean;
  hint?: string;
  error?: string;
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
};

const inputClass =
  "mt-1.5 w-full rounded-xl border border-border bg-gray-50 px-4 py-3 text-base outline-none transition-colors focus:border-primary-dark focus:bg-white focus:ring-1 focus:ring-primary-dark disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-muted";

export default function FormField({
  label,
  name,
  type = "text",
  autoComplete,
  placeholder,
  defaultValue,
  required,
  disabled,
  hint,
  error,
  inputMode,
}: FormFieldProps) {
  const hintId = hint ? `${name}-hint` : undefined;
  const errorId = error ? `${name}-error` : undefined;

  return (
    <label className="block" htmlFor={name}>
      <span className="text-sm font-semibold text-foreground">
        {label}
        {!required ? (
          <span className="ml-1 text-sm font-normal text-muted">
            (optional)
          </span>
        ) : null}
      </span>
      <input
        id={name}
        name={name}
        type={type}
        autoComplete={autoComplete}
        placeholder={placeholder}
        defaultValue={defaultValue}
        required={required}
        disabled={disabled}
        inputMode={inputMode}
        aria-describedby={
          [hintId, errorId].filter(Boolean).join(" ") || undefined
        }
        aria-invalid={error ? true : undefined}
        className={`${inputClass} ${error ? "border-red-300 focus:border-red-400 focus:ring-red-200" : ""}`}
      />
      {hint && !error ? (
        <span id={hintId} className="mt-1 block text-sm text-muted">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={errorId} className="mt-1 block text-sm text-red-600">
          {error}
        </span>
      ) : null}
    </label>
  );
}
