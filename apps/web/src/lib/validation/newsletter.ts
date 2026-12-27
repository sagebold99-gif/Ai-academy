import { z } from "zod";
import { emailSchema } from "@/lib/validation/auth";

const checkbox = z.preprocess((v) => v === "on" || v === "true", z.boolean());

/**
 * The newsletter sign-up form. The database checks the address again and limits how often it can be tried.
 * `offers` is the unticked box "Also email me when courses are on offer": true only when the person ticked it.
 */
export const newsletterSignupSchema = z.object({ email: emailSchema, offers: checkbox });

/** The token in a confirmation or unsubscribe link: 64 hex characters. */
export const newsletterToken = z.string().trim().regex(/^[0-9a-f]{64}$/, "This link is not valid");
export const newsletterTokenSchema = z.object({ token: newsletterToken });

/** ?token=… on the confirm and unsubscribe pages; anything else reads as no token. */
export const newsletterLinkQuery = z.object({ token: newsletterToken.optional().catch(undefined) });
