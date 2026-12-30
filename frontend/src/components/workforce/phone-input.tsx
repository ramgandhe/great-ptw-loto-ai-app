"use client";

import { AppSelect } from "@/components/ui/select";
import { FIELD_CLASS } from "@/components/layout/admin-page-header";
import { PHONE_COUNTRIES, splitPhone } from "@/lib/validation";

/** Country code plus a national number of the right length; stored as "+91 9876543210". */
export function PhoneInput({
  value,
  onChange,
  className = FIELD_CLASS,
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const { code, number } = splitPhone(value);
  const digits = PHONE_COUNTRIES.find((country) => country.code === code)?.digits ?? 10;
  return (
    <span className="flex gap-2">
      <AppSelect
        aria-label="Country code"
        value={code}
        className={`${className} w-36 px-2`}
        onChange={(event) => onChange(`${event.target.value} ${number}`)}
      >
        {PHONE_COUNTRIES.map((country) => (
          <option key={country.code} value={country.code}>
            {country.label}
          </option>
        ))}
      </AppSelect>
      <input
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        value={number}
        pattern={`[0-9]{${digits}}`}
        maxLength={digits}
        title={`${digits} digits, numbers only`}
        placeholder={`Phone number, e.g. ${"9".repeat(digits)}`}
        className={`${className} min-w-0 flex-1 tabular-nums`}
        onChange={(event) => onChange(`${code} ${event.target.value.replace(/\D/g, "").slice(0, digits)}`)}
      />
    </span>
  );
}
