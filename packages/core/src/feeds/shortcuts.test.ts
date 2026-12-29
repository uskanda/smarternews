import { describe, expect, it } from "vitest";
import { knownFeedUrls } from "./shortcuts.ts";

describe("knownFeedUrls", () => {
  it("gives the feed of a YouTube channel and of a playlist", () => {
    expect(knownFeedUrls("https://www.youtube.com/channel/UCabcdefghij_-12345/videos")).toEqual([
      "https://www.youtube.com/feeds/videos.xml?channel_id=UCabcdefghij_-12345",
    ]);
    expect(knownFeedUrls("https://m.youtube.com/playlist?list=PLabcdefghij123")).toEqual(["https://www.youtube.com/feeds/videos.xml?playlist_id=PLabcdefghij123"]);
    expect(knownFeedUrls("https://youtube.com/watch?v=abc&list=PLabcdefghij123")).toEqual(["https://www.youtube.com/feeds/videos.xml?playlist_id=PLabcdefghij123"]);
  });

  it("gives nothing for a YouTube page whose feed does not follow from its address", () => {
    expect(knownFeedUrls("https://www.youtube.com/@somehandle")).toEqual([]);
    expect(knownFeedUrls("https://www.youtube.com/watch?v=abc")).toEqual([]);
    expect(knownFeedUrls("https://www.youtube.com/feeds/videos.xml?channel_id=UCabcdefghij_-12345")).toEqual([]);
  });

  it("gives the releases, the commits and the tags of a GitHub repository, and the one a page of it is about", () => {
    expect(knownFeedUrls("https://github.com/acme/tool")).toEqual([
      "https://github.com/acme/tool/releases.atom",
      "https://github.com/acme/tool/commits.atom",
      "https://github.com/acme/tool/tags.atom",
    ]);
    expect(knownFeedUrls("https://github.com/acme/tool/releases/tag/v1.2")).toEqual(["https://github.com/acme/tool/releases.atom"]);
    expect(knownFeedUrls("https://github.com/acme/tool/tags")).toEqual(["https://github.com/acme/tool/tags.atom"]);
    expect(knownFeedUrls("https://github.com/acme/tool/commits/release/1.x")).toEqual(["https://github.com/acme/tool/commits/release/1.x.atom"]);
    expect(knownFeedUrls("https://github.com/acme")).toEqual(["https://github.com/acme.atom"]);
  });

  it("gives nothing for a GitHub page that is no profile or repository, nor for a feed", () => {
    expect(knownFeedUrls("https://github.com/settings")).toEqual([]);
    expect(knownFeedUrls("https://github.com/acme/tool/issues")).toEqual([]);
    expect(knownFeedUrls("https://github.com/acme/tool/releases.atom")).toEqual([]);
    expect(knownFeedUrls("https://github.com/acme.atom")).toEqual([]);
  });

  it("gives the feed of a subreddit, of a Reddit user and of a Bluesky profile", () => {
    expect(knownFeedUrls("https://old.reddit.com/r/selfhosted/")).toEqual(["https://www.reddit.com/r/selfhosted/.rss"]);
    expect(knownFeedUrls("https://www.reddit.com/u/someone")).toEqual(["https://www.reddit.com/user/someone/.rss"]);
    expect(knownFeedUrls("https://bsky.app/profile/someone.example.org")).toEqual(["https://bsky.app/profile/someone.example.org/rss"]);
  });

  it("gives nothing for any other site, and for what is no address on the web", () => {
    expect(knownFeedUrls("https://example.org/channel/UCabcdefghij_-12345")).toEqual([]);
    expect(knownFeedUrls("https://www.reddit.com/r/selfhosted/comments/abc/title")).toEqual([]);
    expect(knownFeedUrls("ftp://github.com/acme/tool")).toEqual([]);
    expect(knownFeedUrls("not a url")).toEqual([]);
  });
});
