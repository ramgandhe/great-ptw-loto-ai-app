"use client";

import { useEffect, useRef, useState } from "react";
import { AppSelect } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { FormField, fieldClassName } from "./form-field";
import { MasterDataSelect } from "./master-data-select";
import { formatWorkforceOptionLabel } from "@/components/lototo/select-field";
import type { LototoProcedureListItem } from "@/lib/lototo/types";
import {
  certificateStatusLabel,
  listIsolationCertificates,
  type IsolationCertificateListRow,
} from "@/lib/lototo/certificates";
import { defaultIsolationTitle, isGeneratedIsolationTitle } from "@/lib/permit/isolation-title";
import type { PermitLototoInput } from "@/lib/permit/types";
import type { WorkforceRecord } from "@/lib/workforce/types";
import { X } from "lucide-react";

function PersonSelect({
  id,
  value,
  disabled,
  options,
  onChange,
  placeholder,
}: {
  id: string;
  value: string;
  disabled: boolean;
  options: WorkforceRecord[];
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <AppSelect
      id={id}
      className={fieldClassName}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{placeholder}</option>
      {options.map((person) => (
        <option key={person.id} value={person.id}>
          {formatWorkforceOptionLabel(person)}
        </option>
      ))}
    </AppSelect>
  );
}

