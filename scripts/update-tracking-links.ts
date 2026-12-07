/**
 * Updates the trucks' live location links from the GPS tracker's WhatsApp messages. The tracker's
 * links stop working after about two weeks, so paste the latest messages into a text file and run:
 *
 *   pnpm exec tsx scripts/update-tracking-links.ts links.txt            # shows what it would do
 *   pnpm exec tsx scripts/update-tracking-links.ts links.txt --apply    # saves the links
 *
 * Each message needs a "Vehicle Number : ..." line and a "Locate Your Vehicle : https://..."
 * line; its "Date : DD-MM-YYYY HH:MM" (India time) becomes the time the link was set, which is
 * what the fleet page counts the two weeks from. Nobody is emailed.
 *
 * A plate is matched exactly, ignoring spaces and stray letters typed into the state code (the
 * tracker shows "DLl1LAH9566" for DL 1 LAH 9566). When the series letters differ but the state,
 * district and number match exactly one truck (tracker "DL1LAG3781", fleet "DL1LAH3781"), it is
 * matched and flagged so the plate can be checked. Anything else is reported and left alone.
 * It writes to the database in DATABASE_URL and prints which one first.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { withExplicitSslMode } from "../src/lib/connection-string";
import { formatPlate, normalisePlate } from "../src/features/fleet/plate";
import { parseTrackingUrl } from "../src/features/fleet/tracking";

type Message = { plate: string; url: string; setAt: Date | null };

/** Splits the pasted chat into the tracker's messages: one per "Vehicle Number" line. */
function readMessages(text: string): Message[] {
  const messages: Message[] = [];
  for (const block of text.split(/(?=Vehicle Number\s*:)/i).slice(1)) {
    const plate = block.match(/Vehicle Number\s*:\s*([A-Za-z0-9 ]+?)\s*(\||$)/im)?.[1];
    const url = block.match(/Locate Your Vehicle\s*:\s*(\S+)/i)?.[1];
    const date = block.match(/Date\s*:\s*(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2})/i);
    if (!plate || !url) continue;
    const setAt = date ? new Date(`${date[3]}-${date[2]}-${date[1]}T${date[4]}:${date[5]}:00+05:30`) : null;
    messages.push({ plate: plate.trim(), url, setAt });
  }
  return messages;
}

/** "DL1LAH9566" -> { region: "DL1", series: "LAH", number: "9566" }. */
function partsOf(plate: string) {
  const match = plate.match(/^([A-Z]{2}\d{1,2})([A-Z]{0,3})(\d{1,4})$/);
  return match ? { region: match[1], series: match[2], number: match[3] } : null;
}

/** The tracker sometimes repeats a letter in the state code: "DLl1..." is "DL1...". */
function cleanPlate(raw: string): string {
  const compact = raw.toUpperCase().replace(/[\s-]/g, "");
  return compact.replace(/^([A-Z]{2})[A-Z](\d)/, "$1$2");
}

async function main() {
  const [file, ...flags] = process.argv.slice(2);
  if (!file) throw new Error("Give the text file with the tracker's messages.");
  const apply = flags.includes("--apply");
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set.");
  const db = new URL(connectionString);
  console.log(`Database: ${db.hostname}${db.pathname}${apply ? "" : "  (dry run: nothing is written)"}`);

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: withExplicitSslMode(connectionString) }) });
  try {
    const trucks = await prisma.vehicle.findMany({ select: { id: true, plateNumber: true, trackingUrl: true } });
    const byPlate = new Map(trucks.map((truck) => [truck.plateNumber, truck]));
    let saved = 0;

    for (const message of readMessages(readFileSync(file, "utf8"))) {
      const url = parseTrackingUrl(message.url);
      if (!url) {
        console.log(`  REFUSED  ${message.plate}: the link is not a web address`);
        continue;
      }
      const plate = normalisePlate(message.plate) ?? normalisePlate(cleanPlate(message.plate)) ?? cleanPlate(message.plate);
      let truck = byPlate.get(plate) ?? byPlate.get(cleanPlate(message.plate));
      let note = "";
      if (!truck) {
        const wanted = partsOf(cleanPlate(message.plate));
        const near = wanted
          ? trucks.filter((candidate) => {
              const parts = partsOf(candidate.plateNumber);
              return parts && parts.region === wanted.region && parts.number === wanted.number;
            })
          : [];
        if (near.length === 1) {
          truck = near[0];
          note = `  << tracker says ${message.plate}: check which plate is right`;
        }
      }
      if (!truck) {
        console.log(`  NO TRUCK ${message.plate}: no truck in the fleet has this plate`);
        continue;
      }
      const same = truck.trackingUrl === url;
      console.log(`  ${same ? "same    " : "update  "} ${formatPlate(truck.plateNumber).padEnd(16)} ${url}${note}`);
      if (apply && !same) {
        await prisma.vehicle.update({ where: { id: truck.id }, data: { trackingUrl: url, trackingUrlSetAt: message.setAt ?? new Date() } });
        saved += 1;
      }
    }
    if (apply) console.log(`Saved ${saved} links.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
