import type { MaterialId } from "@/config/materials";
import type { LoadTypeId, TruckAllocation, TruckPlan } from "@/lib/truck-plan";
import type { QuoteFieldErrors, QuoteRequestInput } from "./schema";

/** What the customer sees on the confirmation screen. */
export type QuoteConfirmation = {
  reference: string;
  originCity: string;
  originState: string;
  destinationCity: string;
  destinationState: string;
  material: MaterialId;
  /** Always a weight: the forms that show this screen (website, portal) never book dedicated trucks. */
  quantityKg: number;
  loadType: LoadTypeId;
  trucks: TruckAllocation[];
  /** "YYYY-MM-DD", or null when not given. */
  pickupDate: string | null;
  /** "YYYY-MM-DD", or null when not given. */
  deliveryDate: string | null;
  contactName: string;
  /** E.164 */
  phone: string;
};

export type QuoteFormState =
  | { status: "idle" }
  | { status: "error"; message?: string; fieldErrors?: QuoteFieldErrors }
  | { status: "success"; confirmation: QuoteConfirmation };

export const INITIAL_QUOTE_FORM_STATE: QuoteFormState = { status: "idle" };

/** The confirmation screen for a request that has just been stored. */
export function quoteConfirmation(reference: string, input: QuoteRequestInput, plan: TruckPlan): QuoteConfirmation {
  return {
    reference,
    originCity: input.originCity,
    originState: input.originState,
    destinationCity: input.destinationCity,
    destinationState: input.destinationState,
    material: input.material,
    quantityKg: input.quantityKg,
    loadType: plan.loadType,
    trucks: plan.trucks,
    pickupDate: input.pickupDate ?? null,
    deliveryDate: input.deliveryDate ?? null,
    contactName: input.contactName,
    phone: input.phone,
  };
}
