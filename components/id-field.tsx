"use client";

import { useState } from "react";

/**
 * A registration or bank number. Checks the digit count as you type and
 * warns next to the field, but never blocks saving: formats vary.
 */
export function IdField({
  id,
  name,
  label,
  defaultValue,
  digits,
  hint,
  numeric = true,
}: {
  id: string;
  name: string;
  label: string;
  defaultValue: string;
  /** Expected digit counts, e.g. [15, 20]. */
  digits?: number[];
  hint?: string;
  numeric?: boolean;
}) {
  const [value, setValue] = useState(defaultValue);
  const count = value.replace(/\D/g, "").length;
  const wrongChars = numeric && /[^\d\s]/.test(value);
  const wrongLength = digits && count > 0 && !digits.includes(count);
  const warning = wrongChars
    ? "Use digits only."
    : wrongLength
      ? `${count} digits. Usually ${digits.join(" or ")}.`
      : null;

  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <input
        id={id}
        name={name}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        inputMode={numeric ? "numeric" : undefined}
        autoComplete="off"
        spellCheck={false}
        aria-describedby={`${id}-hint`}
        aria-invalid={warning ? true : undefined}
        className="input num"
      />
      <p id={`${id}-hint`} className={warning ? "mt-1 text-[12.5px] font-medium text-due" : "hint"}>
        {warning ?? hint}
      </p>
    </div>
  );
}
