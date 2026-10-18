import { HOLD_STATUS_UNAVAILABLE } from "./copy.ts";
import type { TombstoneLog } from "./deletion-log.ts";
import { SupportTransitionError } from "./lifecycle.ts";

const reportUnavailable = () => console.error("[support-admin] deletion-log-unavailable");

/** Unknown is distinct from a successful read with no hold copies. Never log the raw error. */
export async function loadHoldStatus<T>(read: () => Promise<T>): Promise<{ available: true; value: T } | { available: false; value: undefined }> {
  try {
    return { available: true, value: await read() };
  } catch {
    reportUnavailable();
    return { available: false, value: undefined };
  }
}

/** Check before any hold mutation (including review). Sanitize later database failures too. */
export async function requireAvailableHoldLog(createLog: () => TombstoneLog, issueId: string): Promise<TombstoneLog> {
  let reported = false;
  async function guard<T>(work: () => T | Promise<T>): Promise<T> {
    try {
      return await work();
    } catch {
      if (!reported) reportUnavailable();
      reported = true;
      throw new SupportTransitionError(HOLD_STATUS_UNAVAILABLE);
    }
  }
  const log = await guard(createLog);
  const guarded: TombstoneLog = {
    getHold: (id) => guard(() => log.getHold(id)),
    putHold: (id, copy) => guard(() => log.putHold(id, copy)),
    deleteHold: (id) => guard(() => log.deleteHold(id)),
    liftHold: (id, at) => guard(() => log.liftHold(id, at)),
    listHolds: () => guard(() => log.listHolds()),
    write: (t) => guard(() => log.write(t)),
    list: () => guard(() => log.list()),
    hasAccount: (uid) => guard(() => log.hasAccount(uid)),
  };
  await guarded.getHold(issueId);
  return guarded;
}
