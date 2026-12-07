"use client";

import { useId, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck, Info, Plus, Truck } from "lucide-react";
import { QuoteFields, type ControlProps } from "@/components/console/quote-fields";
import type { FleetConfig } from "@/config/fleet";
import type { MaterialId, TemperatureBandInfo } from "@/config/materials";
import { citiesIn } from "@/data/india-locations";
import type { ClientOption } from "@/features/clients/types";
import { createRequestForCustomer, type NewRequestFieldErrors, type NewRequestState } from "@/features/quotes/admin-actions";
import { syncDateOrderError } from "@/features/quotes/form-dates";
import {
  CHOOSE_CLIENT_FIRST,
  DEDICATED_FIELD,
  EMAIL_CUSTOMER_FIELD,
  EMPTY_QUOTE_FORM,
  QUOTE_FIELDS,
  createQuoteRequestSchema,
  toFieldErrors,
  type QuoteField,
  type QuoteFieldErrors,
  type QuoteFormValues,
} from "@/features/quotes/schema";
import { cn } from "@/lib/cn";
import { PendingButton } from "../form-parts";
import { IntentLink } from "../intent-link";
import { Switch } from "../switch";
import { card, label, primaryButton, secondaryButton } from "../ui";
import { CLIENT_FILLED_FIELDS, clientWithEmail, fillFromClient, type ClientFill } from "./client-fill";
import { ClientPicker } from "./client-picker";

const IDLE: NewRequestState = { status: "idle" };

/** "a@x.in", "a@x.in and b@x.in", "a@x.in, b@x.in and c@x.in". */
function listAddresses(addresses: string[]): string {
  if (addresses.length <= 1) return addresses.join("");
  return `${addresses.slice(0, -1).join(", ")} and ${addresses[addresses.length - 1]}`;
}

/**
 * The website's quote form, for a team member entering a request on a customer's behalf.
 * Submits by hand, like the public form, so the fields keep what was typed when the server
 * finds a problem.
 *
 * Two things the website's form does not have. The request can be filed under a registered
 * client, chosen at the top: their details fill the contact fields, they see it in their
 * portal and every address of theirs gets its emails. And for such a client it can be a
 * dedicated booking: a whole truck, so a few words about the load replace the weight, and it
 * is booked the moment it is created.
 */
