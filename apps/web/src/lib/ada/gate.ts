import "server-only";
import { ADA_BURST, ADA_BURST_BUCKET, ADA_DAY_BUCKET, dailyLimit, tutorHourLimit } from "./limits";
import type { AdaDb } from "./tools";
import type { AdaAudience } from "./types";

// What every model call of Ada's passes first: the owner's switch and the limits (docs/ada.md, "Limits").

/** True when the owner's AI switch (Admin > Agent team, the tutor) is on. Off or unreadable: no model calls. */
export async function ownerSwitchOn(db: AdaDb): Promise<boolean> {
  const { data, error } = await db.rpc("learn_tutor_enabled");
  return !error && data === true;
}

/** False when the person is over a limit. Fails open, like every other limit on the site. */
export async function withinLimits(db: AdaDb, audience: AdaAudience): Promise<"ok" | "burst" | "hour" | "day"> {
  const burst = await db.rpc("check_rate_limit", { _bucket: ADA_BURST_BUCKET, _max: ADA_BURST.max, _window_seconds: ADA_BURST.windowSeconds });
  if (!burst.error && burst.data === false) return "burst";
  const h = tutorHourLimit();
  const hour = await db.rpc("check_rate_limit", { _bucket: h.bucket, _max: h.max, _window_seconds: h.windowSeconds });
  if (!hour.error && hour.data === false) return "hour";
  const day = await db.rpc("check_rate_limit", { _bucket: ADA_DAY_BUCKET, _max: dailyLimit(audience), _window_seconds: 86_400 });
  if (!day.error && day.data === false) return "day";
  return "ok";
}
