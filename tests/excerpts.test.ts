import { describe, expect, it } from "vitest";
import { withExcerpt } from "../src/lib/excerpts";
import type { PublicAlter } from "../src/lib/alters";

function alter(mazmo_url: string): PublicAlter {
  return {
    short_name: "A la vuelta san telmo",
    title: "Alter a la vuelta san telmo",
    date: "2026-06-18T23:30:00Z",
    mazmo_url,
    cover_url: null,
    excerpt: "LEAN TODO",
    id: null,
    accepts_registrations: false,
  };
}

describe("withExcerpt", () => {
  it("replaces the excerpt of a post that has one chosen by hand", () => {
    const url =
      "https://mazmo.net/+eventos-reuniones-argentina/alter-la-vuelta-san-telmo-0wj51wqghew";
    expect(withExcerpt(alter(url)).excerpt).toBe(
      "Esta vez, Club Vanta entra en Full Contact.",
    );
    expect(withExcerpt(alter(`${url}/`)).excerpt).toBe(
      "Esta vez, Club Vanta entra en Full Contact.",
    );
  });

  it("keeps every other alter as it is", () => {
    const a = alter("https://mazmo.net/+eventos-reuniones-argentina/otro-1");
    expect(withExcerpt(a)).toBe(a);
  });
});
