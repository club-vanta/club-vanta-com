import { env } from "cloudflare:workers";
import type { PublicAlter } from "./alters";
import { withExcerpt } from "./excerpts";
import { getAlters, type AltersSource } from "./get-alters";
import { cacheSnapshotStore } from "./snapshot-cache";

/** The alters for a page, with the Worker's config and cache. */
export async function loadAlters(
  now: Date,
): Promise<{ alters: PublicAlter[]; source: AltersSource }> {
  const { alters, source } = await getAlters({
    fetchImpl: fetch,
    store: cacheSnapshotStore(caches.default),
    apiUrl: env.ALTERS_API_URL,
    freshSeconds: Number(env.ALTERS_FRESH_SECONDS),
    timeoutMs: 2500,
    now,
  });
  return { alters: alters.map(withExcerpt), source };
}
