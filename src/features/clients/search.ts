// The Clients page's search box. A plain function, so the matching is tested.

export type SearchableClient = {
  companyName: string;
  contactName: string;
  /** E.164 */
  phone: string;
  city: string | null;
  state: string | null;
  emails: string[];
};

/**
 * Whether a client matches what was typed. Every word has to be found somewhere: in the
 * company, the contact, the city or state, an email address, or (for digits) the mobile
 * number, however it was spaced or prefixed. An empty search matches everyone.
 */
export function matchesClientSearch(client: SearchableClient, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;

  const text = [client.companyName, client.contactName, client.city ?? "", client.state ?? "", ...client.emails]
    .join("\n")
    .toLowerCase();
  const digits = client.phone.replace(/\D/g, "");

  return words.every((word) => {
    if (text.includes(word)) return true;
    // "98710", "+91-98710" and "(98710)" are all a piece of a phone number.
    if (!/^[\d+\-()]+$/.test(word)) return false;
    const typed = word.replace(/\D/g, "");
    return typed.length >= 3 && digits.includes(typed);
  });
}
