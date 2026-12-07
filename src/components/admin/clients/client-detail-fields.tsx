import { REGION_NAMES } from "@/data/india-locations";
import type { ClientDetailField } from "@/features/clients/schema";
import { cn } from "@/lib/cn";
import { input, label } from "../ui";

export type ClientDetailValues = Record<ClientDetailField, string>;

export const EMPTY_CLIENT_DETAILS: ClientDetailValues = {
  companyName: "",
  contactName: "",
  phone: "",
  gstin: "",
  address: "",
  city: "",
  state: "",
};

const optional = <span className="font-normal text-ink-500"> (optional)</span>;

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1.5 text-xs font-medium text-danger">
      {message}
    </p>
  );
}

/**
 * The company and contact fields of a client, shared by the "New client" panel and the client's
 * own page. Uncontrolled: `defaults` only fill them in. `id` keeps the field ids unique (pass
 * one from `useId`), and `errors` marks the fields the server sent back.
 */
export function ClientDetailFields({
  id,
  defaults = EMPTY_CLIENT_DETAILS,
  errors = {},
  autoFocus = false,
}: {
  id: string;
  defaults?: ClientDetailValues;
  errors?: Partial<Record<ClientDetailField, string>>;
  autoFocus?: boolean;
}) {
  const invalid = (name: ClientDetailField) => ({
    "aria-invalid": errors[name] ? (true as const) : undefined,
    "aria-describedby": errors[name] ? `${id}-${name}-error` : undefined,
  });
  // A state saved before the list of states changed is still offered, so saving keeps it.
  const states = defaults.state && !REGION_NAMES.includes(defaults.state) ? [defaults.state, ...REGION_NAMES] : REGION_NAMES;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label htmlFor={`${id}-companyName`} className={label}>
          Company name
        </label>
        <input
          id={`${id}-companyName`}
          name="companyName"
          required
          minLength={2}
          maxLength={120}
          autoComplete="off"
          autoFocus={autoFocus}
          // In a side panel the field arrives with the panel, before it is on show, when
          // `autoFocus` cannot work: the panel looks for this mark once it has opened.
          data-autofocus={autoFocus ? "" : undefined}
          defaultValue={defaults.companyName}
          {...invalid("companyName")}
          className={cn(input, "mt-2 aria-invalid:border-danger")}
        />
        <FieldError id={`${id}-companyName-error`} message={errors.companyName} />
      </div>

      <div>
        <label htmlFor={`${id}-contactName`} className={label}>
          Contact person
        </label>
        <input
          id={`${id}-contactName`}
          name="contactName"
          required
          minLength={2}
          maxLength={80}
          autoComplete="off"
          defaultValue={defaults.contactName}
          {...invalid("contactName")}
          className={cn(input, "mt-2 aria-invalid:border-danger")}
        />
        <FieldError id={`${id}-contactName-error`} message={errors.contactName} />
      </div>

      <div>
        <label htmlFor={`${id}-phone`} className={label}>
          Mobile number
        </label>
        <input
          id={`${id}-phone`}
          name="phone"
          type="tel"
          inputMode="tel"
          required
          maxLength={20}
          autoComplete="off"
          placeholder="98710 94268"
          defaultValue={defaults.phone}
          {...invalid("phone")}
          className={cn(input, "mt-2 aria-invalid:border-danger")}
        />
        <FieldError id={`${id}-phone-error`} message={errors.phone} />
      </div>

      <div className="sm:col-span-2">
        <label htmlFor={`${id}-gstin`} className={label}>
          GSTIN{optional}
        </label>
        <input
          id={`${id}-gstin`}
          name="gstin"
          maxLength={20}
          autoComplete="off"
          spellCheck={false}
          placeholder="07AAACB1234C1Z5"
          defaultValue={defaults.gstin}
          {...invalid("gstin")}
          className={cn(input, "mt-2 font-mono uppercase placeholder:normal-case aria-invalid:border-danger")}
        />
        <FieldError id={`${id}-gstin-error`} message={errors.gstin} />
      </div>

      <div className="sm:col-span-2">
        <label htmlFor={`${id}-address`} className={label}>
          Address{optional}
        </label>
        <input
          id={`${id}-address`}
          name="address"
          maxLength={300}
          autoComplete="off"
          defaultValue={defaults.address}
          {...invalid("address")}
          className={cn(input, "mt-2 aria-invalid:border-danger")}
        />
        <FieldError id={`${id}-address-error`} message={errors.address} />
      </div>

      <div>
        <label htmlFor={`${id}-city`} className={label}>
          City{optional}
        </label>
        <input
          id={`${id}-city`}
          name="city"
          maxLength={80}
          autoComplete="off"
          defaultValue={defaults.city}
          {...invalid("city")}
          className={cn(input, "mt-2 aria-invalid:border-danger")}
        />
        <FieldError id={`${id}-city-error`} message={errors.city} />
      </div>

      <div>
        <label htmlFor={`${id}-state`} className={label}>
          State{optional}
        </label>
        <select
          id={`${id}-state`}
          name="state"
          defaultValue={defaults.state}
          {...invalid("state")}
          className={cn(input, "mt-2 aria-invalid:border-danger")}
        >
          <option value="">Not set</option>
          {states.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <FieldError id={`${id}-state-error`} message={errors.state} />
      </div>
    </div>
  );
}
