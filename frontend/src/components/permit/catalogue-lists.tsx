"use client";

import { useState } from "react";
import { Check, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fieldClassName } from "./form-field";

/** Searchable multi-select list for catalogue items. */
export function ChipPicker({
  label,
  options,
  selected,
  disabled,
  empty,
  selectionStyle = "checkbox",
  quantityFor,
  onQuantityChange,
  optionDisabled,
  quantityDisabled,
  onToggle,
}: {
  label: string;
  options: { id: string; name: string; hint?: string }[];
  selected: string[];
  disabled: boolean;
  empty?: string;
  selectionStyle?: "checkbox" | "row";
  quantityFor?: (id: string) => number | undefined;
  onQuantityChange?: (id: string, quantity: number) => void;
  optionDisabled?: (id: string, selected: boolean) => boolean;
  quantityDisabled?: boolean;
  onToggle: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLowerCase();
  const filteredOptions = options.filter((option) => option.name.toLowerCase().includes(normalizedQuery));
  const normalizedLabel = label.toLowerCase();
  const searchId = `${normalizedLabel.replace(/\s+/g, "-")}-search`;

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-baseline gap-2">
          <h3 className="font-sans text-base font-semibold">{label}</h3>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {selected.length} selected
          </p>
        </div>
        {options.length ? (
          <div className="relative w-full sm:mt-0.5 sm:w-72">
            <label htmlFor={searchId} className="sr-only">
              Search {normalizedLabel}
            </label>
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={`Search ${normalizedLabel}`}
              disabled={disabled}
              className={cn(fieldClassName, "h-10 pl-9")}
            />
          </div>
        ) : null}
      </div>
      {options.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">
          {empty ?? "Nothing to choose from yet. An administrator adds these under Organisation."}
        </p>
      ) : filteredOptions.length ? (
        <div role="group" aria-label={label} className="grid gap-x-6 sm:grid-cols-2">
          {filteredOptions.map((option) => {
            const on = selected.includes(option.id);
            const checkboxId = `${searchId}-${option.id}`;
            const rowStyle = selectionStyle === "row";
            const quantity = quantityFor?.(option.id);
            const rowDisabled = disabled || Boolean(optionDisabled?.(option.id, on));
            return (
              <div
                key={option.id}
                className={cn(
                  "relative flex min-h-11 items-center gap-3 border-b border-border px-2 py-2 text-sm transition-colors",
                  rowStyle && "rounded-md border border-transparent px-3",
                  rowStyle && on && "border-primary/30 bg-primary/5 font-medium",
                  !rowStyle && on && "bg-primary/5 font-medium",
                )}
              >
                <label htmlFor={checkboxId} className="flex min-h-9 min-w-0 flex-1 cursor-pointer items-center gap-3 has-disabled:cursor-not-allowed has-disabled:opacity-60">
                  <input
                    id={checkboxId}
                    type="checkbox"
                    checked={on}
                    disabled={rowDisabled}
                    onChange={() => onToggle(option.id)}
                    className={cn(
                      "size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      rowStyle && "peer sr-only",
                    )}
                  />
                  {rowStyle ? (
                    <span
                      aria-hidden
                      className="grid size-5 shrink-0 place-items-center rounded-full border border-input bg-background text-transparent transition-colors peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring"
                    >
                      <Check className="size-3.5" />
                    </span>
                  ) : null}
                  <span className="min-w-0">
                    {option.name}
                    {option.hint ? <span className="mt-0.5 block text-xs text-muted-foreground">{option.hint}</span> : null}
                  </span>
                </label>
                {on && quantityFor && onQuantityChange ? (
                  <label className="flex shrink-0 items-center gap-2 text-xs font-medium text-muted-foreground">
                    <span>Qty</span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={quantity ?? 1}
                      disabled={disabled || quantityDisabled}
                      aria-label={`${option.name} quantity`}
                      onChange={(event) => onQuantityChange(option.id, Math.max(1, Number(event.target.value) || 1))}
                      className="h-9 w-20 rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50" placeholder="How many, e.g. 2" />
                  </label>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="py-3 text-sm text-muted-foreground">No {normalizedLabel} match “{query.trim()}”.</p>
      )}
    </div>
  );
}

export function ConfiguredList({
  title,
  items,
  empty,
  omitted = [],
  extras = [],
  disabled,
  onOmit,
  onExtrasChange,
}: {
  title: string;
  items: string[];
  empty: string;
  omitted?: string[];
  extras?: string[];
  disabled?: boolean;
  onOmit?: (omitted: string[]) => void;
  onExtrasChange?: (extras: string[]) => void;
}) {
  const skip = new Set(omitted);
  const visible = items.filter((item) => !skip.has(item));
  const removed = omitted.filter((item) => items.includes(item));
  return (
    <div className="grid gap-1">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{title}</p>
        {onExtrasChange ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="size-8 shrink-0"
            disabled={disabled}
            aria-label={`Add ${title.toLowerCase()}`}
            onClick={() => onExtrasChange([...extras, ""])}
          >
            <Plus aria-hidden />
          </Button>
        ) : null}
      </div>
      {visible.length ? (
        <ul className="space-y-1 text-sm">
          {visible.map((item) => (
            <li key={item} className="flex items-start justify-between gap-2">
              <span>{item}</span>
              {onOmit ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  aria-label={`Remove ${item} from this permit`}
                  onClick={() => onOmit([...omitted, item])}
                >
                  <X aria-hidden />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : extras.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : null}
      {onExtrasChange
        ? extras.map((value, index) => (
            <div key={`${title}-extra-${index}`} className="flex gap-2">
              <input
                aria-label={`${title} addition ${index + 1}`}
                placeholder={`Extra ${title.toLowerCase()}, e.g. site-specific item`}
                className={fieldClassName}
                value={value}
                disabled={disabled}
                onChange={(event) => {
                  const next = [...extras];
                  next[index] = event.target.value;
                  onExtrasChange(next);
                }}
              />
              <Button
                type="button"
                variant="ghost"
                disabled={disabled}
                aria-label={`Remove ${title} addition ${index + 1}`}
                onClick={() => onExtrasChange(extras.filter((_, i) => i !== index))}
              >
                <X aria-hidden />
              </Button>
            </div>
          ))
        : null}
      {removed.length && onOmit ? (
        <div className="grid gap-1">
          <p className="text-xs text-muted-foreground">Removed for this permit only. Catalogue is unchanged.</p>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {removed.map((item) => (
              <li key={`omitted-${item}`} className="flex items-start justify-between gap-2">
                <span className="line-through">{item}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  aria-label={`Restore ${item} on this permit`}
                  onClick={() => onOmit(omitted.filter((line) => line !== item))}
                >
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function ExtraStringList({
  label,
  values,
  disabled,
  onChange,
}: {
  label: string;
  values: string[];
  disabled: boolean;
  onChange: (values: string[]) => void;
}) {
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{label}</p>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="size-8 shrink-0"
          disabled={disabled}
          aria-label={`Add ${label.toLowerCase()}`}
          onClick={() => onChange([...values, ""])}
        >
          <Plus aria-hidden />
        </Button>
      </div>
      {values.map((value, index) => (
        <div key={`${label}-${index}`} className="flex gap-2">
          <input
            aria-label={`${label} ${index + 1}`}
            placeholder={`${label}, e.g. site-specific item`}
            className={fieldClassName}
            value={value}
            disabled={disabled}
            onChange={(event) => {
              const next = [...values];
              next[index] = event.target.value;
              onChange(next);
            }}
          />
          <Button
            type="button"
            variant="ghost"
            disabled={disabled}
            aria-label={`Remove ${label} ${index + 1}`}
            onClick={() => onChange(values.filter((_, i) => i !== index))}
          >
            <X aria-hidden />
          </Button>
        </div>
      ))}
    </div>
  );
}
