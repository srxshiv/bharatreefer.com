"use client";

import { useState } from "react";
import { ChevronDown, CircleAlert, Plus } from "lucide-react";
import { BAND_STYLES } from "@/components/band-styles";
import { MATERIAL_IDS, type MaterialId, type TemperatureBandInfo } from "@/config/materials";
import { REGION_NAMES, citiesIn } from "@/data/india-locations";
import { MAX_LOAD_DESCRIPTION, type QuoteField, type QuoteFieldErrors, type QuoteFormValues } from "@/features/quotes/schema";
import { cn } from "@/lib/cn";
import { dateInIndia } from "@/lib/dates";
import { fieldArea, fieldInput, fieldLabel, fieldSelect } from "./ui";

/** Props every input needs to be labelled, controlled and described by its error. */
export type ControlProps = {
  id: string;
  name: QuoteField;
  value: string;
  "aria-invalid": true | undefined;
  "aria-describedby": string | undefined;
};

export type QuoteFieldsProps = {
  id: string;
  values: QuoteFormValues;
  errors: QuoteFieldErrors;
  control: (field: QuoteField) => ControlProps;
  setField: (field: QuoteField, value: string) => void;
  setRegion: (stateField: QuoteField, cityField: QuoteField, region: string) => void;
  bands: Record<MaterialId, TemperatureBandInfo>;
  /** Label of the name field. The panel asks for the customer's name instead of "your" name. */
  nameLabel?: string;
  /**
   * Which dates the form asks for. The website and the client portal ask for both (the
   * default); the desk asks for the delivery date only.
   */
  dates?: "both" | "delivery";
  /**
   * A dedicated booking, which only the desk makes: whole trucks, so the weight gives way to a
   * few words about the load (`loadDescription`).
   */
  dedicated?: boolean;
  /** Whether the promo code is asked for. The client portal leaves it out. */
  promoCode?: boolean;
};

/**
 * The message a screen reader gets for an invalid field. Sighted users see the red border
 * and a short summary above the send button.
 */
export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="sr-only">
      {message}
    </p>
  );
}

/** Field names for the error summary. */
const FIELD_NAMES: Record<QuoteField, string> = {
  originState: "Loading state",
  originCity: "Loading city",
  destinationState: "Unloading state",
  destinationCity: "Unloading city",
  pickupDate: "Pickup date",
  deliveryDate: "Delivery date",
  material: "Temperature",
  quantityKg: "Weight",
  loadDescription: "Load details",
  notes: "Notes",
  contactName: "Name",
  companyName: "Company",
  phone: "Mobile number",
  email: "Email",
  promoCode: "Promo code",
};

/** "Enter a 10-digit Indian mobile number" -> "enter a 10-digit Indian mobile number" */
function sentenceCase(message: string): string {
  return message.charAt(0).toLowerCase() + message.slice(1);
}

/**
 * One field's problem as a sentence: "Mobile number: enter a 10-digit Indian mobile number."
 * A message that already starts with its field's name ("Delivery date cannot be before the
 * pickup date") is not given the name a second time.
 */
function describeError(field: QuoteField, message: string): string {
  const name = FIELD_NAMES[field];
  return message.toLowerCase().startsWith(name.toLowerCase()) ? `${message}.` : `${name}: ${sentenceCase(message)}.`;
}

function ErrorSummary({ errors }: { errors: QuoteFieldErrors }) {
  const entries = (Object.keys(errors) as QuoteField[]).filter((field) => errors[field]);
  const required = entries.filter((field) => /^(Select|Enter (the|your)|Choose)/.test(errors[field] ?? ""));
  const specific = entries.filter((field) => !required.includes(field));

  // Missing fields are obvious from their red borders; spell out only the ones typed wrongly.
  const lines = [
    ...(required.length > 0
      ? [required.length === 1 ? describeError(required[0], errors[required[0]] ?? "") : `Fill in the ${required.length} highlighted fields.`]
      : []),
    ...specific.map((field) => describeError(field, errors[field] ?? "")),
  ].slice(0, 2);

  return (
    <div role="alert" className="flex items-start gap-1.5 text-xs leading-5 text-danger">
      <CircleAlert aria-hidden="true" className="mt-[3px] size-3.5 shrink-0" />
      <p>{lines.join(" ")}</p>
    </div>
  );
}

