"use client";

import { useEffect, useId, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import { ArrowRight, CircleAlert, CircleCheck, LoaderCircle, Plus } from "lucide-react";
import { IntentLink } from "@/components/admin/intent-link";
import { card, primaryButton, secondaryButton } from "@/components/admin/ui";
import { QuoteFields, type ControlProps } from "@/components/console/quote-fields";
import type { FleetConfig } from "@/config/fleet";
import type { MaterialId, TemperatureBandInfo } from "@/config/materials";
import { citiesIn } from "@/data/india-locations";
import { CLIENT_LOGIN_PATH, clientRequestPath } from "@/features/clients/cookie";
import { submitPortalRequest, type PortalRequestState } from "@/features/portal/actions";
import {
  EMPTY_QUOTE_FORM,
  QUOTE_FIELDS,
  createQuoteRequestSchema,
  toFieldErrors,
  type QuoteField,
  type QuoteFieldErrors,
  type QuoteFormValues,
} from "@/features/quotes/schema";
import { cn } from "@/lib/cn";
import { formatIsoDate } from "@/lib/dates";
import { formatKg } from "@/lib/format";

const IDLE: PortalRequestState = { status: "idle" };

type SentState = Extract<PortalRequestState, { status: "success" }>;

/** "a@x.in", "a@x.in and b@x.in", "a@x.in, b@x.in and c@x.in" */
function listOf(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** What the client sees once the request is stored: its reference, what was sent, and where to follow it. */
function Sent({
  result,
  bands,
  responseTime,
  onAnother,
}: {
  result: SentState;
  bands: Record<MaterialId, TemperatureBandInfo>;
  responseTime: string;
  onAnother: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { confirmation } = result;
  const band = bands[confirmation.material];

  // The form just disappeared; move focus so keyboard and screen-reader users land on the result.
  useEffect(() => {
    heading.current?.focus();
  }, []);

  const rows = [
    { label: "From", value: `${confirmation.originCity}, ${confirmation.originState}` },
    { label: "To", value: `${confirmation.destinationCity}, ${confirmation.destinationState}` },
    { label: "Cargo", value: `${band.label}, ${band.range}` },
    { label: "Weight", value: formatKg(confirmation.quantityKg) },
    ...(confirmation.pickupDate ? [{ label: "Pickup", value: formatIsoDate(confirmation.pickupDate) }] : []),
    ...(confirmation.deliveryDate ? [{ label: "Delivery", value: formatIsoDate(confirmation.deliveryDate) }] : []),
  ];

  return (
    <section className={cn(card, "p-5 sm:p-7")}>
      <h2
        ref={heading}
        tabIndex={-1}
        className="flex items-center gap-2 text-xl/tight font-semibold tracking-tight text-ink-950 focus:outline-none"
      >
        <CircleCheck aria-hidden="true" className="size-6 shrink-0 text-success" strokeWidth={1.75} />
        {result.repeat ? "Already with us." : "Request sent."}
      </h2>
      <p className="mt-2 text-sm leading-6 text-ink-500">
        {result.repeat
          ? "This request reached us a moment ago, so it was not stored a second time."
          : `Our desk has it and will come back to you within ${responseTime} with a quote.`}{" "}
        {result.emails.length > 0 ? (
          <>
            A confirmation is on its way to <span className="break-all text-ink-700">{listOf(result.emails)}</span>.
          </>
        ) : null}
      </p>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-navy-900 px-4 py-3 text-white">
        <div>
          <p className="caption text-white/70">Reference</p>
          <p className="mt-1 font-mono text-xl tracking-wider">{confirmation.reference}</p>
        </div>
        <p className="max-w-48 text-xs leading-4 text-white/75">Quote it if you call or message us about this load.</p>
      </div>

      <dl className="mt-4 divide-y divide-frost-200 rounded-xl border border-frost-200 px-4">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-6 py-2 text-sm">
            <dt className="text-ink-500">{row.label}</dt>
            <dd className="text-right font-medium text-ink-950">{row.value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <IntentLink href={clientRequestPath(result.id)} className={primaryButton}>
          Follow this request
          <ArrowRight aria-hidden="true" className="size-4" />
        </IntentLink>
        <button type="button" onClick={onAnother} className={secondaryButton}>
          <Plus aria-hidden="true" className="size-4" />
          Send another
        </button>
      </div>
    </section>
  );
}

/**
 * The portal's "New request" form: the website's quote form with the client's own details
 * already filled in. Submits by hand, like the website's, so the fields keep what was typed
 * when the server finds a problem, or when the session has run out and the client has to sign
 * in again before sending.
 */
export function PortalRequestForm({
  fleet,
  bands,
  contact,
  callUs,
  responseTime,
}: {
  fleet: FleetConfig;
  bands: Record<MaterialId, TemperatureBandInfo>;
  /** The account's own details, filled in to start with and still editable. */
  contact: Pick<QuoteFormValues, "contactName" | "companyName" | "phone" | "email">;
  /** The desk's number as shown, for when the request cannot be sent. */
  callUs: string;
  responseTime: string;
}) {
  const id = useId();
  const blank: QuoteFormValues = { ...EMPTY_QUOTE_FORM, ...contact };
  const [values, setValues] = useState<QuoteFormValues>(blank);
  const [errors, setErrors] = useState<QuoteFieldErrors>({});
  const [result, setResult] = useState<PortalRequestState>(IDLE);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  // Never dedicated: only our desk books those.
  const schema = useMemo(() => createQuoteRequestSchema(fleet), [fleet]);

  function setField(field: QuoteField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    if (errors[field]) {
      setErrors((current) => {
        const next = { ...current };
        delete next[field];
        return next;
      });
    }
  }

  /** Changing the state drops a city that was picked from the previous state's list. */
  function setRegion(stateField: QuoteField, cityField: QuoteField, region: string) {
    const city = values[cityField];
    const stale = citiesIn(values[stateField]).includes(city) && !citiesIn(region).includes(city);
    setField(stateField, region);
    if (stale) setField(cityField, "");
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

  /** Shows the errors and moves focus to the first field that has one. */
  function showErrors(fieldErrors: QuoteFieldErrors) {
    setErrors(fieldErrors);
    const first = QUOTE_FIELDS.find((field) => fieldErrors[field]);
    if (!first) return;
    requestAnimationFrame(() => {
      const element = formRef.current?.elements.namedItem(first);
      const target = element instanceof RadioNodeList ? element.item(0) : element;
      if (target instanceof HTMLElement) {
        target.focus();
        target.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // A second click while the first is on its way sends nothing.
    if (pending) return;

    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      setResult(IDLE);
      showErrors(toFieldErrors(parsed.error));
      return;
    }

    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      let next: PortalRequestState;
      try {
        next = await submitPortalRequest(formData);
      } catch {
        next = {
          status: "error",
          message: `We could not reach the server. Check your connection and try again, or call us on ${callUs}.`,
        };
      }
      setResult(next);
      if (next.status === "error" && next.fieldErrors) showErrors(next.fieldErrors);
    });
  }

  function reset() {
    setValues(blank);
    setErrors({});
    setResult(IDLE);
  }

  if (result.status === "success") {
    return <Sent result={result} bands={bands} responseTime={responseTime} onAnother={reset} />;
  }

  return (
    <form ref={formRef} noValidate onSubmit={handleSubmit} className={cn(card, "p-5 sm:p-7")}>
      <QuoteFields
        id={id}
        values={values}
        errors={errors}
        control={control}
        setField={setField}
        setRegion={setRegion}
        bands={bands}
        nameLabel="Contact for this load"
        dates="both"
        promoCode={false}
      />

      {result.status === "error" && result.message ? (
        <div role="alert" className="mt-5 flex items-start gap-2.5 rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-3 text-sm text-danger">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p className="min-w-0">
            {result.message}
            {result.signedOut ? (
              <>
                {" "}
                <a href={CLIENT_LOGIN_PATH} target="_blank" rel="noopener" className="font-semibold underline underline-offset-4">
                  Sign in again in a new tab
                </a>
                , then come back here and send it: what you typed is still here.
              </>
            ) : null}
          </p>
        </div>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-frost-200 pt-5">
        <button type="submit" disabled={pending} aria-busy={pending} className={cn(primaryButton, "w-full sm:w-auto sm:min-w-44")}>
          {pending ? (
            <>
              <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
              Sending
            </>
          ) : (
            <>
              Send request
              <ArrowRight aria-hidden="true" className="size-4" />
            </>
          )}
        </button>
        <p className="text-sm text-ink-500">No price is committed until you agree our quote.</p>
      </div>
    </form>
  );
}
