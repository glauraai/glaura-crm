import { describe, expect, it } from "vitest";
import { enrichFromRecent, type Reel } from "./ig-reels";

const bare = (permalink: string, id: string): Reel => ({
  instagramVideoId: id,
  caption: "",
  permalink,
  thumbnailUrl: null,
  mediaUrl: null,
  timestamp: null,
  likeCount: 0,
});

const graph: Reel = {
  instagramVideoId: "18043852655479112",
  caption: "Transformation capillaire",
  permalink: "https://www.instagram.com/reel/DBzEhcSgsDu/",
  thumbnailUrl: "https://scontent.cdninstagram.com/thumb.jpg",
  mediaUrl: null,
  timestamp: "2024-10-31T10:00:00+0000",
  likeCount: 12,
};

describe("enrichFromRecent", () => {
  it("fills caption, thumbnail and Graph id from the matching recent reel", () => {
    const [out] = enrichFromRecent([bare("https://instagram.com/reel/DBzEhcSgsDu/?igsh=x", "DBzEhcSgsDu")], [graph]);
    expect(out).toEqual({ ...graph, permalink: "https://instagram.com/reel/DBzEhcSgsDu/?igsh=x" });
  });

  it("keeps a permalink reel untouched when Graph does not list it", () => {
    const reel = bare("https://www.instagram.com/reel/ZZZ/", "ZZZ");
    expect(enrichFromRecent([reel], [graph])).toEqual([reel]);
  });
});
