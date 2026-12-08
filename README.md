# Bharat Reefer

Customer-facing website and admin panel for a refrigerated transport business. Customers
request a quote for a frozen, chilled or ambient load on a single screen. The business gets
an email for each request, works through them in the panel at `/desk`, and edits
everything the public site says from the same panel. Two roles share the panel: staff work
the requests and the fleet, admins also edit the website and manage the team's and the
clients' accounts. Registered clients have their own portal at `/client`, where they follow
their loads and send new requests.

## Stack

- **Next.js 16** (App Router, Cache Components, Server Actions) with React 19 and TypeScript
- **Tailwind CSS 4**
- **PostgreSQL** through **Prisma 7** and the `pg` driver adapter
- **Zod 4** for validation shared by the browser and the server
- **sharp** for resizing uploaded photos
- **Vitest** for unit tests

## Getting started

Requires Node 20.9 or newer, pnpm, and a PostgreSQL database.

```bash
pnpm install                 # also generates the Prisma client
cp .env.example .env         # then fill in the values
createdb bharatreefer_dev    # if you are using a local Postgres
pnpm db:migrate              # create the tables
pnpm admin:create --email you@example.com --name "Your Name"   # asks for a password
pnpm dev                     # http://localhost:3000, panel at /desk
```

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection the app uses at runtime. |
| `DIRECT_URL` | no | Postgres connection the Prisma CLI uses for migrations. Falls back to `DATABASE_URL`. |
| `IP_HASH_SALT` | yes | Secret for hashing visitor IPs (rate limiting). Generate with `openssl rand -hex 32`. |
| `NEXT_PUBLIC_SITE_URL` | in production | Public origin, e.g. `https://bharatreefer.com`. Drives canonical URLs, the sitemap, social previews and the links in emails: to the panel, to the client portal, and the ones clients set their password with. |
| `RESEND_API_KEY` | no | Turns on email notifications through [Resend](https://resend.com). Without it emails are logged, not sent. |
| `EMAIL_FROM` | with the key | Sender, e.g. `Bharat Reefer <quotes@bharatreefer.com>`. The domain must be verified in Resend. |
| `CRON_SECRET` | for the morning truck emails | Any random string of 16+ characters (`openssl rand -hex 32`). Set it in Vercel's environment variables; Vercel sends it with each scheduled run. Without it the 8 am run does nothing, and only late allotments are announced. |

Business details such as the phone number, the alert email address and the opening hours
are not environment variables: the business edits them in the admin panel.

### Switching to Neon

Nothing in the code changes. In the Neon dashboard copy both connection strings, then:

1. Set `DATABASE_URL` to the **pooled** string (the host contains `-pooler`).
2. Set `DIRECT_URL` to the **direct** string (same host without `-pooler`).
3. Run `pnpm db:deploy` to apply the migrations.
4. Run `pnpm admin:create --email ... --name "..."` to create the first admin account there.
5. Open `/api/health`. It returns `{"status":"ok"}` once the app can reach the database.

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Development server. |
| `pnpm build` / `pnpm start` | Production build and server. |
| `pnpm lint` | ESLint. |
| `pnpm typecheck` | Generate route types, then `tsc --noEmit`. |
| `pnpm test` | Unit tests. |
| `pnpm admin:create` | Create an admin account, or reset the password of an existing one (it becomes an active admin either way). Staff accounts are made on the Team page. |
| `pnpm db:migrate` | Create and apply a migration in development. |
| `pnpm db:deploy` | Apply pending migrations in production. |
| `pnpm db:studio` | Browse the database in Prisma Studio. |
| `pnpm db:seed` | Adds the Bharat Reefer fleet (the 8 trucks of "Truck List for Bharat reefer.xlsx"; trucks already in the fleet are left alone) and replaces the test loads: 6 quoted (booked) requests with company names, 4 of them on two trucks, for trying trips and tracking links. Test customers have Resend's test inbox as their email and the business's WhatsApp number as their phone. Real requests are never touched. `pnpm db:seed --clear` removes the test loads only. |

## Project layout

```
prisma/schema.prisma          Database schema; migrations live beside it
prisma7.config.ts             Prisma CLI configuration
scripts/create-admin.ts       Creates admin accounts and resets passwords; the way back in if no admin is left
prisma/seed.ts                The fleet's trucks and a few test loads (pnpm db:seed)
scripts/seed-dev.ts           Older local-only seed that also creates a test admin (pnpm exec tsx scripts/seed-dev.ts)
src/proxy.ts                  Sends signed-out visitors away from /desk and /client
src/app/(site)/               The public site (one page)
src/app/desk/                 The panel: sign-in, requests, new request, fleet, clients, website settings, team, account, CSV export
src/app/client/               The client portal: (auth) holds sign-in, register and the password pages, (portal) the signed-in pages
src/app/media/fleet/[id]/     Serves uploaded fleet photos
src/app/api/health/           Uptime probe that checks the database
src/components/console/       The public screen: quote form, live summary, information tabs
src/components/admin/         Panel forms and shared UI; fleet/ and requests/ hold the two boards, team/ and clients/ the accounts
src/components/portal/        The client portal's screens; auth/ holds its sign-in forms
src/config/                   Default business details, fleet and temperature bands
src/data/india-locations.ts   States and city suggestions
src/features/content/         Editable site content: loader, admin actions, automatic copy
src/features/auth/            Sessions, roles, sign-in, password change and reset by email, login throttling
src/features/team/            Accounts: list, create, change role, reset password, switch off
src/features/quotes/          Validation, public and admin data access, emails, WhatsApp text
src/features/fleet/           Trucks, loads and the placement rules (capacity.ts is pure and tested)
src/features/clients/         Client accounts: the desk's side, the portal's sign-in, emailed links, who a request's emails go to
src/features/portal/          What a signed-in client reads and sends (data.ts is the portal's security boundary)
src/lib/                      Truck planner, hours, formatting, CSV, email, password hashing, Prisma client
```

## The public site

One page in two columns:

- **The brand column** carries the logo, the headline and introduction, three facts
  (fleet range, temperature bands, reply time), then the sections the business has switched
  on, in its chosen order: temperature bands, the fleet table and photos, popular routes
  (beta), how it works, contact details with live desk status, and the questions.
- **An announcement bar** can run across the top for holiday hours or news.
- **The quote card** sits beside it: a single form in one card, sized to fit a laptop
  screen whole (down to 1280×720) and pinned in place while the column scrolls. Nothing in
  it scrolls, and its height does not change: validation shows as red field borders plus
  a short summary in the fixed box under the weight, and notes open as one compact line on
  short screens. On phones it sits right under the introduction, and the header's "Get a
  quote" button jumps to it. The weight, the pickup date and the delivery date share one
  row (on a phone the weight has its own line, with the dates under it). Both dates are
  optional; neither may be in the past, and delivery cannot come before pickup. A small,
  optional **Promo code** field sits beside "Add a note", for a team member's code (see
  Promo codes); a link such as `bharatreefer.com/?code=PRIYA` fills it in.
