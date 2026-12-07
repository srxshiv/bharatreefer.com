import type { Metadata } from "next";

// The client portal: the signed-out pages in (auth), the portal itself in (portal). Kept out
// of search results here and with a header in next.config.ts.
export const metadata: Metadata = {
  title: { default: "Client portal", template: "%s | Client portal" },
  robots: { index: false, follow: false },
};

export default function ClientLayout({ children }: LayoutProps<"/client">) {
  return children;
}
