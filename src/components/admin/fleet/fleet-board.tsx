"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { ArrowRight, CircleAlert, CircleCheck, Plus, Send, Trash2, Truck, Wrench } from "lucide-react";
import { BAND_STYLES } from "@/components/band-styles";
import { MATERIAL_IDS, type MaterialId } from "@/config/materials";
import {
  addVehicleAction,
  approveLoadRequestAction,
  assignLoadAction,
  cancelLoadRequestAction,
  declineLoadRequestAction,
  deleteVehicleAction,
  endTripAction,
  moveLoadAction,
  requestLoadAction,
  setVehicleStatusAction,
  startTripAction,
  unassignLoadAction,
} from "@/features/fleet/actions";
import {
  applyChange,
  askableKg,
  findOrder,
  groupTrucks,
  remainingKg,
  summarise,
  type BoardChange,
  type CapacityGroup,
} from "@/features/fleet/board-state";
import { WHOLE_TRUCK, overKg } from "@/features/fleet/capacity";
import { isDueOrOverdue, shownDay } from "@/features/fleet/dates";
import { formatPlate } from "@/features/fleet/plate";
import { parseTrackingUrl } from "@/features/fleet/tracking";
import type { FleetBoard as Board, FleetLoad, FleetLoadRequest, FleetOutcome, FleetTruck, WaitingOrder } from "@/features/fleet/types";
import { cn } from "@/lib/cn";
import { formatIsoDate } from "@/lib/dates";
import { formatCapacity, formatKg } from "@/lib/format";
import { IntentLink } from "../intent-link";
import { CHOOSE_TRUCK_EVENT } from "../requests/choose-truck-button";
import { Sheet } from "../sheet";
import { DedicatedBadge } from "../status-badge";
import { card, primaryButton } from "../ui";
import { LoadRequests } from "./load-requests";
import { LoadRows } from "./load-rows";
import { NumberPlate } from "./number-plate";
import { LocationButton } from "./tracking-link";
import { TrackingSheetBody, TrackingSheetTruck, trackingSheetTitle } from "./tracking-sheet";
import { TripButton, tripSince } from "./trip-button";
import { truckDetails } from "./truck-details";
import { TruckForm } from "./truck-form";
import { TruckGraphic } from "./truck-graphic";
import { TruckPicker, placeCentred, placeNear, type PickerRequest } from "./truck-picker";
import { TruckSheetBody, TruckSheetTitle, truckSheetDescription } from "./truck-sheet";

type Toast = { id: number; outcome: FleetOutcome };
type SheetState =
  | { kind: "truck"; id: string }
  | { kind: "add"; capacityKg?: number }
  /** The tracking link, opened from Start trip (`starting`) or on its own; from the truck's sheet goes back to it. */
  | { kind: "tracking"; id: string; starting: boolean; fromTruck: boolean }
  | null;
type PickerState = {
  request: PickerRequest;
  target: { kind: "assign"; orderId: string } | { kind: "request"; orderId: string } | { kind: "move"; assignmentId: string };
} | null;

const DRAG_TYPE = "application/x-bharat-order";

