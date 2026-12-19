"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { action } from "@/lib/action";
import { certificateCode } from "@/lib/validation/builder";

/** Public lookup: validates the code's shape, then opens its verification page. */
export const lookupCertificate = action({ schema: z.object({ code: certificateCode }), roles: "public" }, async ({ code }) => {
  redirect(`/certificates/${code}`);
});
