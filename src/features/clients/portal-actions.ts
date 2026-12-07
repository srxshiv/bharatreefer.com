"use server";

import { headers } from "next/headers";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { LOCKOUT_MINUTES, clearFailedLogins, isLoginBlocked, recordFailedLogin } from "@/features/auth/throttle";
import { getSiteContent } from "@/features/content/data";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/password";
import { PASSWORD_MAX_LENGTH } from "@/lib/password-policy";
import { formatIndianMobile } from "@/lib/phone";
import { clientIp, hashIp } from "@/lib/request";
import { CLIENT_HOME, CLIENT_LOGIN_PATH } from "./cookie";
import { clientDestinationFromReferer } from "./next-path";
import {
  clientEmailSchema,
  clientProfileSchema,
  fieldErrorsOf,
  newPasswordProblem,
  registerClientSchema,
  type RegisterField,
} from "./schema";
import {
  createClientSession,
  destroyAllClientSessions,
  destroyClientSession,
  refreshClientData,
  requireClient,
} from "./session";
import { findClientLink, redeemClientLink, sendClientLink, sendLinkToAddress } from "./tokens";

// What a client can do about their own account: sign in and out, register, ask for a link,
// choose a password, and change their password and contact details once signed in. These are
// public endpoints. Every one validates what it is sent, and the signed-in ones read the
// client from the session, never from the browser.

export type ClientAuthState = {
  error?: string;
  success?: string;
  /** The email that was submitted, so the form can keep it after a failed attempt. */
  email?: string;
};

export type ClientProfileState = {
  error?: string;
  success?: string;
};

export type RegisterState =
  | { status: "idle" }
  | { status: "error"; message?: string; fieldErrors?: Partial<Record<RegisterField, string>> }
  /** Said whether or not an account was created, so it tells nobody which addresses have one. */
  | { status: "success"; email: string };

const INVALID_CREDENTIALS = "Incorrect email or password.";
const EXPIRED_LINK = "This link has expired or was already used. Ask for a new one.";

/** Postgres unique-constraint violation, as reported by Prisma. */
const UNIQUE_VIOLATION = "P2002";

/** New accounts one IP address may register inside the window. */
const SIGNUP_LIMIT = 5;
const SIGNUP_WINDOW_MS = 60 * 60 * 1000;

/** Hidden field real visitors never fill in. Named so that browsers do not autofill it. */
const HONEYPOT_FIELD = "portal_ref";

/**
 * Login attempts are counted in the same table as the desk's, under a key no desk account can
 * have, so a client and a team member with the same address never lock each other out.
 */
function throttleKey(email: string): string {
  return `client:${email}`;
}

// Verified against when the email is unknown or has no password yet, so every rejection takes
// as long as a wrong password and the response time does not reveal which emails exist.
let decoyHash: Promise<string> | undefined;

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

async function requestIpHash(): Promise<{ requestHeaders: Headers; ipHash: string | null }> {
  const requestHeaders = await headers();
  const ip = clientIp(requestHeaders);
  return { requestHeaders, ipHash: ip ? hashIp(ip) : null };
}

/** Signs a client in with any of their addresses and the account's one password. */
export async function clientLogin(_previous: ClientAuthState, formData: FormData): Promise<ClientAuthState> {
  const email = text(formData, "email").trim().toLowerCase();
  const password = text(formData, "password");

  if (!email || !password) return { error: "Enter your email and password.", email };
  if (email.length > 254 || password.length > PASSWORD_MAX_LENGTH) return { error: INVALID_CREDENTIALS };

  const { requestHeaders, ipHash } = await requestIpHash();
  const key = throttleKey(email);
  if (await isLoginBlocked(key, ipHash)) {
    return { error: `Too many attempts. Try again in ${LOCKOUT_MINUTES} minutes.`, email };
  }

  const address = await db().clientEmail.findUnique({
    where: { email },
    select: { client: { select: { id: true, passwordHash: true, disabledAt: true } } },
  });
  const account = address?.client;
  decoyHash ??= hashPassword(crypto.randomUUID());
  const passwordMatches = await verifyPassword(password, account?.passwordHash ?? (await decoyHash));

  // An unknown address, an account that never set a password and a wrong password all get the
  // same answer.
  if (!account || !account.passwordHash || !passwordMatches) {
    await recordFailedLogin(key, ipHash);
    if (process.env.NODE_ENV !== "production") {
      console.warn(
        !account
          ? `[client] No client has the address ${email}.`
          : !account.passwordHash
            ? `[client] The client with ${email} has not set a password yet. Send them the portal link from the desk.`
            : `[client] Wrong password for ${email}.`,
      );
    }
    return { error: INVALID_CREDENTIALS, email };
  }

  await clearFailedLogins(key, ipHash);
  // Said only to someone who knows the password, so it reveals nothing to a guesser.
  if (account.disabledAt) {
    const { business } = await getSiteContent();
    return {
      error: `This account has been switched off. Call us on ${formatIndianMobile(business.phone)} to turn it back on.`,
      email,
    };
  }

  await createClientSession(account.id, email);
  redirect(clientDestinationFromReferer(requestHeaders.get("referer")));
}

export async function clientLogout(): Promise<void> {
  await destroyClientSession();
  // Drops the portal pages this browser has cached or prefetched along with the session.
  refresh();
  redirect(CLIENT_LOGIN_PATH);
}