export function FleetBoard({
  board,
  bandLabels,
  businessName,
  initialOrderId,
}: {
  board: Board;
  bandLabels: Record<MaterialId, string>;
  /** Signs the WhatsApp message with the tracking link. */
  businessName: string;
  /** A request to open the truck picker for straight away (from its detail page). */
  initialOrderId?: string;
}) {
  const [view, addChange] = useOptimistic(board, applyChange);
  const [, startTransition] = useTransition();
  const [sheet, setSheet] = useState<SheetState>(null);
  const [picker, setPicker] = useState<PickerState>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [dragging, setDragging] = useState(false);
  const toastCount = useRef(0);
  const openedFor = useRef<string | null>(null);

  // Admins run the fleet. Staff see it, and ask for trucks for their own requests.
  const canManage = view.canManage;
  const summary = summarise(view);
  const groups = groupTrucks(view.trucks);
  const capacities = groups.map((group) => group.capacityKg);
  const largest = Math.max(1, ...groups.map((group) => group.capacityKg));
  const sheetTruck = sheet?.kind === "truck" ? view.trucks.find((truck) => truck.id === sheet.id) : undefined;
  const trackingTruck = sheet?.kind === "tracking" ? view.trucks.find((truck) => truck.id === sheet.id) : undefined;

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.outcome.ok ? 4000 : 7000);
    return () => clearTimeout(timer);
  }, [toast]);

  // Coming from a request's page: open the picker for it once, under its queue card. A
  // dedicated booking that already has a truck is not in the queue any more, but can still be
  // given another ("Add another truck"): its picker opens in the middle of the screen.
  useEffect(() => {
    if (!initialOrderId || openedFor.current === initialOrderId) return;
    const order = findOrder(view, initialOrderId);
    if (!order) return;
    openedFor.current = initialOrderId;
    const anchor = document.querySelector<HTMLElement>(`[data-order="${CSS.escape(order.id)}"] [data-choose]`);
    anchor?.scrollIntoView({ block: "nearest" });
    openFor(order, anchor);
  });

  // "Choose truck" in a request's side panel, opened over this board, lands here.
  useEffect(() => {
    function onChoose(event: Event) {
      const order = findOrder(view, (event as CustomEvent<string>).detail);
      if (!order) return;
      const anchor = document.querySelector<HTMLElement>(`[data-order="${CSS.escape(order.id)}"] [data-choose]`);
      anchor?.scrollIntoView({ block: "nearest" });
      openFor(order, anchor);
    }
    window.addEventListener(CHOOSE_TRUCK_EVENT, onChoose);
    return () => window.removeEventListener(CHOOSE_TRUCK_EVENT, onChoose);
  });

  function notify(outcome: FleetOutcome) {
    toastCount.current += 1;
    setToast({ id: toastCount.current, outcome });
  }

  function openSheet(next: SheetState) {
    setToast(null);
    setSheet(next);
  }

  /** Back to the truck's sheet when the tracking link was opened from it. */
  function closeTracking() {
    setSheet(sheet?.kind === "tracking" && sheet.fromTruck ? { kind: "truck", id: sheet.id } : null);
  }

  /** Shows the change at once, then saves it. The page refreshes from the server afterwards. */
  function run(change: BoardChange, action: () => Promise<FleetOutcome>) {
    startTransition(async () => {
      addChange(change);
      try {
        notify(await action());
      } catch {
        notify({ ok: false, error: "Could not save. Check your connection and try again." });
      }
    });
  }

  /**
   * Trucks a dedicated booking cannot be given: the ones it is already on (it takes a truck
   * once), and for staff the ones they have already asked for.
   */
  function takenTrucks(quoteId: string, asking: boolean): Record<string, string> {
    const taken: Record<string, string> = {};
    if (asking) {
      for (const ask of view.loadRequests) {
        if (ask.status === "PENDING" && ask.quoteId === quoteId) taken[ask.truckId] = "Already asked for";
      }
    }
    for (const truck of view.trucks) {
      if (truck.loads.some((load) => load.quoteId === quoteId)) taken[truck.id] = "Already on this truck";
    }
    return taken;
  }

  /** Under the button that asked, or in the middle of the screen when nothing on the page did. */
  function near(anchor: HTMLElement | null) {
    return anchor ? placeNear(anchor) : placeCentred();
  }

  function openAssign(order: WaitingOrder, anchor: HTMLElement | null) {
    setToast(null);
    setPicker({
      target: { kind: "assign", orderId: order.id },
      request: {
        title: `Choose a truck for ${order.reference}`,
        material: order.material,
        maxKg: remainingKg(order),
        fixedKg: false,
        // A dedicated booking has no weight: it takes the whole of the truck chosen.
        ...(order.dedicated ? { wholeTruck: true, taken: takenTrucks(order.id, false) } : {}),
        position: near(anchor),
      },
    });
  }

  /** Staff ask for a truck instead of placing the load: an admin approves it. */
  function openRequest(order: WaitingOrder, anchor: HTMLElement | null) {
    setToast(null);
    const askable = askableKg(order);
    if (!order.dedicated && askable <= 0) {
      notify({ ok: false, error: `All of ${order.reference} is already waiting for approval.` });
      return;
    }
    setPicker({
      target: { kind: "request", orderId: order.id },
      request: {
        title: `Ask for a truck for ${order.reference}`,
        material: order.material,
        maxKg: askable,
        fixedKg: false,
        ...(order.dedicated ? { wholeTruck: true, taken: takenTrucks(order.id, true) } : {}),
        position: near(anchor),
      },
    });
  }

  function openFor(order: WaitingOrder, anchor: HTMLElement | null) {
    if (canManage) openAssign(order, anchor);
    else openRequest(order, anchor);
  }

  function openMove(truck: FleetTruck, load: FleetLoad, anchor: HTMLElement) {
    setToast(null);
    setPicker({
      target: { kind: "move", assignmentId: load.assignmentId },
      request: {
        title: `Move ${load.reference} off ${formatPlate(truck.plateNumber)}`,
        material: load.material,
        maxKg: load.loadKg,
        fixedKg: true,
        fromTruckId: truck.id,
        // A dedicated booking fills whichever truck it moves to, and cannot have one twice.
        ...(load.dedicated ? { wholeTruck: true, taken: takenTrucks(load.quoteId, false) } : {}),
        position: placeNear(anchor),
      },
    });
  }

  function pick(truck: FleetTruck, kg: number) {
    if (!picker) return;
    const { target, request } = picker;
    setPicker(null);
    // No weight is sent for a dedicated booking: the server reads the truck's payload itself.
    const sent = request.wholeTruck ? null : kg;
    if (target.kind === "assign") {
      run({ kind: "assign", quoteId: target.orderId, truckId: truck.id, kg }, () => assignLoadAction(target.orderId, truck.id, sent));
    } else if (target.kind === "request") {
      run({ kind: "request", quoteId: target.orderId, truckId: truck.id, kg }, () => requestLoadAction(target.orderId, truck.id, sent));
    } else {
      run({ kind: "move", assignmentId: target.assignmentId, truckId: truck.id }, () => moveLoadAction(target.assignmentId, truck.id));
    }
  }

  const decide = {
    onApprove: (request: FleetLoadRequest) =>
      run({ kind: "approve", requestId: request.id }, () => approveLoadRequestAction(request.id)),
    onDecline: (request: FleetLoadRequest) =>
      run({ kind: "drop-request", requestId: request.id }, () => declineLoadRequestAction(request.id)),
    onCancel: (request: FleetLoadRequest) =>
      run({ kind: "drop-request", requestId: request.id }, () => cancelLoadRequestAction(request.id)),
  };

  function remove(load: FleetLoad) {
    run({ kind: "unassign", assignmentId: load.assignmentId }, () => unassignLoadAction(load.assignmentId));
  }

  function dropOn(truck: FleetTruck, orderId: string) {
    const order = view.waiting.find((item) => item.id === orderId);
    if (!order) return;
    if (truck.status !== "AVAILABLE") {
      notify({ ok: false, error: truck.status === "ON_TRIP" ? "That truck is on a trip." : "That truck is in maintenance." });
      return;
    }
    if (order.dedicated) {
      // Dropping a dedicated booking gives it the whole truck.
      run({ kind: "assign", quoteId: order.id, truckId: truck.id, kg: truck.capacityKg }, () => assignLoadAction(order.id, truck.id, null));
      return;
    }
    const kg = remainingKg(order);
    run({ kind: "assign", quoteId: order.id, truckId: truck.id, kg }, () => assignLoadAction(order.id, truck.id, kg));
  }

  const actions = {
    onMove: openMove,
    onRemove: remove,
    // Starting a trip asks for the tracking link first.
    onStartTrip: (truck: FleetTruck) => openSheet({ kind: "tracking", id: truck.id, starting: true, fromTruck: false }),
    onTrack: (truck: FleetTruck) => openSheet({ kind: "tracking", id: truck.id, starting: false, fromTruck: false }),
    onEndTrip: (truck: FleetTruck) => run({ kind: "end-trip", truckId: truck.id }, () => endTripAction(truck.id)),
    onOpen: (truck: FleetTruck) => openSheet({ kind: "truck", id: truck.id }),
    onDrop: dropOn,
    onDelete: (truck: FleetTruck) => run({ kind: "delete", truckId: truck.id }, () => deleteVehicleAction(truck.id)),
  };

  const loadedPercent = summary.capacityKg > 0 ? Math.round((summary.usedKg / summary.capacityKg) * 100) : 0;
  // What the queue still needs: weight to place, and whole trucks for the dedicated bookings.
  const waitingLine = [
    summary.waitingKg > 0 ? `${formatCapacity(summary.waitingKg)} to place` : null,
    summary.waitingWhole > 0 ? `${summary.waitingWhole} dedicated ${summary.waitingWhole === 1 ? "booking" : "bookings"}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  // Trucks staff have asked for, by request: a dedicated booking's asks hold no weight to show.
  const pendingAsks = new Map<string, number>();
  for (const ask of view.loadRequests) {
    if (ask.status === "PENDING") pendingAsks.set(ask.quoteId, (pendingAsks.get(ask.quoteId) ?? 0) + 1);
  }
  const usedByBand = MATERIAL_IDS.map((material) => ({
    material,
    kg: view.trucks.reduce(
      (sum, truck) => sum + truck.loads.filter((load) => load.material === material).reduce((total, load) => total + load.loadKg, 0),
      0,
    ),
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-950">Fleet</h1>
          <p className="mt-1 text-sm text-ink-500">
            {canManage
              ? "Choose a truck for each quoted request. Start the trip when it leaves, and its customers are emailed; ending it delivers everything on board."
              : "Every truck and how full it is. You see your own customers' loads in full; ask for a truck for your quoted requests and an admin approves it."}
          </p>
        </div>
        {canManage ? (
          <button type="button" onClick={() => openSheet({ kind: "add" })} className={primaryButton}>
            <Plus aria-hidden="true" className="size-4" />
            Add truck
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className={cn(card, "col-span-2 p-4 lg:col-span-1")}>
          <p className="caption text-ink-500">Loaded</p>
          <p className="mt-1 font-mono text-3xl font-semibold text-ink-950">{loadedPercent}%</p>
          <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-frost-100" aria-hidden="true">
            {usedByBand.map(({ material, kg }) => (
              <div
                key={material}
                className={cn("h-full w-(--w) transition-[width] duration-500", BAND_STYLES[material].fill)}
                style={{ "--w": `${summary.capacityKg ? Math.min(100, (kg / summary.capacityKg) * 100) : 0}%` } as CSSProperties}
              />
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-500">
            {formatCapacity(summary.usedKg)} of {formatCapacity(summary.capacityKg)}
            {summary.overweight > 0 ? (
              <span className="font-semibold text-danger">
                {" "}
                · {summary.overweight} {summary.overweight === 1 ? "truck" : "trucks"} over payload
              </span>
            ) : null}
          </p>
        </div>
        <div className={cn(card, "p-4", summary.waitingOrders > 0 && "border-saffron-400/60 bg-saffron-50/50")}>
          <p className="caption text-ink-500">Waiting for a truck</p>
          <p className="mt-1 font-mono text-3xl font-semibold text-ink-950">{summary.waitingOrders}</p>
          <p className="mt-2 text-xs text-ink-500">
            {summary.waitingOrders > 0 ? waitingLine : "Every quoted load is placed"}
          </p>
        </div>
        <div className={cn(card, "p-4")}>
          <p className="caption text-ink-500">On the road</p>
          <p className="mt-1 font-mono text-3xl font-semibold text-ink-950">{summary.onTrip}</p>
          <p className="mt-2 text-xs text-ink-500">
            {summary.onTrip > 0 ? `${formatCapacity(summary.onTripKg)} on trips` : "No trips running"}
          </p>
        </div>
        <div className={cn(card, "col-span-2 p-4 lg:col-span-1")}>
          <p className="caption text-ink-500">Trucks</p>
          <p className="mt-1 font-mono text-3xl font-semibold text-ink-950">{summary.trucks}</p>
          <p className="mt-2 text-xs text-ink-500">
            {summary.available} at the depot
            {summary.emptyTrucks > 0 ? ` (${summary.emptyTrucks} empty)` : ""}
            {summary.maintenance > 0 ? ` · ${summary.maintenance} in maintenance` : ""}
          </p>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <Queue
          orders={view.waiting}
          quotedCount={view.quotedCount}
          bandLabels={bandLabels}
          today={view.today}
          canManage={canManage}
          pendingAsks={pendingAsks}
          onChoose={openFor}
          onDragChange={setDragging}
          header={
            <LoadRequests
              requests={view.loadRequests}
              trucks={view.trucks}
              canManage={canManage}
              bandLabels={bandLabels}
              {...decide}
            />
          }
        />

        <div className="min-w-0 space-y-8 lg:order-first">
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-ink-500" aria-label="Key">
            {MATERIAL_IDS.map((material) => (
              <li key={material} className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className={cn("size-2.5 rounded-sm", BAND_STYLES[material].fill)} />
                {bandLabels[material]}
              </li>
            ))}
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-sm border border-ink-300 dark:border-ink-400" />
              Free
            </li>
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-sm bg-[repeating-linear-gradient(45deg,rgb(198_40_40/0.6)_0_2px,transparent_2px_4px)] ring-1 ring-danger" />
              Over payload
            </li>
          </ul>

          {view.trucks.length === 0 ? (
            <div className={cn(card, "flex flex-col items-center px-6 py-14 text-center")}>
              <Truck aria-hidden="true" className="size-10 text-ice-500" />
              <p className="mt-3 font-semibold text-ink-950">No trucks yet</p>
              <p className="mt-1 max-w-sm text-sm text-ink-500">
                {canManage
                  ? "Add each truck by its number plate under its payload. Quoted requests can then be placed on them."
                  : "An admin adds the trucks. They will show here."}
              </p>
              {canManage ? (
                <button type="button" onClick={() => openSheet({ kind: "add" })} className={cn(primaryButton, "mt-5")}>
                  <Plus aria-hidden="true" className="size-4" />
                  Add your first truck
                </button>
              ) : null}
            </div>
          ) : (
            groups.map((group) => (
              <Group
                key={group.capacityKg}
                group={group}
                largest={largest}
                bandLabels={bandLabels}
                today={view.today}
                dragging={dragging}
                onAdd={canManage ? () => openSheet({ kind: "add", capacityKg: group.capacityKg }) : null}
                canManage={canManage}
                actions={actions}
              />
            ))
          )}
        </div>
      </div>

      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-4">
        {toast && !sheet && !picker ? <ToastMessage key={toast.id} outcome={toast.outcome} floating /> : null}
      </div>

      <TruckPicker request={picker?.request ?? null} board={view} bandLabels={bandLabels} onPick={pick} onClose={() => setPicker(null)} />

      <Sheet
        open={sheet?.kind === "add"}
        onClose={() => setSheet(null)}
        eyebrow="Fleet"
        title="Add a truck"
      >
        {sheet?.kind === "add" ? (
          <TruckForm
            capacities={capacities}
            defaultCapacityKg={sheet.capacityKg}
            submitLabel="Add truck"
            onSubmit={addVehicleAction}
            onSaved={(message) => {
              notify({ ok: true, message });
              setSheet(null);
            }}
          />
        ) : null}
      </Sheet>

      <Sheet
        open={Boolean(sheetTruck)}
        onClose={() => setSheet(null)}
        eyebrow="Truck"
        title={sheetTruck ? <TruckSheetTitle truck={sheetTruck} /> : null}
        description={sheetTruck ? truckSheetDescription(sheetTruck) : null}
        status={toast && sheetTruck && !picker ? <ToastMessage key={toast.id} outcome={toast.outcome} /> : null}
      >
        {sheetTruck ? (
          <TruckSheetBody
            truck={sheetTruck}
            canManage={canManage}
            capacities={capacities}
            bandLabels={bandLabels}
            today={view.today}
            onMove={(load, anchor) => openMove(sheetTruck, load, anchor)}
            onRemove={remove}
            onStatus={(status) =>
              run({ kind: "status", truckId: sheetTruck.id, status }, () => setVehicleStatusAction(sheetTruck.id, status))
            }
            onStartTrip={() => openSheet({ kind: "tracking", id: sheetTruck.id, starting: true, fromTruck: true })}
            onTrack={() => openSheet({ kind: "tracking", id: sheetTruck.id, starting: false, fromTruck: true })}
            onEndTrip={() => actions.onEndTrip(sheetTruck)}
            onDone={() => setSheet(null)}
            notify={notify}
          />
        ) : null}
      </Sheet>

      <Sheet
        open={Boolean(trackingTruck)}
        onClose={closeTracking}
        title={trackingTruck && sheet?.kind === "tracking" ? trackingSheetTitle(trackingTruck, sheet.starting) : ""}
        description={trackingTruck && sheet?.kind === "tracking" ? <TrackingSheetTruck truck={trackingTruck} /> : null}
      >
        {trackingTruck && sheet?.kind === "tracking" ? (
          <TrackingSheetBody
            key={sheet.id}
            truck={trackingTruck}
            starting={sheet.starting}
            businessName={businessName}
            onStartTrip={(trackingUrl) => {
              // Called inside the sheet's transition, so the board shows the trip at once, with
              // the link the sheet saves along with it (an emptied box removes the saved one).
              const link = trackingUrl === undefined ? undefined : trackingUrl === "" ? null : (parseTrackingUrl(trackingUrl) ?? undefined);
              addChange({ kind: "start-trip", truckId: trackingTruck.id, ...(link === undefined ? {} : { trackingUrl: link }) });
              return startTripAction(trackingTruck.id, trackingUrl);
            }}
            onDone={closeTracking}
          />
        ) : null}
      </Sheet>
    </div>
  );
}

function ToastMessage({ outcome, floating }: { outcome: FleetOutcome; floating?: boolean }) {
  return (
    <p
      role={outcome.ok ? "status" : "alert"}
      className={cn(
        "flex items-start gap-2 text-sm font-medium transition duration-300 starting:translate-y-1 starting:opacity-0",
        floating && "pointer-events-auto max-w-md rounded-xl px-4 py-3 shadow-xl",
        floating ? (outcome.ok ? "bg-navy-950 text-white ring-1 ring-white/10" : "bg-danger text-white") : outcome.ok ? "text-success" : "text-danger",
      )}
    >
      {outcome.ok ? (
        <CircleCheck aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", floating && "text-leaf-50")} />
      ) : (
        <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      )}
      {outcome.ok ? outcome.message : outcome.error}
    </p>
  );
}

type TruckActions = {
  onMove: (truck: FleetTruck, load: FleetLoad, anchor: HTMLElement) => void;
  onRemove: (load: FleetLoad) => void;
  onStartTrip: (truck: FleetTruck) => void;
  onTrack: (truck: FleetTruck) => void;
  onEndTrip: (truck: FleetTruck) => void;
  onOpen: (truck: FleetTruck) => void;
  onDrop: (truck: FleetTruck, orderId: string) => void;
  onDelete: (truck: FleetTruck) => void;
};

function Group({
  group,
  largest,
  bandLabels,
  today,
  dragging,
  onAdd,
  canManage,
  actions,
}: {
  group: CapacityGroup;
  largest: number;
  bandLabels: Record<MaterialId, string>;
  today: string;
  dragging: boolean;
  /** Adds a truck of this size; null for staff, who cannot. */
  onAdd: (() => void) | null;
  canManage: boolean;
  actions: TruckActions;
}) {
  const running = group.trucks.filter((truck) => truck.status !== "MAINTENANCE");
  const capacity = running.reduce((sum, truck) => sum + truck.capacityKg, 0);
  const used = group.trucks.reduce((sum, truck) => sum + truck.usedKg, 0);
  const percent = capacity > 0 ? Math.round((used / capacity) * 100) : 0;

  return (
    <section aria-label={`${formatCapacity(group.capacityKg)} trucks`}>
      <div className="flex items-end justify-between gap-3 border-b border-frost-200 pb-2">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-mono text-xl font-semibold text-ink-950">{formatCapacity(group.capacityKg)}</span>
          </h2>
          <p className="mt-0.5 text-xs text-ink-500">
            {group.trucks.length} {group.trucks.length === 1 ? "truck" : "trucks"} · {percent}% loaded
          </p>
        </div>
        {onAdd ? (
          <button
            type="button"
            onClick={onAdd}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-ice-700 transition-colors hover:bg-ice-50"
          >
            <Plus aria-hidden="true" className="size-4" />
            Add
            <span className="sr-only"> a {formatCapacity(group.capacityKg)} truck</span>
          </button>
        ) : null}
      </div>

      <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
        {group.trucks.map((truck) => (
          <TruckCard
            key={truck.id}
            truck={truck}
            scale={truck.capacityKg / largest}
            bandLabels={bandLabels}
            today={today}
            dragging={dragging}
            canManage={canManage}
            actions={actions}
          />
        ))}
      </ul>
    </section>
  );
}

function TruckCard({
  truck,
  scale,
  bandLabels,
  today,
  dragging,
  canManage,
  actions,
}: {
  truck: FleetTruck;
  scale: number;
  bandLabels: Record<MaterialId, string>;
  today: string;
  dragging: boolean;
  canManage: boolean;
  actions: TruckActions;
}) {
  const [over, setOver] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const overweight = overKg(truck);
  const free = Math.max(0, truck.capacityKg - truck.usedKg);
  // A dedicated booking has the whole truck: "0 kg free" would say less than that does.
  const wholeTruck = truck.loads.some((load) => load.dedicated);
  // Only admins drop requests onto trucks.
  const canTake = canManage && truck.status === "AVAILABLE";
  const details = truckDetails(truck);

  function onDragOver(event: DragEvent) {
    if (!event.dataTransfer.types.includes(DRAG_TYPE) || !canTake) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setOver(true);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    const orderId = event.dataTransfer.getData(DRAG_TYPE);
    if (orderId) actions.onDrop(truck, orderId);
  }

  return (
    <li
      onDragOver={onDragOver}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cn(
        card,
        "flex flex-col p-4 transition-[opacity,box-shadow,border-color,transform] duration-200",
        overweight > 0 && "border-danger/50",
        dragging && !canTake && "opacity-50",
        dragging && canTake && "border-ice-300",
        over && "-translate-y-0.5 border-ice-500 shadow-lg ring-2 ring-ice-400",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => actions.onOpen(truck)}
          className="rounded-md text-left"
          aria-label={`${formatPlate(truck.plateNumber)}: open the truck`}
        >
          <NumberPlate plate={truck.plateNumber} />
        </button>
        <div className="flex flex-wrap justify-end gap-1.5">
          {truck.status === "ON_TRIP" ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-ice-50 px-2 py-0.5 text-xs font-semibold text-ice-700">
              <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-ice-500" />
              On trip
            </span>
          ) : truck.status === "MAINTENANCE" ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-frost-100 px-2 py-0.5 text-xs font-medium text-ink-600">
              <Wrench aria-hidden="true" className="size-3" />
              Maintenance
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-xs font-medium text-success">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
              {truck.usedKg > 0 ? "Loading" : "Available"}
            </span>
          )}
        </div>
      </div>
      <p className="mt-1.5 truncate text-xs text-ink-500">{details || " "}</p>

      <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => actions.onOpen(truck)} className="mt-3 block w-full cursor-pointer">
        <TruckGraphic capacityKg={truck.capacityKg} loads={truck.loads} status={truck.status} scale={scale} />
      </button>

      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-mono text-ink-700">
          <span className={cn("font-semibold", overweight > 0 ? "text-danger" : "text-ink-950")}>
            {truck.usedKg.toLocaleString("en-IN")}
          </span>{" "}
          / {formatKg(truck.capacityKg)}
        </span>
        {overweight > 0 ? (
          <span className="inline-flex items-center gap-1 font-mono font-semibold text-danger">
            <CircleAlert aria-hidden="true" className="size-3.5" />
            {formatKg(overweight)} over
          </span>
        ) : (
          <span className={cn("text-ink-500", !wholeTruck && "font-mono")}>
            {truck.status === "MAINTENANCE" ? "—" : wholeTruck ? `${WHOLE_TRUCK} booked` : `${formatKg(free)} free`}
          </span>
        )}
      </div>

      {truck.loads.length > 0 ? (
        <LoadRows
          loads={truck.loads}
          bandLabels={bandLabels}
          canManage={canManage}
          today={today}
          onMove={(load, anchor) => actions.onMove(truck, load, anchor)}
          onRemove={actions.onRemove}
          className="mt-2 border-t border-frost-200"
        />
      ) : (
        <p className="mt-2 border-t border-frost-200 pt-2 text-xs text-ink-500">
          {truck.status === "MAINTENANCE"
            ? "Off the road."
            : canManage
              ? "Empty. Choose it for a request, or drag a request here."
              : "Empty."}
        </p>
      )}

      {canManage && truck.loads.length > 0 ? (
        <button
          type="button"
          onClick={() => actions.onTrack(truck)}
          className="mt-1 inline-flex h-8 items-center gap-1.5 self-start rounded-lg px-2 text-xs font-semibold text-ice-700 transition-colors hover:bg-ice-50"
        >
          <Send aria-hidden="true" className="size-3.5" />
          Send tracking link
        </button>
      ) : null}

      {confirmDelete ? (
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
          <span className="text-xs font-medium text-ink-950">Remove from the fleet?</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setConfirmDelete(false);
                actions.onDelete(truck);
              }}
              className="inline-flex h-9 items-center rounded-lg bg-danger px-3 text-xs font-semibold text-white"
            >
              Yes, remove
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="inline-flex h-9 items-center rounded-lg px-2.5 text-xs font-semibold text-ink-700 hover:bg-frost-100"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
          <span className="text-xs text-ink-500">
            {truck.status === "ON_TRIP" && truck.tripStartedAt ? tripSince(truck.tripStartedAt) : null}
          </span>
          <div className="flex items-center gap-1.5">
            {canManage ? (
              <TripButton truck={truck} onStart={() => actions.onStartTrip(truck)} onEnd={() => actions.onEndTrip(truck)} />
            ) : null}
            <LocationButton truck={truck} />
            <button
              type="button"
              onClick={() => actions.onOpen(truck)}
              className="inline-flex h-9 items-center rounded-lg px-2.5 text-xs font-semibold text-ink-700 hover:bg-frost-100"
            >
              Details
            </button>
            {canManage && truck.status !== "ON_TRIP" ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                aria-label={`Remove ${formatPlate(truck.plateNumber)}`}
                title="Remove truck"
                className="inline-flex size-9 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-danger-soft hover:text-danger"
              >
                <Trash2 aria-hidden="true" className="size-4" />
              </button>
            ) : null}
          </div>
        </div>
      )}
    </li>
  );
}

function Queue({
  orders,
  quotedCount,
  bandLabels,
  today,
  canManage,
  pendingAsks,
  onChoose,
  onDragChange,
  header,
}: {
  orders: WaitingOrder[];
  quotedCount: number;
  bandLabels: Record<MaterialId, string>;
  today: string;
  canManage: boolean;
  /** How many trucks staff have asked for and are waiting on, by request. */
  pendingAsks: ReadonlyMap<string, number>;
  onChoose: (order: WaitingOrder, anchor: HTMLElement) => void;
  onDragChange: (dragging: boolean) => void;
  /** Shown above the queue: the truck requests. */
  header: ReactNode;
}) {
  return (
    <aside aria-labelledby="fleet-queue" className="min-w-0 space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:pb-2">
      {header}
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="fleet-queue" className="font-semibold text-ink-950">
            Waiting for a truck
          </h2>
          <span className="font-mono text-sm text-ink-500">
            {orders.length} of {quotedCount} quoted
          </span>
        </div>
        <p className="mt-1 text-xs text-ink-500">
          {canManage ? (
            <>
              Choose a truck for each one<span className="hidden lg:inline">, or drag it onto a truck</span>.
            </>
          ) : (
            "Ask for a truck for each one. It goes on once an admin approves."
          )}
        </p>

        {orders.length === 0 ? (
          <div className={cn(card, "mt-3 flex items-center gap-3 p-4")}>
            <CircleCheck aria-hidden="true" className="size-5 shrink-0 text-success" />
            <p className="text-sm text-ink-700">
              {quotedCount === 0
                ? canManage
                  ? "No quoted requests right now."
                  : "None of your requests is quoted right now."
                : "Every quoted load is on a truck."}
            </p>
          </div>
        ) : (
          <ul className="-mx-5 mt-3 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-2 sm:mx-0 sm:scroll-px-0 sm:px-0 lg:flex-col lg:overflow-visible lg:pb-0">
            {orders.map((order) => {
              const remaining = remainingKg(order);
              const askable = askableKg(order);
              // A dedicated booking can always ask for another truck; a weighed one until its weight is spoken for.
              const canAsk = order.dedicated || askable > 0;
              const asks = pendingAsks.get(order.id) ?? 0;
              const day = shownDay(order);
              const soon = isDueOrOverdue(order, today);
              return (
                <li
                  key={order.id}
                  data-order={order.id}
                  draggable={canManage}
                  onDragStart={(event) => {
                    event.dataTransfer.setData(DRAG_TYPE, order.id);
                    event.dataTransfer.effectAllowed = "move";
                    onDragChange(true);
                  }}
                  onDragEnd={() => onDragChange(false)}
                  className={cn(card, "w-[17rem] shrink-0 snap-start overflow-hidden transition-[border-color,box-shadow] duration-200 hover:border-ink-300 lg:w-auto")}
                >
                  {/* The card opens the request in a side panel; drag it onto a truck to place it. */}
                  <IntentLink
                    href={`/desk/quotes/${order.id}`}
                    draggable={false}
                    className={cn("block p-4 transition-colors hover:bg-frost-50", canManage && "cursor-grab active:cursor-grabbing")}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold text-ink-950">{order.reference}</span>
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-700">
                        <span aria-hidden="true" className={cn("size-2 rounded-full", BAND_STYLES[order.material].fill)} />
                        {bandLabels[order.material]}
                      </span>
                    </div>
                    <p className="mt-1.5 truncate text-sm font-medium text-ink-950">
                      {order.originCity}
                      <ArrowRight aria-label="to" className="mx-1 inline size-3.5 text-ink-400" />
                      {order.destinationCity}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-ink-500">
                      {order.companyName ?? order.contactName}
                      {day ? (
                        <span className={cn(soon && "font-semibold text-saffron-600")}>
                          {" "}
                          · {day.kind} {formatIsoDate(day.date)}
                        </span>
                      ) : null}
                    </p>
                    {order.dedicated ? (
                      <>
                        <div className="mt-3 flex items-center justify-between gap-2">
                          <span className="text-base font-semibold text-ink-950">{WHOLE_TRUCK}</span>
                          <DedicatedBadge />
                        </div>
                        {order.loadDescription ? <p className="mt-1 line-clamp-2 text-xs text-ink-700">{order.loadDescription}</p> : null}
                        {asks > 0 ? (
                          <p className="mt-2 text-xs font-medium text-saffron-600">
                            {asks === 1 ? "1 truck" : `${asks} trucks`} asked for, waiting for approval
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <div className="mt-3 flex items-baseline justify-between">
                          <span className="font-mono text-base font-semibold text-ink-950">{formatKg(remaining)}</span>
                          <span className="text-xs text-ink-500">
                            {order.assignedKg > 0 && order.quantityKg !== null
                              ? `${formatKg(order.assignedKg)} of ${formatKg(order.quantityKg)} placed`
                              : "to place"}
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-frost-100" aria-hidden="true">
                          <div
                            className={cn("h-full w-(--w) rounded-full transition-[width] duration-500", BAND_STYLES[order.material].fill)}
                            style={{ "--w": `${order.quantityKg ? (order.assignedKg / order.quantityKg) * 100 : 0}%` } as CSSProperties}
                          />
                        </div>
                        {order.requestedKg > 0 ? (
                          <p className="mt-2 text-xs font-medium text-saffron-600">{formatKg(order.requestedKg)} asked for, waiting for approval</p>
                        ) : null}
                      </>
                    )}
                  </IntentLink>
                  <button
                    type="button"
                    data-choose
                    disabled={!canManage && !canAsk}
                    onClick={(event) => onChoose(order, event.currentTarget)}
                    className="flex h-11 w-full items-center justify-center gap-1.5 border-t border-frost-200 text-sm font-semibold text-ice-700 transition-colors hover:bg-ice-50 disabled:pointer-events-none disabled:text-ink-400"
                  >
                    <Truck aria-hidden="true" className="size-4" />
                    {canManage ? "Choose truck" : canAsk ? (order.dedicated && asks > 0 ? "Request another truck" : "Request truck") : "Waiting for approval"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
