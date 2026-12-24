import { z } from "zod";
import { emailSchema } from "@/lib/validation/auth";

/** The newsletter sign-up form. The database checks the address again and limits how often it can be tried. */
export const newsletterSignupSchema = z.object({ email: emailSchema });

/** The token in a confirmation or unsubscribe link: 64 hex characters. */
export const newsletterToken = z.string().trim().regex(/^[0-9a-f]{64}$/, "This link is not valid");
export const newsletterTokenSchema = z.object({ token: newsletterToken });

/** ?token=… on the confirm and unsubscribe pages; anything else reads as no token. */
export const newsletterLinkQuery = z.object({ token: newsletterToken.optional().catch(undefined) });