- **Client login** in the header (a person icon on phones and tablets) and in the footer
  opens the client portal's sign-in page.

The site has two themes, on the public pages and in the admin panel alike, with a sun/moon
switch in the header (and on the sign-in page):

- **Light (the default)** is white cards on a pale navy-tinted page, with the logo navy for
  text and buttons.
- **Dark** is built on the navy of "REEFER" in the logo (`#012754`, measured from the
  artwork): the page is that navy, cards and panels a step lighter, text light, and
  buttons and active items a brighter royal blue so they stand out. The logo gets a thin
  white outline so its navy lettering shows against the navy.

The choice is kept in the browser (`localStorage`, key `bharat-reefer-color-theme`). A small script in the
root layout applies it before the page paints, so there is no flash of the other theme.
Every colour token in `src/app/globals.css` has a dark value under `[data-theme="dark"]`,
so components use the same classes in both themes: `bg-surface` for cards and inputs (not
`bg-white`, which stays white, as on the number plates), `text-ink-*` for text (not
`text-navy-*`, which is a fill colour in dark). The `dark:` variant covers the few
exceptions. Temperature keeps its own colours (frozen blue, chilled cyan, ambient
saffron), slightly brightened in dark. Emails and the social preview image stay light.

The logo lives at `public/brand/logo.webp` (made from `assets/Bharat Reefer Tricolor Truck
Logo.png`); the favicons in `src/app/icon.png` and `apple-icon.png` are cut from it.

