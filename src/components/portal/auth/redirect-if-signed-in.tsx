import { redirect } from "next/navigation";
import { CLIENT_HOME } from "@/features/clients/cookie";
import { getClient } from "@/features/clients/session";

/**
 * Sends a client who is already signed in on to their portal, so the signed-out pages are not
 * shown to them. Reads the session, so it goes inside `<Suspense>`: the page around it stays
 * prerendered.
 */
export async function RedirectIfSignedIn() {
  if (await getClient()) redirect(CLIENT_HOME);
  return null;
}
