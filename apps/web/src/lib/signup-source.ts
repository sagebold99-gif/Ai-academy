import "server-only";
import { parseSource } from "@/lib/source-cookie";

/**
 * Sign-up source: records which campaign link a signed-in person first arrived with. The database function
 * public.learn_note_source keeps the first call and ignores later ones. It is typed here, on top of the generated
 * types, until `supabase gen types` lists it (then move it into database.types.ts).
 */
type RpcError = { code?: string; message?: string };
type SourceFunctions = {
  learn_note_source: {
    args: { _source: string; _medium: string | null; _campaign: string | null; _landing: string | null };
    returns: null;
  };
};
type RpcClient = { rpc: (fn: string, args: object) => PromiseLike<{ data: unknown; error: RpcError | null }> };

/** Calls the function above with its own argument types, on any Supabase client. */
export async function sourceRpc<K extends keyof SourceFunctions>(
  client: unknown,
  fn: K,
  args: SourceFunctions[K]["args"],
): Promise<{ error: RpcError | null }> {
  const { error } = await (client as RpcClient).rpc(fn, args);
  return { error };
}

/**
 * What to do with the aia_src cookie for a signed-in person:
 *  - "invalid": the value isn't one we wrote. Nothing is saved; the cookie can go.
 *  - "saved": the database took it (or already had one). The cookie can go.
 *  - "failed": the database call didn't work, for example because the function isn't there yet. Nothing breaks and
 *    the cookie stays, so the next visit tries again.
 */
export async function noteSignupSource(client: unknown, cookieValue: string | undefined): Promise<"invalid" | "saved" | "failed"> {
  const parsed = parseSource(cookieValue);
  if (!parsed) return "invalid";
  try {
    const { error } = await sourceRpc(client, "learn_note_source", {
      _source: parsed.source, _medium: parsed.medium, _campaign: parsed.campaign, _landing: parsed.landing,
    });
    return error ? "failed" : "saved";
  } catch {
    return "failed";
  }
}
