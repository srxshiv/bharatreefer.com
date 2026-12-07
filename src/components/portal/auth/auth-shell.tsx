import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ClipboardList, MapPinned, Send, ShieldCheck, Snowflake } from "lucide-react";
import { Logo } from "@/components/site/logo";
import { ThemeToggle } from "@/components/site/theme-toggle";
import { LOCKOUT_MINUTES } from "@/features/auth/throttle";
import { CLIENT_LOGIN_PATH } from "@/features/clients/cookie";
import { getSiteContent } from "@/features/content/data";

const FEATURES = [
  {
    Icon: MapPinned,
    title: "See where your load is",
    body: "The truck, its driver and a live tracking link, from the moment a truck is allotted.",
  },
  {
    Icon: ClipboardList,
    title: "Every quote and booking in one place",
    body: "The status, price and dates of each request, with everything that has happened to it.",
  },
  {
    Icon: Send,
    title: "Ask for a truck in a minute",
    body: "Send a new request without typing your company's details again.",
  },
];

/**
 * The brand panel's colours, set on the element itself rather than in the stylesheet, as on
 * the desk's sign-in page: the panel then stays dark with white text whatever stylesheet a
 * deployment ends up serving. Navy 900 and 950 from the palette, with a cold glow and a
 * saffron hint.
 */
const PANEL_STYLE: CSSProperties = {
  backgroundColor: "#01183a",
  backgroundImage: [
    "radial-gradient(36rem 28rem at 85% 0%, rgb(42 111 196 / 0.28), transparent 65%)",
    "radial-gradient(30rem 22rem at 0% 100%, rgb(255 122 0 / 0.1), transparent 60%)",
    "linear-gradient(160deg, #012754 0%, #01183a 70%)",
  ].join(", "),
  color: "#ffffff",
  colorScheme: "dark",
};

/** A dashed route between two depots, drawn faintly behind the brand panel's text. */
function RouteArt() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 600 600"
      className="pointer-events-none absolute -right-20 -bottom-32 w-[24rem]"
      style={{ color: "#8db3e2", opacity: 0.14 }}
      fill="none"
    >
      <path
        d="M40 520 C 160 500, 180 360, 300 330 S 470 240, 540 80"
        stroke="currentColor"
        strokeWidth="2"
        strokeDasharray="6 10"
        strokeLinecap="round"
      />
      <circle cx="40" cy="520" r="9" fill="currentColor" />
      <circle cx="540" cy="80" r="9" fill="currentColor" />
      <circle cx="540" cy="80" r="22" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

/**
 * Layout of the client portal's signed-out pages (sign in, register, forgot password, set a
 * password): the portal's brand panel beside a narrow column for the form, which is all a
 * phone shows. `back` says where the link at the top leads: the website from the sign-in
 * page, sign-in from the others. The logo always leads to the website.
 */
export async function PortalAuthShell({
  back = "website",
  children,
}: {
  back?: "website" | "sign-in";
  children: ReactNode;
}) {
  const { business } = await getSiteContent();

  return (
    <main className="grid min-h-dvh flex-1 lg:grid-cols-[minmax(0,11fr)_minmax(0,9fr)]">
      {/* Brand panel */}
      <section
        aria-label={`About the ${business.name} client portal`}
        className="relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16"
        style={PANEL_STYLE}
      >
        <div aria-hidden="true" className="dot-grid absolute inset-0" />
        <Snowflake
          aria-hidden="true"
          strokeWidth={0.6}
          className="pointer-events-none absolute -top-24 -right-24 size-[26rem]"
          style={{ color: "rgb(255 255 255 / 0.05)" }}
        />
        <RouteArt />

        <p className="relative inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-sm text-ice-200 backdrop-blur-sm">
          <Snowflake aria-hidden="true" className="size-4 text-ice-300" />
          {business.name} client portal
        </p>

        <div className="relative max-w-lg">
          <h2 className="text-4xl/[1.15] font-semibold tracking-tight xl:text-[2.75rem]/[1.12]">
            Your cold chain,
            <br />
            <span className="text-ice-300">in plain sight.</span>
          </h2>
          <p className="mt-5 max-w-md text-lg leading-8 text-ice-200/85">
            Follow every load {business.name} carries for you, from the first quote to the delivery.
          </p>

          <ul className="mt-12 space-y-6">
            {FEATURES.map((feature) => (
              <li key={feature.title} className="flex gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.07] backdrop-blur-sm">
                  <feature.Icon aria-hidden="true" className="size-5 text-ice-300" />
                </span>
                <div>
                  <p className="font-medium text-white">{feature.title}</p>
                  <p className="mt-1 text-sm leading-6 text-ice-200/75">{feature.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative flex items-center justify-between gap-6 text-sm text-ice-200/65">
          <p>
            {business.name} · {business.tagline}
          </p>
          <span aria-hidden="true" className="tricolour h-1 w-16 rounded-full" />
        </div>
      </section>

      {/* Form column */}
      <section className="flex min-w-0 flex-col bg-surface px-6 py-6 sm:px-10 lg:px-14">
        <div className="flex items-center justify-between gap-3">
          <Link
            href={back === "website" ? "/" : CLIENT_LOGIN_PATH}
            className="inline-flex w-fit items-center gap-1.5 rounded-md text-sm font-medium text-ink-500 transition-colors hover:text-ink-950"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            {back === "website" ? "Back to website" : "Back to sign in"}
          </Link>
          <ThemeToggle className="-mr-2" />
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10 sm:py-12">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <Link href="/" className="rounded-md" aria-label={`${business.name} website`}>
              <Logo name={business.name} priority className="h-14 lg:h-16" />
            </Link>
            <span className="caption rounded bg-navy-900 px-1.5 py-0.5 text-white">Client portal</span>
          </div>
          {children}
        </div>

        <p className="flex items-center justify-center gap-2 text-center text-xs text-ink-400">
          <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
          Secure sign-in. Repeated wrong passwords are blocked for {LOCKOUT_MINUTES} minutes.
        </p>
      </section>
    </main>
  );
}

/** The page's heading and the line under it, at the top of the form column. */
export function AuthHeading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h1 className="mt-9 text-3xl/tight font-semibold tracking-tight text-ink-950">{title}</h1>
      <p className="mt-2 text-[15px] leading-6 text-ink-500">{children}</p>
    </>
  );
}

/** The quieter lines under a form: other ways in, and what to do when something is missing. */
export function AuthFootnote({ children }: { children: ReactNode }) {
  return <div className="mt-8 space-y-2 border-t border-frost-200 pt-6 text-sm leading-6 text-ink-500">{children}</div>;
}

/** A link inside the form column's text. */
export function AuthLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="font-semibold text-ice-700 underline underline-offset-4 hover:text-ink-950">
      {children}
    </Link>
  );
}
