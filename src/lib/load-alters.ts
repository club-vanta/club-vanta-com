import { env } from "cloudflare:workers";
import type { PublicAlter } from "./alters";
import { withExcerpt } from "./excerpts";
import { getAlters } from "./get-alters";
import { cacheSnapshotStore } from "./snapshot-cache";

/** The alters for a page, with the Worker's config and cache. */
export async function loadAlters(now: Date): Promise<PublicAlter[]> {
  const { alters } = await getAlters({
    fetchImpl: fetch,
    store: cacheSnapshotStore(caches.default),
    apiUrl: env.ALTERS_API_URL,
    freshSeconds: Number(env.ALTERS_FRESH_SECONDS),
    timeoutMs: 2500,
    now,
  });
  return alters.map(withExcerpt);
}
