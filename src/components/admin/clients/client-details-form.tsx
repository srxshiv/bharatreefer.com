"use client";

import { useId } from "react";
import { saveClientDetails, saveClientNotes } from "@/features/clients/actions";
import { CLIENT_NOTES_MAX } from "@/features/clients/schema";
import { cn } from "@/lib/cn";
import { ActionForm } from "../action-form";
import { input } from "../ui";
import { ClientDetailFields, type ClientDetailValues } from "./client-detail-fields";

/** The company and contact details of a client, on its own page. */
export function ClientDetailsForm({ clientId, defaults }: { clientId: string; defaults: ClientDetailValues }) {
  const id = useId();
  return (
    <ActionForm action={saveClientDetails.bind(null, clientId)} submitLabel="Save details">
      <ClientDetailFields id={id} defaults={defaults} />
    </ActionForm>
  );
}

/** The team's own notes about a client. The portal never shows them. */
export function ClientNotesForm({ clientId, notes }: { clientId: string; notes: string }) {
  const id = useId();
  return (
    <ActionForm action={saveClientNotes.bind(null, clientId)} submitLabel="Save notes">
      <label htmlFor={`${id}-notes`} className="sr-only">
        Internal notes
      </label>
      <textarea
        id={`${id}-notes`}
        name="notes"
        rows={5}
        maxLength={CLIENT_NOTES_MAX}
        defaultValue={notes}
        placeholder="Payment terms, who to call, loading hours…"
        className={cn(input, "h-auto py-2.5")}
      />
    </ActionForm>
  );
}
