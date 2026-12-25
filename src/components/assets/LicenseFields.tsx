"use client";

import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { LICENSES, licenseInfo } from "@/lib/seo/model";
import type { Asset, AssetLicense, LicenseKind } from "@/lib/types";
import { useAssets } from "@/stores/assets";

const EMPTY: AssetLicense = { kind: "unknown", author: "", source: "", attribution: "", notes: "" };

/** Where an asset came from and what its licence allows; used for credits and warnings. */
export function LicenseFields({ asset, compact }: { asset: Asset; compact?: boolean }) {
  const current = asset.license ?? EMPTY;
  const [draft, setDraft] = useState<AssetLicense>(current);
  const [syncedFrom, setSyncedFrom] = useState(asset.license);
  // Follow changes made elsewhere (another panel, an import).
  if (syncedFrom !== asset.license) {
    setSyncedFrom(asset.license);
    setDraft(asset.license ?? EMPTY);
  }
  const info = licenseInfo(draft.kind);
  const save = (next: AssetLicense) => void useAssets.getState().update(asset.id, { license: next });
  const text = (key: "author" | "source" | "attribution" | "notes", max: number) => ({
    value: draft[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft({ ...draft, [key]: e.target.value.slice(0, max) }),
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const v = e.target.value.slice(0, max);
      if (v !== current[key]) save({ ...current, ...draft, [key]: v });
    },
  });
  const id = (k: string) => `lic-${asset.id}-${k}`;
  return (
    <div className="space-y-3">
      <Field label="Licence" htmlFor={id("kind")} hint={info.help}>
        <Select
          id={id("kind")}
          value={draft.kind}
          onChange={(e) => {
            const next = { ...draft, kind: e.target.value as LicenseKind };
            setDraft(next);
            save(next);
          }}
        >
          {LICENSES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </Select>
      </Field>
      {info.monetizable === false && (
        <p className="flex gap-2 text-[12px] text-rose-400">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> Not allowed in monetised videos.
        </p>
      )}
      {draft.kind === "unknown" && (
        <p className="flex gap-2 text-[12px] text-amber-400">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> Only publish audio and images you have the right to use.
        </p>
      )}
      {(!compact || draft.kind !== "own") && (
        <div className={compact ? "grid gap-3 sm:grid-cols-2" : "space-y-3"}>
          <Field label="Author or rights holder" htmlFor={id("author")}>
            <Input id={id("author")} {...text("author", 120)} />
          </Field>
          <Field label="Source (website or service)" htmlFor={id("source")}>
            <Input id={id("source")} {...text("source", 300)} placeholder="https://…" />
          </Field>
        </div>
      )}
      {(info.needsCredit || draft.attribution) && (
        <Field label="Credit line" htmlFor={id("attribution")} hint="Exactly as the licence asks. Left empty, one is built from the name, author, licence and source.">
          <Input id={id("attribution")} {...text("attribution", 300)} />
        </Field>
      )}
      {!compact && (
        <Field label="Licence notes" htmlFor={id("notes")}>
          <Textarea id={id("notes")} rows={2} {...text("notes", 500)} />
        </Field>
      )}
    </div>
  );
}
