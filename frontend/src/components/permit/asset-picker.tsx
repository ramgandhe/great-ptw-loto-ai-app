"use client";

import { Search, X } from "lucide-react";
import type { AssetRecord } from "@/lib/place/api";
import { cn } from "@/lib/utils";
import { fieldClassName } from "./form-field";

function assetLabel(asset: AssetRecord, locationId: string, locationNames?: Record<string, string>) {
  const place = asset.workLocationId !== locationId ? locationNames?.[asset.workLocationId] : "";
  return place ? `${asset.code} — ${asset.name} · ${place}` : `${asset.code} — ${asset.name}`;
}

/** Assets at one work location and its child locations: chosen chips, a search, and a short tick list. */
export function AssetPicker({
  locationId,
  assets,
  selectedIds,
  query,
  onQueryChange,
  onToggle,
  disabled,
  error,
  searchId = "asset-search",
  className,
  locationNames,
}: {
  locationId: string;
  assets: AssetRecord[];
  selectedIds: string[];
  query: string;
  onQueryChange: (query: string) => void;
  onToggle: (assetId: string) => void;
  disabled?: boolean;
  error?: string | null;
  searchId?: string;
  className?: string;
  locationNames?: Record<string, string>;
}) {
  const needle = query.trim().toLowerCase();
  const visible = assets.filter((asset) => {
    if (!needle) return true;
    const place = locationNames?.[asset.workLocationId] ?? "";
    return `${asset.code} ${asset.name} ${place}`.toLowerCase().includes(needle);
  });
  const selected = selectedIds.map((id) => {
    const asset = assets.find((row) => row.id === id);
    return { id, label: asset ? assetLabel(asset, locationId, locationNames) : "Saved asset" };
  });
  return (
    <div id="assetIds" className={cn("grid gap-1.5 text-sm", className)}>
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium">Assets</span>
        {locationId && assets.length > 0 ? (
          <div className="relative w-full max-w-72">
            <label htmlFor={searchId} className="sr-only">
              Search assets
            </label>
            <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Search assets"
              className={cn(fieldClassName, "h-7 pl-8")}
            />
          </div>
        ) : null}
      </div>
      {!locationId ? (
        <p className="text-muted-foreground">Choose a work location to pick assets there.</p>
      ) : assets.length === 0 ? (
        <p className="text-muted-foreground">No assets are recorded at this work location or under it.</p>
      ) : (
        <div className="grid gap-2">
          {selected.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5" aria-label="Selected assets">
              {selected.map((asset) => (
                <li key={asset.id}>
                  <span className="chip inline-flex max-w-full items-center gap-1 rounded-full py-0.5 pl-2.5 pr-1 text-sm">
                    <span className="min-w-0 truncate">{asset.label}</span>
                    {disabled ? null : (
                      <button
                        type="button"
                        aria-label={`Remove ${asset.label}`}
                        onClick={() => onToggle(asset.id)}
                        className="rounded-full p-1 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        <X aria-hidden className="size-3.5" />
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {visible.length === 0 ? (
            <p className="text-muted-foreground">No assets match “{query.trim()}”.</p>
          ) : (
            <div role="group" aria-label="Assets at this location or under it" className="grid max-h-80 gap-1 overflow-y-auto rounded-lg border border-border p-2">
              {visible.map((asset) => (
                <label key={asset.id} className="flex min-h-11 items-center gap-2 rounded-md px-1 hover:bg-muted/60">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(asset.id)}
                    disabled={disabled}
                    onChange={() => onToggle(asset.id)}
                    className="size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  />
                  {assetLabel(asset, locationId, locationNames)}
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <span className="text-xs text-muted-foreground">Changing the location or the assets fills hazards, PPE, LOTOTO and gas tests again.</span>
    </div>
  );
}