export function NewRequestForm({
  fleet,
  bands,
  promoCode,
  clients,
  initialClientId = null,
  clientUnavailable = false,
  isAdmin,
}: {
  fleet: FleetConfig;
  bands: Record<MaterialId, TemperatureBandInfo>;
  /** The team member's own code, filled in to start with: they brought the customer. */
  promoCode: string;
  /** Every client a request can be entered for, by company name. */
  clients: ClientOption[];
  /** The client to start with, from a "New request for this client" link. */
  initialClientId?: string | null;
  /** The link named a client that is gone or switched off, so none is chosen. */
  clientUnavailable?: boolean;
  /** Admins place loads on trucks themselves; staff ask for a truck. Words the button after a booking. */
  isAdmin: boolean;
}) {
  const id = useId();
  const clientInputId = `${id}-client`;

  /** The form as it opens: empty but for the promo code and, from a client's page, that client. */
  function startingState(): { values: QuoteFormValues; filled: ClientFill; clientId: string } {
    const blank = { ...EMPTY_QUOTE_FORM, promoCode };
    const client = clients.find((option) => option.id === initialClientId) ?? null;
    return { ...fillFromClient(blank, {}, client), clientId: client?.id ?? "" };
  }

  const [start] = useState(startingState);
  const [values, setValues] = useState<QuoteFormValues>(start.values);
  // What the chosen client filled in, to tell it from what the team member typed.
  const [filled, setFilled] = useState<ClientFill>(start.filled);
  const [clientId, setClientId] = useState(start.clientId);
  const [dedicatedOn, setDedicatedOn] = useState(false);
  const [errors, setErrors] = useState<QuoteFieldErrors>({});
  const [clientError, setClientError] = useState<string>();
  const [emailCustomer, setEmailCustomer] = useState(true);
  const [result, setResult] = useState<NewRequestState>(IDLE);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  // A client switched off while the form was open drops out of the list, and with it the
  // choice: a dedicated booking is only ever made for a client that can be chosen.
  const client = clients.find((option) => option.id === clientId) ?? null;
  const dedicated = dedicatedOn && client !== null;
  // Nobody chosen, but the email typed is a client's: saving files the request under them.
  const emailOwner = client ? null : clientWithEmail(clients, values.email);

  const schema = useMemo(() => createQuoteRequestSchema(fleet, { dedicated }), [fleet, dedicated]);

  function setField(field: QuoteField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    // The desk asks for the delivery date only, but the rule about the two dates is kept in
    // step all the same, in case this form ever shows both.
    const isDate = field === "pickupDate" || field === "deliveryDate";
    if (!errors[field] && !isDate) return;
    const dates = { pickupDate: values.pickupDate, deliveryDate: values.deliveryDate, ...(isDate ? { [field]: value } : {}) };
    setErrors((current) => {
      const next = { ...current };
      delete next[field];
      return isDate ? syncDateOrderError(next, dates) : next;
    });
  }

  /** Changing the state drops a city that was picked from the previous state's list. */
  function setRegion(stateField: QuoteField, cityField: QuoteField, region: string) {
    const city = values[cityField];
    const stale = citiesIn(values[stateField]).includes(city) && !citiesIn(region).includes(city);
    setField(stateField, region);
    if (stale) setField(cityField, "");
  }

  /**
   * Files the request under a client, or under nobody. The client's details go into the
   * contact fields that are empty or still hold the previous client's; clearing the client
   * takes them out again and switches Dedicated off, which needs a client.
   */
  function chooseClient(next: ClientOption | null) {
    const contact = fillFromClient(values, filled, next);
    setValues(contact.values);
    setFilled(contact.filled);
    setClientId(next?.id ?? "");
    setClientError(undefined);
    if (!next) setDedicatedOn(false);
    // A field that has just been filled in no longer has the problem it was marked with.
    setErrors((current) => {
      const changed = CLIENT_FILLED_FIELDS.filter((field) => current[field] && contact.values[field] !== values[field]);
      if (changed.length === 0) return current;
      const remaining = { ...current };
      for (const field of changed) delete remaining[field];
      return remaining;
    });
  }

  function toggleDedicated() {
    // Needs a client: the hint beside the switch says so.
    if (!client) return;
    setDedicatedOn(!dedicatedOn);
    // The weight and the load details swap places; a mark on the one that left means nothing now.
    setErrors((current) => {
      if (!current.quantityKg && !current.loadDescription) return current;
      const remaining = { ...current };
      delete remaining.quantityKg;
      delete remaining.loadDescription;
      return remaining;
    });
  }

  function control(field: QuoteField): ControlProps {
    return {
      id: `${id}-${field}`,
      name: field,
      value: values[field],
      "aria-invalid": errors[field] ? true : undefined,
      "aria-describedby": errors[field] ? `${id}-${field}-error` : undefined,
    };
  }

  /** Shows the errors and moves focus to the first field that has one, the client picker before the rest. */
  function showErrors({ clientId: clientMessage, ...fieldErrors }: NewRequestFieldErrors) {
    setErrors(fieldErrors);
    setClientError(clientMessage);
    const first = QUOTE_FIELDS.find((field) => fieldErrors[field]);
    if (!clientMessage && !first) return;
    requestAnimationFrame(() => {
      const element = clientMessage ? document.getElementById(clientInputId) : first ? formRef.current?.elements.namedItem(first) : null;
      if (element instanceof HTMLElement) {
        element.focus();
        element.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      setResult(IDLE);
      showErrors(toFieldErrors(parsed.error));
      return;
    }

    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      let next: NewRequestState;
      try {
        next = await createRequestForCustomer(formData);
      } catch {
        next = { status: "error", message: "Could not save. Check your connection and try again." };
      }
      setResult(next);
      if (next.status === "error" && next.fieldErrors) showErrors(next.fieldErrors);
    });
  }

  function reset() {
    // Back to how the form opened: from a client's page, another request for that client.
    const again = startingState();
    setValues(again.values);
    setFilled(again.filled);
    setClientId(again.clientId);
    setDedicatedOn(false);
    setErrors({});
    setClientError(undefined);
    setEmailCustomer(true);
    setResult(IDLE);
  }

  if (result.status === "success") {
    // Filed under a client nobody chose: the address on the request is one of theirs.
    const filedByEmail = result.clientCompany !== null && client === null;
    return (
      <div className={cn(card, "p-6")}>
        <p role="status" className="flex items-center gap-2 text-sm font-semibold text-success">
          <CircleCheck aria-hidden="true" className="size-4" />
          {result.dedicated ? "Booked" : "Request created"}
        </p>
        <p className="mt-3 font-mono text-2xl font-semibold tracking-wide text-ink-950">{result.reference}</p>
        {result.dedicated ? (
          <p className="mt-1 text-sm text-ink-500">
            A dedicated truck for {result.clientCompany ?? result.contactName}. It is booked already (Quoted), with
            no weight or price, and is waiting for a truck on the fleet page. Your name is on it.
          </p>
        ) : (
          <p className="mt-1 text-sm text-ink-500">
            For {result.contactName}. Give them this reference if they are still on the line. The request is
            in the list as New, with your name on it.
          </p>
        )}
        {result.clientCompany ? (
          <p className="mt-2 text-sm text-ink-500">
            {filedByEmail
              ? `Filed under the client ${result.clientCompany}, because the email is one of their addresses. `
              : `Filed under the client ${result.clientCompany}. `}
            They see it in their portal.
          </p>
        ) : null}
        {result.emailTo.length > 0 ? (
          <p className="mt-2 text-sm break-words text-ink-500">
            {result.dedicated ? "The booking confirmation" : "The confirmation email"} is on its way to{" "}
            <span className="font-medium text-ink-900">{listAddresses(result.emailTo)}</span>.
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap gap-2">
          {result.dedicated ? (
            <>
              <Link href={`/desk/fleet?order=${encodeURIComponent(result.id)}`} prefetch className={primaryButton}>
                <Truck aria-hidden="true" className="size-4" />
                {isAdmin ? "Choose truck" : "Request truck"}
              </Link>
              <IntentLink href={`/desk/quotes/${result.id}`} className={secondaryButton}>
                Open request
              </IntentLink>
            </>
          ) : (
            <IntentLink href={`/desk/quotes/${result.id}`} className={primaryButton}>
              Open request
            </IntentLink>
          )}
          <button type="button" onClick={reset} className={secondaryButton}>
            <Plus aria-hidden="true" className="size-4" />
            Enter another
          </button>
        </div>
      </div>
    );
  }

  return (
    <form ref={formRef} noValidate onSubmit={handleSubmit} className={cn(card, "p-5 sm:p-6")}>
      {/* Who it is for comes first: it fills in the contact fields and decides what can be booked. */}
      <div>
        <label htmlFor={clientInputId} className={label}>
          Client
        </label>
        <div className="mt-2">
          <ClientPicker inputId={clientInputId} options={clients} value={client?.id ?? ""} onChange={chooseClient} error={clientError} />
        </div>
        {client ? (
          <p className="mt-1.5 text-xs leading-5 break-words text-ink-500">
            Filed under {client.companyName}: they see it in their portal
            {client.emails.length > 0 ? `, and its emails go to ${listAddresses(client.emails)}` : ""}. Their details
            are filled in below and can be changed for this request.
          </p>
        ) : clientUnavailable ? (
          <p className="mt-1.5 flex items-start gap-1.5 text-xs leading-5 text-ink-500">
            <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            The client this was opened for has been switched off or no longer exists, so none is chosen.
          </p>
        ) : (
          <p className="mt-1.5 text-xs leading-5 text-ink-500">
            {clients.length === 0
              ? "No clients are registered yet. An admin adds them on the Clients page."
              : "Choose a registered client to file the request under them and fill in their details. Leave it for anyone else."}
          </p>
        )}

        <div className="mt-3 flex items-start gap-3 rounded-lg border border-frost-200 bg-frost-50 px-3 py-2.5">
          {/* Read by the server action as "dedicated". Without a client it stays reachable, so
              the hint that says to choose one first is read out. */}
          <Switch
            checked={dedicated}
            onChange={toggleDedicated}
            labelledBy={`${id}-dedicated-label`}
            describedBy={`${id}-dedicated-hint`}
            disabled={!client}
            name={DEDICATED_FIELD}
            className="mt-0.5"
          />
          <div className="min-w-0">
            <p id={`${id}-dedicated-label`} className="text-sm font-medium text-ink-900">
              Dedicated
            </p>
            <p id={`${id}-dedicated-hint`} className="text-xs leading-5 text-ink-500">
              {!client
                ? `${CHOOSE_CLIENT_FIRST}.`
                : dedicated
                  ? "Booked straight away, no weight or price needed. Say what the load is instead; it then waits on the fleet page for a truck."
                  : "A whole truck for this client, booked straight away with no weight or price."}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-5 border-t border-frost-200 pt-5">
        <QuoteFields
          id={id}
          values={values}
          errors={errors}
          control={control}
          setField={setField}
          setRegion={setRegion}
          bands={bands}
          nameLabel="Customer name"
          dates="delivery"
          dedicated={dedicated}
        />
      </div>

      {emailOwner ? (
        <p role="status" className="mt-5 flex items-start gap-1.5 text-xs leading-5 text-ink-500">
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 break-words">
            The email is one of {emailOwner.companyName}&apos;s addresses, so this request will be filed under them
            and its emails will go to all their addresses.{" "}
            <button
              type="button"
              onClick={() => chooseClient(emailOwner)}
              className="font-semibold text-ice-700 underline underline-offset-4 hover:text-ink-950"
            >
              Choose {emailOwner.companyName}
            </button>
          </span>
        </p>
      ) : null}

      <label className={cn("flex items-start gap-3 rounded-lg border border-frost-200 bg-frost-50 px-3 py-2.5", emailOwner ? "mt-3" : "mt-5")}>
        {/* Read by the server action as "emailCustomer". */}
        <input
          type="checkbox"
          name={EMAIL_CUSTOMER_FIELD}
          checked={emailCustomer}
          onChange={(event) => setEmailCustomer(event.target.checked)}
          className="mt-0.5 size-4 rounded border-frost-300"
        />
        <span className="text-sm text-ink-900">
          {dedicated
            ? "Email the client the booking confirmation"
            : `Email the ${client ? "client" : "customer"} a confirmation with the reference`}
          <span className="block text-xs text-ink-500">
            {dedicated ? "It says their truck is booked, and that the truck and driver follow by email." : "The same email the website sends."}
            {client ? ` It goes to every address of ${client.companyName}, and to the email above if that is another one.` : ""}
          </span>
        </span>
      </label>

      {result.status === "error" && result.message ? (
        <p role="alert" className="mt-4 flex items-start gap-2 text-sm text-danger">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {result.message}
        </p>
      ) : null}

      <div className="mt-6 border-t border-frost-200 pt-5">
        <PendingButton pending={pending} pendingLabel={dedicated ? "Booking" : "Creating"}>
          {dedicated ? "Create booking" : "Create request"}
        </PendingButton>
      </div>
    </form>
  );
}