/**
 * Registers a business for the portal: creates its account without a password and emails the
 * link that sets one. If the address already has an account nothing is created, and that
 * address is sent its own link instead. The reply is the same either way.
 */
export async function registerClient(formData: FormData): Promise<RegisterState> {
  const parsed = registerClientSchema.safeParse({
    companyName: text(formData, "companyName"),
    contactName: text(formData, "contactName"),
    phone: text(formData, "phone"),
    email: text(formData, "email"),
  });
  if (!parsed.success) {
    return {
      status: "error",
      message: "Please check the highlighted fields.",
      fieldErrors: fieldErrorsOf<RegisterField>(parsed.error),
    };
  }
  const { email, ...details } = parsed.data;
  const done: RegisterState = { status: "success", email };

  // Bots that fill every field get the usual answer and nothing is stored or sent.
  if (formData.get(HONEYPOT_FIELD)) return done;

  try {
    const { ipHash } = await requestIpHash();
    // Checked before the address is looked up, so the limit says nothing about any address.
    if (ipHash) {
      const recent = await db().client.count({
        where: { signupIpHash: ipHash, createdAt: { gte: new Date(Date.now() - SIGNUP_WINDOW_MS) } },
      });
      if (recent >= SIGNUP_LIMIT) {
        const { business } = await getSiteContent();
        return {
          status: "error",
          message: `Several accounts were registered from this connection in the last hour. Try again later, or call us on ${formatIndianMobile(business.phone)}.`,
        };
      }
    }

    const existing = await db().clientEmail.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      after(() => sendLinkToAddress(email));
      return done;
    }

    let id: string;
    try {
      ({ id } = await db().client.create({
        data: {
          ...details,
          source: "SELF",
          signupIpHash: ipHash,
          emails: { create: { email, isPrimary: true } },
        },
        select: { id: true },
      }));
    } catch (error) {
      // The address was registered in the same moment (a double submit, usually).
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION) {
        after(() => sendLinkToAddress(email));
        return done;
      }
      throw error;
    }

    after(async () => {
      await sendClientLink(id, email, { by: "self" });
    });
    return done;
  } catch (error) {
    console.error("[client] Could not register a client", error);
    const { business } = await getSiteContent();
    return {
      status: "error",
      message: `We could not set up your account just now. Please try again, or call us on ${formatIndianMobile(business.phone)}.`,
    };
  }
}

/**
 * Emails a link to choose a password: a reset, or the invitation again for an account that
 * never set one. The reply is the same whether or not the address has an account.
 */
export async function requestClientPasswordReset(
  _previous: ClientAuthState,
  formData: FormData,
): Promise<ClientAuthState> {
  const raw = text(formData, "email").trim().toLowerCase();
  if (!raw) return { error: "Enter your email." };
  const parsed = clientEmailSchema.safeParse(raw);
  if (!parsed.success) return { error: "Enter a valid email address.", email: raw.slice(0, 254) };
  const email = parsed.data;

  after(() => sendLinkToAddress(email));
  return {
    success: `If ${email} is on a client account, a link to choose a password is on its way. Check your spam folder too.`,
    email,
  };
}

/** Sets the account's password from an emailed link, then signs the client in on this device. */
export async function setClientPassword(_previous: ClientAuthState, formData: FormData): Promise<ClientAuthState> {
  const token = text(formData, "token");
  const next = text(formData, "newPassword");
  const confirmation = text(formData, "confirmPassword");

  if (!(await findClientLink(token))) return { error: EXPIRED_LINK };
  const problem = newPasswordProblem(next, confirmation);
  if (problem) return { error: problem };

  const account = await redeemClientLink(token, await hashPassword(next));
  if (!account) return { error: EXPIRED_LINK };

  await createClientSession(account.clientId, account.email);
  redirect(CLIENT_HOME);
}

/** Changes the signed-in client's password. Signs the account out on every other device. */
export async function changeClientPassword(
  _previous: ClientAuthState,
  formData: FormData,
): Promise<ClientAuthState> {
  const client = await requireClient();

  const current = text(formData, "currentPassword");
  const next = text(formData, "newPassword");
  const confirmation = text(formData, "confirmPassword");

  if (!current || !next) return { error: "Fill in every field." };
  if (current.length > PASSWORD_MAX_LENGTH) return { error: "Your current password is incorrect." };
  const problem = newPasswordProblem(next, confirmation);
  if (problem) return { error: problem };
  if (next === current) return { error: "Choose a password you have not just used." };

  const account = await db().client.findUnique({ where: { id: client.id }, select: { passwordHash: true } });
  if (!account?.passwordHash || !(await verifyPassword(current, account.passwordHash))) {
    return { error: "Your current password is incorrect." };
  }

  const passwordHash = await hashPassword(next);
  await db().$transaction([
    db().client.update({ where: { id: client.id }, data: { passwordHash } }),
    // A reset link asked for before the change must not be able to undo it.
    db().clientToken.deleteMany({ where: { clientId: client.id } }),
  ]);
  await destroyAllClientSessions(client.id, true);

  return { success: "Password changed. Other devices have been signed out." };
}

/** Saves the contact person and mobile number a client keeps on their own account. */
export async function updateClientProfile(formData: FormData): Promise<ClientProfileState> {
  const client = await requireClient();

  const parsed = clientProfileSchema.safeParse({
    contactName: text(formData, "contactName"),
    phone: text(formData, "phone"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  await db().client.update({ where: { id: client.id }, data: parsed.data });
  refreshClientData();
  return { success: "Saved." };
}
