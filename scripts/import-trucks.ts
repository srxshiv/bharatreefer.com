/**
 * Adds trucks from a JSON export of a truck list to the fleet. Trucks already in the fleet
 * (same plate) are left exactly as they are. Every row goes through the same checks as the
 * panel's "Add truck" form (src/features/fleet/vehicle-input.ts).
 *
 *   pnpm exec tsx scripts/import-trucks.ts trucks.json            # shows what it would do
 *   pnpm exec tsx scripts/import-trucks.ts trucks.json --apply    # adds them
 *
 * Rows: { plate, model, capacity ("3MT", "950 KG"), length ("14ft"), tyres }.
 * It writes to the database in DATABASE_URL and prints which one first.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { withExplicitSslMode } from "../src/lib/connection-string";
import { formatPlate } from "../src/features/fleet/plate";
import { parseVehicleForm, type VehicleInput } from "../src/features/fleet/vehicle-input";

type Row = { plate: string; model: string | null; capacity: string; length: string | null; tyres: number | null };

/** "3MT" -> 3000, "22MT" -> 22000, "950 KG" -> 950, "800KG" -> 800. */
export function capacityKg(raw: string): string {
  const text = raw.trim().toUpperCase().replace(/\s+/g, "");
  const tonnes = text.match(/^(\d+(?:\.\d+)?)(MT|T|TON|TONNE|TONNES)$/);
  if (tonnes) return String(Math.round(Number(tonnes[1]) * 1000));
  const kg = text.match(/^(\d+)(KG|KGS)$/);
  return kg ? kg[1] : raw;
}

function toInput(row: Row): { ok: true; value: VehicleInput } | { ok: false; error: string } {
  const form = new FormData();
  form.set("plateNumber", row.plate);
  form.set("capacityKg", capacityKg(row.capacity));
  form.set("model", (row.model ?? "").trim());
  form.set("lengthFt", (row.length ?? "").trim());
  form.set("tyres", row.tyres === null ? "" : String(row.tyres));
  return parseVehicleForm(form);
}

async function main() {
  const [file, ...flags] = process.argv.slice(2);
  if (!file) throw new Error("Give the JSON file of trucks.");
  const apply = flags.includes("--apply");
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set.");
  const url = new URL(connectionString);
  console.log(`Database: ${url.hostname}${url.pathname}${apply ? "" : "  (dry run: nothing is written)"}`);

  const rows = JSON.parse(readFileSync(file, "utf8")) as Row[];
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: withExplicitSslMode(connectionString) }) });
  try {
    const existing = new Set((await prisma.vehicle.findMany({ select: { plateNumber: true } })).map((v) => v.plateNumber));
    const seen = new Set<string>();
    const toAdd: VehicleInput[] = [];
    for (const row of rows) {
      const parsed = toInput(row);
      if (!parsed.ok) {
        console.log(`  REFUSED  ${row.plate}: ${parsed.error}`);
        continue;
      }
      const { plateNumber } = parsed.value;
      if (existing.has(plateNumber) || seen.has(plateNumber)) {
        console.log(`  skip     ${formatPlate(plateNumber)} (already in the fleet)`);
        continue;
      }
      seen.add(plateNumber);
      toAdd.push(parsed.value);
      const v = parsed.value;
      console.log(`  add      ${formatPlate(plateNumber).padEnd(16)} ${String(v.capacityKg).padStart(6)} kg  ${String(v.lengthFt ?? "-").padStart(3)} ft  ${String(v.tyres ?? "-").padStart(2)} tyres  ${v.model ?? ""}`);
    }
    if (apply && toAdd.length > 0) {
      const { count } = await prisma.vehicle.createMany({ data: toAdd, skipDuplicates: true });
      console.log(`Added ${count} trucks.`);
    } else {
      console.log(`${toAdd.length} trucks to add.`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
