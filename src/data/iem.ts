// Iowa Environmental Mesonet (IEM): radar tiles, station observations, storm cells, and storm reports.
//
// At the end of 2026 the service moved from mesonet.agron.iastate.edu to iem.weather.im. The old
// address answers with a redirect that browsers refuse to follow for data requests, so the address
// must be right here. Both are listed, newest first: a data request that fails on one is tried on
// the next, which keeps the app working if the service moves back or the new address has an outage.

export const IEM_HOSTS = ["https://iem.weather.im", "https://mesonet.agron.iastate.edu"];

/** Address used for map tiles, which cannot be retried per request. */
export const IEM = IEM_HOSTS[0];

/**
 * Fetch JSON from the service at `path` (beginning with "/"), trying each known address in turn.
 * Throws the last error if none answers.
 */
export async function iemJson(path: string, init?: RequestInit, hosts: string[] = IEM_HOSTS): Promise<unknown> {
  let last: unknown = new Error("No Mesonet address configured");
  for (const host of hosts) {
    try {
      const res = await fetch(`${host}${path}`, init);
      if (!res.ok) throw new Error(`Mesonet returned ${res.status}`);
      return await res.json();
    } catch (e) {
      last = e; // a blocked redirect, an outage, or a bad response: try the next address
    }
  }
  throw last;
}