The home page opens on the photo of a Bharat Reefer truck with the full logo on its side
(`public/brand/bharat-reefer-truck.jpg`), full screen. Scrolling lights up "Bharat Reefer"
word by word, then "Linking Bharat." in the tricolour, "Your reliable cold chain partners."
and the buttons; scrolling on, the page slides up over the photo as frosted glass and the
photo stays softly behind it (`src/components/console/intro.tsx`). `intro-motion.tsx` turns
the scroll position into a few CSS variables and the styles in `globals.css` ("opening
scene") do the rest, so it works the same in every browser. The site header is dark glass
while over the photo. For anyone who asks their device for less motion the scene shows
whole, without pinning or animation.

Below it, How it works comes first, then the temperature bands, full and part loads, About
and Contact, each under a large heading (the section's label from Sections, with its title
as the line under it). The page's headline from Page text is kept as the page's hidden
heading and in its title and search description.

## Editable content

`/desk/site` lets an admin change what the public site shows. Changes go live the
moment they are saved; no deploy is needed.

| Page | What it controls |
| --- | --- |
| Business details | Name, tagline, phone, WhatsApp number, public email, where alerts go, address, desk days and hours, promised reply time. |
| Sections | The announcement bar (message, optional link, colour, with a live preview), and each section below the opening photo: on or off, its order, and its label (shown as the large heading), title and introduction. |
| Page text | Headline, introduction, "How it works" steps, questions and answers. |
| Temperature bands | Name, temperature shown, description and example cargo for each of the three bands. |
| Fleet and photos | Weight limits, the part-load threshold, and photos. The truck sizes are not set here: they are the payloads of the trucks on the Fleet page, so adding a truck with a new payload adds that size to the site. |
| Routes (beta) | The lanes the business runs often, with transit time and frequency. Each becomes a card on the site that fills the route into the quote form. The section starts switched off. |

The headline, the steps and the answers have an **automatic** mode that generates the text
from the other settings, so their numbers stay correct when the fleet or the hours change.
Turn it off to write your own text.

Photos are resized to at most 1600px, stored as WebP in the database and served from
`/media/fleet/<id>` with long caching. The limit is 12 photos of up to 6 MB each.

How it works underneath:

- `getSiteContent()` in `src/features/content/data.ts` is a `use cache` function tagged
  `site-content`. The public page prerenders with it. Every admin save calls `updateTag`,
  which rebuilds the page with the new content.
- If the database cannot be reached, the public site falls back to the defaults in
  `src/config/` and logs the error, rather than showing an error page.
- The truck planner and the quote form's validation take the fleet settings as an argument,
  so a change to the sizes or limits applies to the next request.

## How a quote request is handled

1. The form validates in the browser with the same Zod schema the server uses.
2. The `submitQuoteRequest` server action validates again, recomputes the truck plan, and
   applies a limit of 5 requests per hour per IP address.
3. The request is stored in `quote_requests` with a short reference such as `BR-7K3Q9F`,
   which the customer sees on the confirmation screen.
4. A request sent from an address that belongs to a registered client (one that is not
   switched off) is filed under that client: it shows in their portal, and its emails go to
   every address on their account. The visitor is told nothing about it, so the form does
   not reveal whose address is a client's. The request's timeline says why it was filed.
5. After the customer has their confirmation, dispatch is emailed the request with a link
   to it in the admin panel, and the customer is emailed a confirmation. The email address
   is required on the form, so every new request has one (older requests may not).

A hidden honeypot field catches basic bots: they see a normal confirmation and nothing is
stored. Raw IP addresses are never stored, only a keyed hash.

Staff and admins can also enter a request for a customer who called, sent a message or came
in: **New request** on the requests page opens the same form, with the same rules and the same
truck plan. It is stored and handled like any other request (it starts as New, dispatch gets
the usual alert) and records who entered it (`created_by_id`). The alert says "Priya Sharma
(staff) entered this request for …", and a tick box decides whether the customer also gets the
confirmation email. The rate limit and honeypot apply only to the public form. The form
starts with the team member's own promo code filled in, so the customer counts as theirs;
they can change it to a colleague's or clear it. The desk's form differs from the website's
in three ways:

- **Client**: a searchable picker at the top files the request under a registered client
  and fills in their contact details, which stay editable (`/desk/new?client=<id>`, the
  "New request for this client" button, opens it with the client chosen). Left empty, a
  request whose email is one of a client's addresses is still filed under them, and the
  form says so before it is saved.
- **Delivery date** is the only date it asks for. The pickup date can be added later on the
  request itself.
- **Dedicated**, a switch that needs a client first, books a whole truck for that client:
  a line of free text about the load replaces the weight, there is no price, and the
  request is created already Quoted (booked), waiting on the fleet page for a truck. The
  client gets "Your booking is confirmed" instead of the usual confirmation. Only the desk
  can make one, never the website or the portal; it cannot be turned into an ordinary
  request later, and it always belongs to a client (an admin can move it to another).

Every weight shown in the panel, the emails and the portal goes through `formatLoadSize()`
in `src/lib/format.ts`, which gives a dedicated booking its load details (or "Dedicated
truck") in place of kilograms.

## The panel

`/desk` is for the business only. It is not linked from the public site, not listed in
`robots.txt` (which would advertise it), and every page sends `noindex`. (The client
portal at `/client` is linked from the site, and sends `noindex` the same way.) The old `/admin`
address no longer exists, so links to it in emails sent before the move return a 404.

It lives on the main domain rather than a subdomain such as `admin.bharatreefer.com`: the
request side panel is an intercepting route, which does not mix well with the host-based
rewrites a subdomain needs; preview deployments keep working; and the session cookie is
host-only either way. A subdomain can still be pointed at `/desk` with a plain redirect.

### Roles

| | Staff | Admin |
| --- | --- | --- |
| Requests: list, board, detail, status, price, notes, CSV export | their own | all |
| New request for a customer | yes | yes |
| Fleet: every truck and how full it is | yes | yes |
| Fleet: load details | their own loads | all |
| Fleet: place, move and remove loads; trucks; trips | asks, an admin approves | yes |
| Credit a request to someone else's promo code | | yes |
| Choose the client when entering a request | yes | yes |
| Change the client a request is filed under | | yes |
| Clients (accounts, addresses, portal access) | | yes |
| Account (own password, own promo code) | yes | yes |
| Website settings | | yes |
| Team (accounts, promo codes) | | yes |

"Their own" requests are the ones credited to their promo code and the ones they entered
themselves. Staff never see anyone else's: not in the list, the board, the counts, search,
the CSV export or a request's own address. The rule is one function,
`visibleTo()` in `src/features/quotes/visibility.ts`, and every read and save of quote data
puts it in the query itself.

Staff do not see the Clients, Website and Team links. Opening one of those pages directly sends them
to the requests page, and every admin-only read and action checks the role itself
(`requireAdmin()` in `src/features/auth/session.ts`); `requireUser()` is the check for anyone
signed in.

### Team

**Team** (admins only) lists every account and adds new ones: name, email, password and role.
The admin chooses the password and passes it on; the new member can change it under Account.
**Manage** on an account changes its role, sets a new password (for someone who forgot
theirs; it signs them out everywhere), or switches the account off. A switched-off account is
signed out at once and cannot sign in, but is never deleted, so its name stays on the
requests and notes it wrote; it can be switched back on. An admin cannot change their own
role or switch themselves off, so there is always at least one admin. If that ever goes wrong,
`pnpm admin:create --email ...` makes the account an active admin again.

Requests a team member entered show who did it: "Entered by Priya Sharma (staff)" on the
request and in its timeline, the first name next to the time in the list, a line on the board
card, and an "Entered by" column in the CSV export ("Client portal" for a request a client
sent from their portal, "Website" for the rest).

### Promo codes

Every account has a promo code of 4 or 5 letters or digits, made from the name when the
account is created: Priya Sharma gets PRIYA, or PRISH, PRIYS and so on if that is taken, and
a random pair after the first three letters once every combination is
(`src/features/team/promo-code.ts`). Admins can change a code under Manage on the Team page.

- Customers give the code on the quote form. It is checked on the server: an unknown code,
  or the code of a switched-off account, is pointed out so the customer can fix it or leave
  it empty. The request is credited to that team member (`referrer_id`) and keeps the code as
  given (`promo_code`), even if the code changes later.
- Each team member finds their code, and a link that fills it in, under Account.
- The request shows "Brought by Priya Sharma · code PRIYA"; the list shows the code next to
  the time, the board card says who brought it, the CSV has "Promo code" and "Brought by"
  columns, and dispatch's alert email names the code. Admins can credit a request to someone
  else (a customer who forgot the code) from the request itself, and filter the list by
  **Brought by** (anyone, a team member, or no code).
- The Team page shows how many requests each code brought, and how many went ahead
  (Quoted or Completed).

- **Requests**: one slim strip shows how many requests sit at each stage, what the quoted
  ones are worth, and the win rate; below it, search, a temperature dropdown and a
  **Filters** button whose panel holds the rest (received dates, pickup or delivery dates,
  from and to state, load type, price, sorting) and applies them together. The date range
  matches a request whose pickup or delivery falls inside it, search also finds a client's
  company, its addresses and a dedicated booking's load details, and "Not quoted yet"
  leaves out dedicated bookings, which never get a price. Dedicated bookings carry a
  **Dedicated** badge wherever requests are listed, and a registered client's company is
  marked with a building icon. Two views:
  - **List**: compact rows with page numbers and 25, 50 or 100 rows per page. Each row has a
    menu to call the customer or move the request to any stage, and tick boxes select rows
    to move several at once or export just those to CSV.
  - **Board**: a column per open stage (New, Contacted, Quoted). Each card moves on with one
    button (Mark contacted, Send quote, Delivered) or to any stage from its menu, and can be
    dragged between columns on a computer. Moving to Quoted asks for the price and the
    delivery date in the card (the date can stay empty when the request already has a pickup
    date); a dedicated booking is never asked, and its button reads "Mark booked". Quoted
    cards show whether the load is on a truck yet: kilograms still to place, or for a
    dedicated booking how many trucks it has.
- **Stages**: New, Contacted, Quoted, Completed, plus Lost and Spam. **Quoted means booked**
  (there is no separate Confirmed stage any more): a request can only be set to Quoted with
  its price and a pickup or delivery date, from the request's Status and quote box, the
  board or a bulk move (which leaves out, and counts, any request missing either). A
  dedicated booking needs neither and is Quoted from the start. The rule is
  `missingForQuoted()` in `src/features/quotes/status.ts`. Quoted requests are the ones that
  go on trucks.
- **Request panel**: clicking a request anywhere in the panel (a row, a board card, the
  fleet queue, a load on a truck) opens it in a side panel over the page instead of
  leaving it. The address changes, so Back or Escape closes it and a reload or shared link
  shows the full page. Built with an intercepting route (`@modal/(.)quotes/[id]`).
- **Request detail** (the panel, or the full page): the load and the customer, one-tap call, WhatsApp and email, the
  status, quoted amount, pickup date and delivery date (a dedicated booking has no price
  field), the trucks a quoted load is on, internal notes, and a timeline of every change,
  email and truck placement. The **Client** row shows the registered client the request is
  filed under and where its emails go; an admin can file it under a client, move it to
  another or unlink it there. A dedicated booking's trucks read "Whole truck", and its
  button stays "Add another truck" while it is Quoted.
- **Fleet**: every truck by number plate, grouped by payload, with its body length, tyres,
  driver and status (available, loading, on a trip, in maintenance). Trucks have no
  temperature of their own: any load can go on any truck. Each truck is drawn with a
  see-through box, its loads filling it in their temperature's colour (frozen blue, chilled
  cyan, ambient saffron) and the empty room left clear; past the payload the box keeps going
  and the excess is marked red, with "2,000 kg over" beside it. Each
  truck lists the loads on board with **Move** (to another truck) and **Remove** (back to
  the queue, still Quoted). Staff see every truck and how full it is, but only their own
  customers' loads in full: anyone else's shows as its weight and temperature ("Another
  customer"), and only that leaves the server. Each load and queue card shows its delivery
  date (or its pickup date when that is the only one known), flagged once the earlier of
  the two is today or past; the queue is in order of that earlier date.
  - **Dedicated bookings** take the whole truck. The picker asks for no weight and says
    whether each truck is empty or already has loads on board; dragging one onto a truck
    gives it the whole truck. On the truck it counts as the truck's full payload, read from
    the truck on the server and never taken from the browser. A booking can have several
    trucks, each of them once. It waits in the queue while it has no truck at all; after
    that, **Add another truck** on the request opens the picker for it.
  - Quoted requests waiting for a truck are listed beside the trucks. **Choose truck**
    opens a searchable list of every truck, grouped by payload: type a plate, driver, model
    or size. Set how much of the load goes (all of it by default, or part, to split it), and
    each truck shows what it carries (each load in its colour), what it would carry with
    this load, and whether it fits or by how much it goes over. The best fit (takes it all
    with the least room to spare) is pinned at the top as a suggestion. On a
    computer, a request can also be dragged onto a truck.
  - **Truck requests**: staff cannot place loads. On their quoted requests the button is
    **Request truck**, which opens the same list and sends an ask instead. Asks wait at the
    top of the fleet page, with a count on the Fleet link for admins, who see whether the
    load would fit and **Approve** (the load goes on, with every check a direct placement
    has, and the request's timeline says whose ask it was) or **Decline**. Staff can withdraw
    an ask still waiting, and see how their last week's asks were decided. What staff can
    ask for is what is left to place, less what their asks are already waiting for. A
    request that leaves Quoted drops its waiting asks.
  - **Live location**: each truck can keep its GPS tracker's share link. The truck card has
    a pin that opens it in a new tab, and the truck's sheet shows how old it is and takes a
    new one: such links last about two weeks, so after 14 days the pin gets an amber dot and
    the sheet says it has probably stopped working. The link goes into the email telling
    the customer their truck, and fills in the Send tracking link box.
  - **Start trip** when a loaded truck leaves. Its panel takes the tracking link, saves it
    on the truck and starts the trip; everyone with a load on board is then emailed that
    the truck is on the road (see Notifications), and the panel stays open to send the link
    on WhatsApp too. **End trip** asks first, then delivers everything on board and empties
    the truck; a request whose whole weight has been delivered is marked Completed, and a
    dedicated booking when none of its trucks is still out. Everyone whose load it delivered
    is then emailed that it has arrived.
- **Clients** (admins only): the companies the business delivers for. See Clients and the
  client portal below.
- **Website**: the editable content described above.

How the fleet rules work:

- The owner decides what goes where. Any load can go on any truck, and loads of different
  temperatures can share one. A truck can be loaded past its payload (the board shows by how
  much). Only a truck on a trip or in maintenance takes no new loads. A request never has
  more weight placed than it weighs.
- A load is on board until its trip ends. Marking a request Completed by hand delivers its
  loads too; moving it back to an earlier stage, or to Lost, takes them off their trucks.
- One truck can carry parts of the same request on different trips.
- A dedicated booking has no weight: on each of its trucks its load is that truck's payload
  (and follows the payload if the truck is edited, or the new truck's when it is moved). It
  has no "kg left to place". A dedicated booking whose only delivered truck is followed by
  taking its other truck off stays Quoted without being in the queue: the request itself
  points this out and offers another truck or Completed.
- Placing or moving a load locks the request and the truck in the database, so two people
  working at once cannot place more than a request weighs.
- Plates are stored without spaces (`DL01LA4521`) and shown as printed (`DL 01 LA 4521`).
  Bharat-series plates (`22 BH 1234 AA`) are accepted too.
- **Account**: your name, email and role, and changing your password. Doing so signs out
  your other devices.

The first admin account is created from the command line; after that, admins add everyone
else on the Team page:

```bash
pnpm admin:create --email owner@example.com --name "Owner Name"
```

Run the same command with an existing email to reset that password; the account also becomes
an active admin. To create an account on the production database, run it with `DATABASE_URL`
pointing there.

How sign-in is secured:

- Passwords are hashed with scrypt. Sessions are random tokens stored hashed in the
  database, held in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie, and last 14 days.
- Five wrong passwords from the same IP address lock that address out of the account for
  15 minutes. Wider limits per account and per address slow down distributed guessing.
- Every panel page, action and export checks the session, and the account's role and
  whether it is switched off, against the database itself. `src/proxy.ts` only gives
  signed-out visitors a fast redirect; it is not the security boundary.
- A switched-off account is told so only after the right password, so the message reveals
  nothing to someone guessing.
- **Forgot your password?** on the sign-in page emails a link to choose a new one. The page
  says the same thing whether or not the address has an account, and sends nothing to a
  switched-off one. A link works once, for 30 minutes; an account can have at most three
  open at a time. Using one signs the account in on that device and out everywhere else.
  Only a hash of the link's token is stored. Without email set up, an admin can still set a
  new password on the Team page.

## Clients and the client portal

A client is a company the business delivers for. It has one account with **one password**
and any number of email addresses (up to 10): any of them signs in, and every email about
the client's requests goes to all of them in one send.

### On the desk

**Clients** (admins only) lists every client with its contact, addresses, number of
requests, last sign-in and where its portal account stands: **Active**, **Invited, not yet
signed in** or **Switched off**. Staff do not see the page; they only meet clients in the
New request form's picker.

- **New client** takes the company's details (name, contact, mobile, optional GSTIN,
  address, city and state), one or more addresses and the team's own notes. Creating it
  emails **every address its own link** to choose the portal password, good for 7 days.
  Whoever opens their link first chooses the password; that ends the other links, and
  everyone then signs in with that password and their own address. The panel says which
  addresses were emailed and which failed.
- A client's page edits the details and notes, adds and removes addresses and picks the
  primary one (shown first and filled into forms), sends the portal link again to one
  address or all (the invitation until a password exists, a reset link after), and
  switches the account off or back on. It also lists the client's requests and has **New
  request for this client**.
- Adding an address to a client that already has a password sends nothing: a reset link
  would let the new address change the password everyone shares. Use "Send link" beside it.
- Removing an address signs out whoever used it and ends its links; the last address
  cannot be removed. Switching a client off signs it out everywhere and ends its links. It
  cannot sign in or ask for a link, but its requests and the emails about them carry on.
  Clients are never deleted.
- When a client is created, an address is added, or a client first sets a password,
  earlier requests sent from its addresses are filed under it, and each request's timeline
  says so.
- The team's notes about a client never leave the desk.

### The portal

`/client` is the clients' own side of the site, with its own sign-in (`/client/login`),
kept apart from the team's: another cookie, another sessions table, so one can never stand
in for the other. A sign-in lasts 30 days.

- **Register** (`/client/register`): company, contact name, Indian mobile and one address.
  The account is created without a password and the address is emailed the link that sets
  one. The page answers the same whether or not the address already has an account (an
  existing one is sent its own link instead), so it tells nobody which addresses do. A
  hidden field catches bots, and one connection can register 5 accounts an hour.
- **Forgot password** answers the same way for every address and emails a link that works
  once: for 30 minutes when it replaces a password, 7 days when the account never had one.
  An address can have at most 5 links open. Setting a password from any link ends every
  other link and sign-in of the account and signs that browser in.
- Sign-in gives the same "Incorrect email or password." for an unknown address, a wrong
  password and an account without a password yet, and is throttled like the team's.
  Attempts are counted under a key of their own per address, so a client and a team member
  with the same email never lock each other out; the wider limit per connection is shared
  by both. A switched-off account is told so only after the right password.
- **Overview**: how many requests are active, awaiting a quote, booked and delivered; the
  active shipments, each with its five steps (Received, Booked, Truck allotted, On the
  road, Delivered), truck, driver and a **Track live** button while the truck has a working
  link; the last six months by temperature band and the requests by status, each chart
  with its numbers as text; and the latest updates across all requests.
- **Requests**: every request, in tabs by status, searchable by reference or city, 10 to a
  page. A request's page shows its progress, load, both dates, quote, trucks (plate, size,
  driver and number while the load is on board, live location while the link works) and
  its updates.
- **New request**: the website's form with the client's details filled in, without the
  promo code and never dedicated. It is filed under the client and marked as sent from the
  portal; dispatch's alert says so. A client can send 20 an hour, and the same request sent
  twice within 15 seconds is stored once.
- **Account**: the company's details (the contact name and mobile are theirs to change;
  the rest is changed by the desk), the addresses that can sign in, and the password.
  Changing it signs out the account's other devices.

A client sees a request's stage in their own words: New is "Received", Contacted "In
review", Quoted "Booked", Completed "Delivered", Lost "Closed". Spam never shows.

What keeps the portal to a client's own data is `src/features/portal/data.ts`, and it keeps
three rules: every function finds out who is asking itself (`requireClient()`; none takes a
client's id); every query carries that client's id and "not spam" in its own `WHERE`, so
someone else's request is simply not found; and only the columns a client may see are
selected. Internal notes, the emails sent, who entered or brought a request, promo codes,
asks for a truck and other customers' loads never leave the database on this path. The
updates timeline is rebuilt from the few timeline entries a client may know of (status,
price, dates, a trip starting) and re-worded; anything that does not parse is dropped.

## Notifications

Email goes through [Resend](https://resend.com). Every email to a customer about a request
goes, in one send, to everyone `quoteRecipients()` (`src/features/clients/recipients.ts`)
lists: every address of the request's client, the primary first, and the address on the
request itself; or just that address when the request belongs to no client. The request's
timeline names them ("Quote emailed to a@x.in, b@x.in"). A client's emails carry an "Open
in your portal" button when they have no other. The site sends:

- **A new-request alert to dispatch** for every quote request. Replying to it writes to the
  customer. It says when the request came from the client portal or is a dedicated
  booking, and names the client.
- **A confirmation to the customer** with their reference and load.
  For a request a team member enters, the confirmation goes out only if they tick the box.
- **The quote to the customer** when a request becomes Quoted (booked): the price, the
  dates and everything about the load, with a line saying when the truck's details follow
  (the day before the next date, or as soon as a truck is allotted when that date is today
  or there is none).
- **The booking confirmation** for a dedicated booking, in place of both of the above: it
  is booked from the start and has no price.
- **The truck to the customer** the day before the earlier of the pickup and delivery
  dates still ahead, from 8 am India time (24 hours before an 8 am pickup): the truck's
  plate and size, the driver and their number, and the live location link if the truck has
  a working one, one email listing every truck when the load is split. A truck allotted
  later than that (the date is today, or tomorrow after 8 am) is announced straight away,
  so a delivery due today is emailed the moment its truck is allotted; so is a request
  with no dates at all. A request whose dates have all passed gets none. A new pickup or
  delivery date, or a load moved to another truck, sends it again. The rule is
  `noticeDate()` and `isTruckNoticeDue()` in `src/features/fleet/tracking.ts`.
  The morning run is a Vercel cron job (`vercel.json`, 3:00 UTC) calling
  `/api/cron/truck-notices`, which only answers to Vercel's `CRON_SECRET`. On the Hobby plan
  a cron job runs once a day at most, at some point within its hour, in UTC, and only on the
  production deployment, so the emails go out between 8:30 and 9:30 am India time. A failed
  run is not retried by Vercel; any notice not sent is tried again on the next run or the
  next truck allotted. To send the due ones by hand:
  `curl -H "Authorization: Bearer $CRON_SECRET" https://bharatreefer.com/api/cron/truck-notices`.
- **On the road** to everyone with a load on a truck when its trip starts: the plate, the
  driver and their number, and the live location link as the button when the truck has a
  working one (without a link the email still goes). One email per request, noted on its
  timeline. A load told this way is not sent the truck email afterwards.
- **Delivered** to everyone whose load a truck delivered when its trip ends: the truck and
  the time, with the portal as the button for a client. "Delivered" when the whole request
  has arrived, "Part delivered" while more of it is still on another truck or waiting for
  one. One email per request, noted on its timeline.
- **The tracking link** to the customers on a truck, whenever an admin sends it from the
  fleet page (Send tracking link), as often as needed. A link that was emailed is also
  saved on the truck, so the panel and the portal show the one the customers were sent.
- **Portal links to clients**: the invitation that sets a new account's password, and the
  link that replaces a forgotten one.
- **Password reset links** to team members who use "Forgot your password?".

To turn it on:

1. Create a Resend account. Under Domains, add the domain you will send from (for example
   `bharatreefer.com`) and add the DNS records Resend lists at your DNS provider. Wait
   until the domain shows as verified.
2. Under API Keys, create a key with sending access, limited to that domain.
3. Set `RESEND_API_KEY` to the key and `EMAIL_FROM` to a sender on the verified domain, such
   as `Bharat Reefer <desk@bharatreefer.com>`, in `.env` and in the hosting dashboard. Set
   `NEXT_PUBLIC_SITE_URL` to the live origin too: the links in the emails are built from it.
4. In the admin panel, under Business details, set "Alerts go to" if alerts should go
   somewhere other than the public email.

Until the key is set nothing is sent; each email is written to the server log instead, and
in development the password reset link, and every client's invite or reset link, is printed
there so the flows can be tried. A failed
send never affects the customer's request, and shows up in that request's timeline.

WhatsApp links use the WhatsApp number from Business details. Leave it empty to hide them.
In the admin panel, the WhatsApp button on a request opens a chat with that customer with
a message already written, including the quote once one is entered.

## Deployment

The app runs on any Node host; Vercel with a Neon database is the intended setup.

- Set the environment variables above in the hosting dashboard.
- Run `pnpm db:deploy` against the production database before the first release and after
  any schema change.
- The live site and `.env` share one Neon database, so a schema change reaches the live
  site the moment it is applied, before its code is deployed. Keep the two in step: apply a
  migration, then push the code that uses it straight away, and don't run `pnpm db:seed`
  (or otherwise write new values, such as a new truck status) until that code is live.
  Older code fails on values it does not know: on 15 October the Fleet page broke on the
  live site because a seeded truck was "on trip" before the code that knows trips was
  deployed. Changes that remove things (a column, an index) go in a later migration, after
  the code that stops using them is live.
- Create the first admin account with `pnpm admin:create` (see The panel).
- The roles migration (`20261015180000_team_roles`) only adds columns and is safe to apply
  before its code is deployed. It makes every existing account an admin; accounts created
  afterwards default to staff. Apply it, then deploy.
- The password reset migration (`20261024120000_password_reset`) only adds a table and is
  safe to apply before its code is deployed.
- The promo code migration (`20261026120000_promo_codes_load_requests`) gives every existing
  account a code from its first name and adds the truck requests table. Apply it right
  before deploying, and do not create accounts in between: the code before it creates
  accounts without a promo code, which this migration makes required.
- The clients migration (`20261207120000_clients_portal_dedicated_delivery`) only adds
  (tables, optional columns, two timeline entry types) and lets a request's weight be
  empty, which only a dedicated booking uses. Apply it right before deploying the code
  that goes with it: that code reads the new columns on every request and fleet page, and
  the older code cannot read a request without a weight, which appears as soon as the desk
  books a dedicated truck. `NEXT_PUBLIC_SITE_URL` must be set in production (the links
  clients set their password with are built from it), and the Resend domain verified,
  since invitations go to the clients' own addresses.
- The database must be reachable during `next build`, because the public page prerenders
  with the content from it.
- Serve the site over HTTPS. The admin session cookie is `Secure` in production and
  browsers will not send it over plain HTTP.
- Rate limiting and login throttling read the client IP from `x-forwarded-for`. Vercel sets
  it. Behind your own proxy, make sure the proxy sets that header and strips any value sent
  by the client.
- `vercel.json` runs the server code in Singapore (`sin1`), next to the Neon database in
  `ap-southeast-1`. Every admin page makes several database round trips, so functions in
  another region (Vercel's default is Washington, D.C.) make every page about a second
  slower. If the database moves, move this with it.

## Notes for contributors

- This is Next.js 16 with Cache Components. Read the guides bundled in
  `node_modules/next/dist/docs/` before changing rendering or caching behaviour. Pages are
  prerendered, so a Server Component may not read the current time or request data unless
  it sits behind `<Suspense>`.
- Error boundaries receive `retry`, not `reset`.
- Prisma is pinned to 7.x because the `latest` tag on npm currently points at an 8.0
  release candidate. In 7.10 the CLI reads `prisma7.config.ts`, not `prisma.config.ts`.
- The generated Prisma client (`src/generated/prisma`) is not committed. `pnpm install`
  regenerates it.
- The database connection follows `DATABASE_URL`: when `next dev` reloads `.env` (for
  example after switching from a local database to Neon) the next request uses the new
  database, no restart needed. In development, a failed sign-in logs to the terminal
  whether the account was missing or the password wrong, and which database was checked;
  `pnpm admin:create` prints which database it wrote to.
- Prisma's Postgres adapter reads and writes timestamps as UTC and is only correct when the
  database session time zone is UTC. A migration pins the database to UTC and
  `/api/health` fails if it is anything else. If you write raw SQL, do not `SET TIME ZONE`.
- Next.js keeps up to three recently visited pages mounted but hidden. Do not give elements
  fixed `id`s in components that can appear on more than one page (use `useId`).
- React resets a `<form>` after its `action` runs. Forms that must keep what was typed, or
  that mirror server data, submit from `onSubmit` instead (see `ActionForm` and the quote
  form).
- Design tokens live in `src/app/globals.css`. The `short` variant applies on wide screens
  under 800px tall, where the quote card tightens its spacing. If you add a field to the
  card, re-check that it still fits at 1280×720 (the browser checks in the scratch scripts
  measured the card at four sizes). The card's weight, pickup date and delivery date are
  three across in one row, each about 150px wide on a laptop: re-measure if that row
  changes.
- Side panels are `Sheet` / `RouteSheet` (`src/components/admin/sheet.tsx`); their
  placement, motion, backdrop and scroll lock are the "Side panels" block in
  `globals.css`. `SHEET_EXIT_MS` in `sheet-parts.ts` and the 220ms in that block must match
  (a test checks). Panels closed by their page slide away only where the browser supports
  `overlay`; elsewhere they disappear at once. Give a panel a text `title` with `eyebrow`
  and `description` rather than a hand-built heading, wrap its blocks in `SheetSection`,
  and mark a field `data-autofocus` to start the keyboard there (`autoFocus` cannot work
  for content that arrives with the panel).
- The client portal reads the desk's timeline wording. `src/features/portal/timeline.ts`
  parses "Status changed from X to Y", "Quote set to …", "Pickup set for …", "Delivery
  moved from … to …", "On the road: …" and their variants, written in
  `src/features/quotes/admin.ts` and `src/features/fleet/data.ts`. Changing one of those
  sentences silently drops that entry from the portal; `timeline.test.ts` pins the exact
  strings, so change both together.
- The portal mirrors the desk's caching: its reads are `"use cache: private"` under
  `CLIENT_PAGE_CACHE` and the `client-data` tag, and its saves call `refreshClientData()`.
- Date filters in the admin panel are calendar days in India time; `startOfDayInIndia` in
  `src/lib/dates.ts` turns them into the UTC instants the database compares against.
- **Why switching admin pages is instant.** The admin data functions and the session check
  use `"use cache: private"`: nothing is stored on the server, but the browser keeps each
  rendered page for 30 seconds (`ADMIN_PAGE_CACHE`). The main menu and the list/board
  switch use `<Link prefetch>`, so those pages are fetched whole, data included, as soon
  as the panel loads; rows, cards and filter links do the same on hover or touch
  (`IntentLink`). Measured in a production build: 10 to 65 ms per switch, against 200 to
  330 ms before.
- Every admin save calls `refreshAdminData()`, which expires the `admin-data` cache tag and
  refreshes the page. Without the tag, the refreshed page would show the data from before
  the save. Pages also refetch when you come back to the tab after 30 seconds away
  (`RefreshWhenVisible`), so new requests show up.
- Admin pages set `export const instant = false`: they render complete, with no skeletons.
  A thin bar at the top and a line under the clicked link show progress on the rare
  switch that is not prefetched.
- The filters apply as you change them (dates shortly after typing stops); the results
  stay on screen, dimmed, while the next ones load. Filter fields are wrapped in their
  labels rather than tied by `id`, because Next.js keeps recent pages mounted and the list
  and board views would otherwise share ids.
- The database pool keeps connections for 5 minutes and opens six when the app starts: a
  new connection to Neon costs about 650 ms, a query about 95 ms. Idle connections are
  probed every 10 seconds and replaced after 5 minutes, and a query gives up after 20
  seconds; without this, a connection dropped by the network (a router, a hotspot, a
  change of network) made the next page hang for 30 seconds or more.
- `sslmode=require` in a connection string is rewritten to `verify-full`, which is what the
  pg driver already does, to stop its warning on every connection.
- `next dev` keeps `use cache` results in memory across code changes. If you change the
  shape of `SiteContent`, restart the dev server. A new build always starts fresh.
- In `next dev`, a role change, sign-out or switched-off account can take one extra page load
  to show, because the dev server reuses `use cache: private` results. A production build
  checks the session on every request (measured with `next start`).
- In production a redirect thrown inside a page (signed out, or staff on an admin page) is
  streamed: the response is a 200 whose shell holds no private data, and the browser follows
  the redirect as it loads.

## Roadmap

- **Phase 1 (done): foundation and public quote flow.**
- **Phase 2 (done): admin panel.** Sign-in, the requests inbox with search, filters and CSV
  export, the status pipeline, quoted amounts, internal notes and a timeline per request.
- **Phase 3 (done): notifications.** Email to dispatch on every new request, a confirmation
  to the customer, and click-to-WhatsApp in both directions.
- **Phase 4 (done): content the business can edit.** Business details, page text,
  temperature bands, fleet and photos managed from the admin panel; the public site
  redesigned as a brand column beside a single quote card, in the logo's colours; date,
  route, load and price filters in the admin inbox.
- **Operations update (done).** The fleet panel with trucks by number plate and load
  placement, the pipeline strip and board for requests, section switches, ordering and
  headings, the announcement bar, routes (beta), sample data (`pnpm db:seed`), and faster
  page switches in the admin panel.
- **Fleet and speed update (done).** Trucks with length and tyres; choosing
  trucks from a searchable list, splitting and moving loads, overweight shown in red;
  trips that deliver loads and complete requests; prefetched admin pages; filters that
  apply as you change them; a hardened database pool; functions next to the database.
- **Team update (done).** The panel moved to `/desk`; admin and staff roles; the Team page
  for creating accounts, changing roles, resetting passwords and switching accounts off;
  requests entered for customers, marked with who entered them.
- **Promo code update (done).** A promo code per team member that customers give on the
  quote form; staff see only the requests their code brought in or they entered; the fleet
  shows staff every truck but only their own loads in full, and their asks for a truck wait
  for an admin's approval.
- **Client portal update (done).** Client accounts with several addresses and one
  password, created on the desk or by registering; the portal with an overview, requests,
  trucks, live tracking and new requests; requests filed under clients, with every email
  going to all their addresses; dedicated bookings (a whole truck, no weight or price);
  delivery dates beside pickup dates; the on-the-road email when a trip starts; refined
  side panels.
- **Phase 5: launch.** Neon and Vercel production setup, the domain, error monitoring,
  analytics, CAPTCHA if spam appears, backups, and a pre-launch checklist.