function Optional() {
  return <span className="font-normal text-ink-400"> (optional)</span>;
}

/** A state picker over a city box, labelled as one place. */
function Place({
  legend,
  stateField,
  cityField,
  id,
  values,
  errors,
  control,
  setField,
  setRegion,
}: QuoteFieldsProps & { legend: string; stateField: QuoteField; cityField: QuoteField }) {
  return (
    <div role="group" aria-labelledby={`${id}-${stateField}-legend`}>
      <p id={`${id}-${stateField}-legend`} className={fieldLabel}>
        {legend}
      </p>
      <div className="relative mt-1.5">
        <select
          {...control(stateField)}
          aria-label={`${legend}: state`}
          onChange={(event) => setRegion(stateField, cityField, event.target.value)}
          className={cn(fieldSelect, !values[stateField] && "text-ink-400")}
        >
          <option value="">State</option>
          {REGION_NAMES.map((region) => (
            <option key={region} value={region}>
              {region}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-400"
        />
      </div>
      <input
        {...control(cityField)}
        aria-label={`${legend}: city or town`}
        type="text"
        list={`${id}-${cityField}-options`}
        autoComplete="off"
        placeholder="City or town"
        maxLength={80}
        onChange={(event) => setField(cityField, event.target.value)}
        className={cn(fieldInput, "mt-2")}
      />
      <datalist id={`${id}-${cityField}-options`}>
        {citiesIn(values[stateField]).map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <FieldError id={`${id}-${stateField}-error`} message={errors[stateField]} />
      <FieldError id={`${id}-${cityField}-error`} message={errors[cityField]} />
    </div>
  );
}

/**
 * An optional calendar day. The label names it in full and "Optional" sits at its right, as on
 * the notes button: three of these fields share one row of the card on a laptop, where
 * "Delivery date (optional)" would not fit on a line, and the card's height must not change.
 */
function DateField({
  field,
  label,
  notBefore,
  id,
  errors,
  control,
  setField,
}: Pick<QuoteFieldsProps, "id" | "errors" | "control" | "setField"> & {
  field: "pickupDate" | "deliveryDate";
  label: string;
  /** "YYYY-MM-DD": the earliest day the calendar offers, when that is later than today. */
  notBefore?: string;
}) {
  return (
    <div className="min-w-0">
      <label
        htmlFor={`${id}-${field}`}
        className="flex items-baseline justify-between gap-1 text-sm font-medium whitespace-nowrap text-ink-900"
      >
        {/* The space is for screen readers, which read the label as "Pickup date Optional". */}
        {label}{" "}
        <span className="text-[0.6875rem] font-normal text-ink-400">Optional</span>
      </label>
      <input
        {...control(field)}
        type="date"
        // Set after mount so the server-rendered HTML does not depend on today's date.
        ref={(element) => {
          if (!element) return;
          const today = dateInIndia();
          element.min = notBefore && notBefore > today ? notBefore : today;
        }}
        onChange={(event) => setField(field, event.target.value)}
        // Chrome keeps 24px clear before its calendar button. Three across in the card, a
        // field is about 150px wide and that gap would push the year out of sight.
        className={cn(fieldInput, "date-field mt-1.5 min-w-0 font-mono lg:px-2.5 [&::-webkit-calendar-picker-indicator]:ms-0.5")}
      />
      <FieldError id={`${id}-${field}-error`} message={errors[field]} />
    </div>
  );
}

/** Every field of the quote form, laid out to fit the card on a laptop screen without scrolling. */
export function QuoteFields(props: QuoteFieldsProps) {
  const {
    id,
    values,
    errors,
    control,
    setField,
    bands,
    nameLabel = "Your name",
    dates = "both",
    dedicated = false,
    promoCode = true,
  } = props;
  const [notesOpen, setNotesOpen] = useState(false);
  const showNotes = notesOpen || values.notes !== "" || Boolean(errors.notes);
  const hasErrors = Object.values(errors).some(Boolean);
  const bothDates = dates === "both";

  return (
    <div className="space-y-5 short:space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-3">
        <Place {...props} legend="Loading from" stateField="originState" cityField="originCity" />
        <Place {...props} legend="Unloading at" stateField="destinationState" cityField="destinationCity" />
      </div>

      <div className="space-y-3">
        <div role="radiogroup" aria-labelledby={`${id}-material-legend`}>
          <p id={`${id}-material-legend`} className={fieldLabel}>
            Temperature
          </p>
          <div className="mt-1.5 grid grid-cols-3 gap-2">
            {MATERIAL_IDS.map((bandId) => {
              const band = bands[bandId];
              const selected = values.material === bandId;
              return (
                <label
                  key={bandId}
                  className={cn(
                    "flex h-11 cursor-pointer flex-col items-center justify-center rounded-lg border px-1.5 text-center transition-colors lg:h-10 short:h-9",
                    "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ice-500",
                    selected
                      ? cn(BAND_STYLES[bandId].selected, "text-ink-950")
                      : "border-frost-300 bg-surface text-ink-700 hover:border-frost-400",
                  )}
                >
                  <input
                    type="radio"
                    name="material"
                    value={bandId}
                    checked={selected}
                    onChange={() => setField("material", bandId)}
                    className="sr-only"
                  />
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", BAND_STYLES[bandId].fill)} />
                    {band.label}
                  </span>
                  <span className={cn("font-mono text-[0.625rem] leading-3 short:hidden", selected ? BAND_STYLES[bandId].text : "text-ink-400")}>
                    {band.range}
                  </span>
                </label>
              );
            })}
          </div>
          <FieldError id={`${id}-material-error`} message={errors.material} />
        </div>

        {/*
          The load and the dates share one row, so two dates take no more of the card's height
          than one did: three across from 640px up, and on a phone the load on its own line
          with the dates under it. With the delivery date alone (the desk) the row is two
          across, as it was. min-w-0 on every cell: iOS gives a date field a minimum width
          wider than half a phone.
        */}
        <div
          className={cn(
            "grid grid-cols-1 gap-3",
            bothDates
              ? "min-[22.5rem]:grid-cols-2 sm:grid-cols-3"
              : dedicated
                ? "sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]"
                : "min-[22.5rem]:grid-cols-2",
          )}
        >
          <div className={cn("min-w-0", bothDates && "min-[22.5rem]:col-span-2 sm:col-span-1")}>
            {dedicated ? (
              <>
                <label htmlFor={`${id}-loadDescription`} className={fieldLabel}>
                  Load details
                  <Optional />
                </label>
                <input
                  {...control("loadDescription")}
                  type="text"
                  autoComplete="off"
                  placeholder="e.g. 32 ft container, 14 pallets"
                  maxLength={MAX_LOAD_DESCRIPTION}
                  onChange={(event) => setField("loadDescription", event.target.value)}
                  className={cn(fieldInput, "mt-1.5")}
                />
                <FieldError id={`${id}-loadDescription-error`} message={errors.loadDescription} />
              </>
            ) : (
              <>
                <label htmlFor={`${id}-quantityKg`} className={fieldLabel}>
                  Weight
                </label>
                <div className="relative mt-1.5">
                  <input
                    {...control("quantityKg")}
                    aria-describedby={errors.quantityKg ? `${id}-quantityKg-error` : undefined}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="e.g. 4,000"
                    maxLength={9}
                    onChange={(event) => setField("quantityKg", event.target.value)}
                    className={cn(fieldInput, "pr-10 font-mono")}
                  />
                  <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center font-mono text-sm text-ink-400">
                    kg
                  </span>
                </div>
                <FieldError id={`${id}-quantityKg-error`} message={errors.quantityKg} />
              </>
            )}
          </div>
          {bothDates ? <DateField {...props} field="pickupDate" label="Pickup date" /> : null}
          {/* The calendar does not offer a delivery day before the pickup day already chosen. */}
          <DateField {...props} field="deliveryDate" label="Delivery date" notBefore={bothDates ? values.pickupDate : undefined} />
        </div>
      </div>

      <div>
        <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-3 short:gap-y-3">
          <div>
            <label htmlFor={`${id}-contactName`} className={fieldLabel}>
              {nameLabel}
            </label>
            <input
              {...control("contactName")}
              type="text"
              autoComplete="name"
              maxLength={80}
              onChange={(event) => setField("contactName", event.target.value)}
              className={cn(fieldInput, "mt-1.5")}
            />
            <FieldError id={`${id}-contactName-error`} message={errors.contactName} />
          </div>
          <div>
            <label htmlFor={`${id}-companyName`} className={fieldLabel}>
              Company or business
              <Optional />
            </label>
            <input
              {...control("companyName")}
              type="text"
              autoComplete="organization"
              maxLength={100}
              onChange={(event) => setField("companyName", event.target.value)}
              className={cn(fieldInput, "mt-1.5")}
            />
            <FieldError id={`${id}-companyName-error`} message={errors.companyName} />
          </div>
          <div>
            <label htmlFor={`${id}-phone`} className={fieldLabel}>
              Mobile number
            </label>
            <input
              {...control("phone")}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="98765 43210"
              maxLength={20}
              onChange={(event) => setField("phone", event.target.value)}
              className={cn(fieldInput, "mt-1.5 font-mono")}
            />
            <FieldError id={`${id}-phone-error`} message={errors.phone} />
          </div>
          <div>
            <label htmlFor={`${id}-email`} className={fieldLabel}>
              Email
            </label>
            <input
              {...control("email")}
              type="email"
              inputMode="email"
              autoComplete="email"
              maxLength={254}
              onChange={(event) => setField("email", event.target.value)}
              className={cn(fieldInput, "mt-1.5")}
            />
            <FieldError id={`${id}-email-error`} message={errors.email} />
          </div>
        </div>

        {/* Notes, opened when asked for, beside the promo code (below it on phones). */}
        <div className={cn("mt-3 grid gap-3 sm:items-start short:mt-2", promoCode && "sm:grid-cols-[minmax(0,1fr)_8.5rem]")}>
          <div className="min-w-0">
            {showNotes ? (
              <>
                <label htmlFor={`${id}-notes`} className={cn(fieldLabel, "short:sr-only")}>
                  Notes
                  <Optional />
                </label>
                <textarea
                  {...control("notes")}
                  rows={3}
                  maxLength={1000}
                  placeholder="What the cargo is, packaging, loading hours"
                  onChange={(event) => setField("notes", event.target.value)}
                  className={cn(fieldArea, "mt-1.5 min-h-24 short:mt-0 short:h-9 short:min-h-0 short:resize-none short:py-2 short:leading-5")}
                />
                <FieldError id={`${id}-notes-error`} message={errors.notes} />
              </>
            ) : (
              <button
                type="button"
                onClick={() => setNotesOpen(true)}
                className="flex h-11 w-full items-center gap-2 rounded-lg border border-dashed border-frost-400 px-3 text-left text-sm font-medium text-ink-700 transition-colors hover:border-ice-500 hover:bg-ice-50 hover:text-ice-700 lg:h-10 short:h-9"
              >
                <Plus aria-hidden="true" className="size-4 shrink-0 text-ice-600" />
                <span className="min-w-0 truncate">Add a note about the cargo</span>
                <span className="ml-auto shrink-0 text-xs font-normal text-ink-400">Optional</span>
              </button>
            )}
          </div>

          {/* Lines up with the notes box rather than its label once the notes are open. */}
          {promoCode ? (
            <div className={cn("min-w-0", showNotes && "sm:pt-[1.625rem] short:pt-0")}>
              <label htmlFor={`${id}-promoCode`} className="sr-only">
                Promo code (optional)
              </label>
              <input
                {...control("promoCode")}
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="Promo code"
                maxLength={8}
                onChange={(event) => setField("promoCode", event.target.value)}
                className={cn(fieldInput, "font-mono uppercase placeholder:font-sans placeholder:normal-case")}
              />
              <FieldError id={`${id}-promoCode-error`} message={errors.promoCode} />
            </div>
          ) : null}
        </div>
      </div>

      {hasErrors ? (
        <div aria-live="polite" className="rounded-lg bg-danger-soft px-3 py-2">
          <ErrorSummary errors={errors} />
        </div>
      ) : null}
    </div>
  );
}