export function LototoAttachFields({
  item,
  index,
  procedures,
  people,
  permitTitle,
  hideIsolationSetup = false,
  disabled,
  /** Locks the procedure pick and remove. The existing isolation choice stays editable unless disabled. */
  procedureLocked = false,
  /** Locks isolation crew, extra points and step notes. Isolation choice and name stay editable. */
  detailsLocked = false,
  /** Procedure ids already on other LOTOTO rows; excluded from the picker (current row kept). */
  takenProcedureIds = [],
  onChange,
  onRemove,
}: {
  item: PermitLototoInput;
  index: number;
  procedures: LototoProcedureListItem[];
  people: WorkforceRecord[];
  permitTitle: string;
  /** A template names the procedure only. The permit chooses a new or existing isolation. */
  hideIsolationSetup?: boolean;
  disabled: boolean;
  procedureLocked?: boolean;
  detailsLocked?: boolean;
  takenProcedureIds?: string[];
  onChange: (next: PermitLototoInput) => void;
  onRemove: () => void;
}) {
  const [certificates, setCertificates] = useState<IsolationCertificateListRow[]>([]);
  const lastDefaultRef = useRef<string>("");

  useEffect(() => {
    if (hideIsolationSetup) return;
    let cancelled = false;
    void listIsolationCertificates()
      .then((rows) => {
        if (!cancelled) setCertificates(rows);
      })
      .catch(() => {
        if (!cancelled) setCertificates([]);
      });
    return () => {
      cancelled = true;
    };
  }, [hideIsolationSetup]);

  const taken = new Set(takenProcedureIds.filter((id) => id && id !== item.procedureId));
  const selectableProcedures = procedures.filter((row) => !taken.has(row.id));
  const procedure = procedures.find((row) => row.id === item.procedureId);
  // Keep the current selection visible even if it fell out of the filtered list.
  const procedureOptions =
    item.procedureId && procedure && !selectableProcedures.some((row) => row.id === item.procedureId)
      ? [procedure, ...selectableProcedures]
      : selectableProcedures;
  const creatingNew = Boolean(item.procedureId) && !(item.certificateId ?? "").trim();
  const suggested = defaultIsolationTitle({
    permitTitle,
    procedureCode: procedure?.code,
    procedureTitle: procedure?.title,
  });

  useEffect(() => {
    if (hideIsolationSetup || !creatingNew || !item.procedureId || disabled) return;
    const current = item.isolationTitle?.trim() ?? "";
    const previousDefault = lastDefaultRef.current;
    const untouched = isGeneratedIsolationTitle(current, {
      previous: previousDefault,
      permitTitle,
      procedureCode: procedure?.code,
      procedureTitle: procedure?.title,
    });
    // Customized names stay put; do not move the "last default" marker to the new suggestion.
    if (!untouched) return;
    if (current === suggested) {
      lastDefaultRef.current = suggested;
      return;
    }
    lastDefaultRef.current = suggested;
    onChange({ ...item, isolationTitle: suggested });
    // Intentionally sync when permit title / procedure / create-new mode changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hideIsolationSetup, creatingNew, item.procedureId, permitTitle, procedure?.code, procedure?.title, disabled]);

  const matches = certificates.filter(
    (row) => row.certificate.procedureId === item.procedureId && row.certificate.status !== "closed",
  );

  return (
    <div className="grid gap-4 rounded-xl border border-border p-4">
      <div className="flex items-end gap-2">
        <FormField label="LOTOTO procedure" htmlFor={`lototo-${index}`} className="flex-1">
          <MasterDataSelect
            id={`lototo-${index}`}
            value={item.procedureId}
            options={procedureOptions.map((row) => ({
              id: row.id,
              name: row.title,
              code: row.code,
            }))}
            disabled={disabled || procedureLocked}
            placeholder="Select published procedure"
            onChange={(procedureId) => {
              const next = procedures.find((row) => row.id === procedureId);
              const nextDefault = defaultIsolationTitle({
                permitTitle,
                procedureCode: next?.code,
                procedureTitle: next?.title,
              });
              lastDefaultRef.current = nextDefault;
              onChange({
                ...item,
                procedureId,
                certificateId: "",
                isolationTitle: nextDefault,
              });
            }}
          />
        </FormField>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={disabled || procedureLocked}
          aria-label="Remove LOTOTO procedure"
          onClick={onRemove}
          className="shrink-0 text-muted-foreground hover:text-destructive"
        >
          <X aria-hidden />
        </Button>
      </div>

      {item.procedureId && !hideIsolationSetup ? (
        <FormField label="Existing isolation" htmlFor={`lototo-certificate-${index}`}>
          <AppSelect
            id={`lototo-certificate-${index}`}
            className={fieldClassName}
            value={item.certificateId ?? ""}
            disabled={disabled}
            onChange={(event) => {
              const certificateId = event.target.value;
              if (certificateId) {
                onChange({ ...item, certificateId, isolationTitle: "" });
                return;
              }
              const nextDefault = defaultIsolationTitle({
                permitTitle,
                procedureCode: procedure?.code,
                procedureTitle: procedure?.title,
              });
              lastDefaultRef.current = nextDefault;
              onChange({ ...item, certificateId: "", isolationTitle: nextDefault });
            }}
          >
            <option value="">Create a new isolation when this permit is approved</option>
            {matches.map((row) => (
              <option key={row.certificate.id} value={row.certificate.id}>
                {row.certificate.certificateNumber} · {certificateStatusLabel(row.certificate.status)} ·{" "}
                {row.certificate.title}
              </option>
            ))}
          </AppSelect>
          <p className="text-xs text-muted-foreground">
            Pick an existing isolation to share it. Apply steps already passed stay passed; this permit adds its own
            personal lock. Extra points are recorded on the isolation by the isolator.
          </p>
        </FormField>
      ) : null}

      {creatingNew && !hideIsolationSetup ? (
        <FormField label="Isolation name" htmlFor={`lototo-title-${index}`} required>
          <input
            id={`lototo-title-${index}`}
            className={fieldClassName}
            value={item.isolationTitle ?? ""}
            disabled={disabled}
            maxLength={255}
            required
            onChange={(event) => onChange({ ...item, isolationTitle: event.target.value })}
            placeholder={suggested}
          />
          <p className="text-xs text-muted-foreground">
            This becomes the isolation title when the permit is approved. Edit it if the default is unclear.
          </p>
        </FormField>
      ) : null}

      <div className="grid gap-3">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium">Isolation crew</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || detailsLocked}
            onClick={() => onChange({ ...item, crew: [...item.crew, { workforceUserId: "" }] })}
          >
            Add crew
          </Button>
        </div>
        {item.crew.map((row, crewIndex) => (
          <div key={`crew-${index}-${crewIndex}`} className="flex items-end gap-2">
            <FormField label="Crew member" htmlFor={`crew-${index}-${crewIndex}`} className="flex-1">
              <PersonSelect
                id={`crew-${index}-${crewIndex}`}
                value={row.workforceUserId}
                disabled={disabled || detailsLocked}
                options={people}
                placeholder="Select crew"
                onChange={(workforceUserId) => {
                  const crew = [...item.crew];
                  crew[crewIndex] = { workforceUserId };
                  onChange({ ...item, crew });
                }}
              />
            </FormField>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={disabled || detailsLocked}
              aria-label="Remove crew member"
              onClick={() => onChange({ ...item, crew: item.crew.filter((_, i) => i !== crewIndex) })}
              className="shrink-0 text-muted-foreground hover:text-destructive"
            >
              <X aria-hidden />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
