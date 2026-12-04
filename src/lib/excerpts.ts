import type { PublicAlter } from "./alters";

/**
 * Excerpts chosen by hand, keyed by the last part of the mazmo post URL.
 * The backend takes the first paragraph of each post, and for some posts
 * that is a notice instead of something about the alter. Each text here is
 * copied word for word from a later line of the same post.
 */
const EXCERPTS: Record<string, string> = {
  // Full Contact: the post opens with "LEAN TODO, INFORMACIÓN IMPORTANTE...".
  "alter-la-vuelta-san-telmo-0wj51wqghew":
    "Esta vez, Club Vanta entra en Full Contact.",
};

function postId(mazmoUrl: string): string {
  return mazmoUrl.replace(/\/+$/, "").split("/").at(-1) ?? "";
}

/** The alter with its hand-picked excerpt, when there is one. */
export function withExcerpt(alter: PublicAlter): PublicAlter {
  const excerpt = EXCERPTS[postId(alter.mazmo_url)];
  return excerpt ? { ...alter, excerpt } : alter;
}
