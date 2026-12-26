import type { IncomingHttpHeaders } from "node:http";

/**
 * Only Sestante's own page may turn the service off. Another site open in the same browser cannot add the header without
 * asking first, which this server never grants; a name pointed at this machine by others does not pass for localhost.
 */
export function mayStop(onDemand: boolean, headers: IncomingHttpHeaders) {
  return onDemand && headers["x-sestante"] === "spegni" && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(headers.host ?? "");
}
