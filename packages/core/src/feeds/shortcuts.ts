// Some sites have a feed for every channel, repository or profile at an address that follows from the address
// of its page. Those feeds are found here by rule, without reading the page: the page of such a site is often
// drawn by scripts, or stands behind a notice, and names no feed in a way a program can read.

function hostOf(url: URL): string {
  return url.hostname.toLowerCase().replace(/^(www|m|old|new)\./, "");
}

function segments(url: URL): string[] {
  return url.pathname.split("/").filter((part) => part.length > 0);
}

const GITHUB_RESERVED = new Set([
  "about", "apps", "collections", "customer-stories", "enterprise", "events", "explore", "features", "issues", "login", "marketplace",
  "new", "notifications", "orgs", "organizations", "pricing", "pulls", "search", "security", "settings", "sponsors", "topics", "trending",
]);

const NAME = /^[A-Za-z0-9_.-]+$/;

/**
 * The addresses of the feeds that belong to a page of a known site, most useful first, or none when the address
 * is of no such page. Nothing is fetched: whether each address answers with a feed is for the caller to find out.
 */
export function knownFeedUrls(pageUrl: string): string[] {
  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    return [];
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return [];
  const host = hostOf(url);
  const path = segments(url);

  if (host === "youtube.com") {
    if (path[0] === "feeds") return [];
    if (path[0] === "channel" && /^UC[\w-]{10,}$/.test(path[1] ?? "")) return [`https://www.youtube.com/feeds/videos.xml?channel_id=${path[1]}`];
    const list = url.searchParams.get("list");
    if ((path[0] === "playlist" || path[0] === "watch") && list !== null && /^[\w-]{10,}$/.test(list)) {
      return [`https://www.youtube.com/feeds/videos.xml?playlist_id=${list}`];
    }
    return [];
  }

  if (host === "github.com") {
    const [owner, repo, kind, ...rest] = path;
    if (owner === undefined || !NAME.test(owner) || GITHUB_RESERVED.has(owner.toLowerCase()) || owner.endsWith(".atom")) return [];
    if (repo === undefined) return [`https://github.com/${owner}.atom`];
    if (!NAME.test(repo) || repo.endsWith(".atom")) return [];
    const base = `https://github.com/${owner}/${repo}`;
    if (kind === undefined) return [`${base}/releases.atom`, `${base}/commits.atom`, `${base}/tags.atom`];
    if (kind === "releases") return rest.length === 0 || rest[0] === "latest" || rest[0] === "tag" ? [`${base}/releases.atom`] : [];
    if (kind === "tags") return rest.length === 0 ? [`${base}/tags.atom`] : [];
    if (kind === "commits") {
      if (rest.some((part) => part.endsWith(".atom"))) return [];
      return [rest.length === 0 ? `${base}/commits.atom` : `${base}/commits/${rest.map(encodeURIComponent).join("/")}.atom`];
    }
    return [];
  }

  if (host === "reddit.com") {
    const [kind, name, ...rest] = path;
    if ((kind === "r" || kind === "user" || kind === "u") && name !== undefined && NAME.test(name) && rest.length === 0) {
      return [`https://www.reddit.com/${kind === "u" ? "user" : kind}/${name}/.rss`];
    }
    return [];
  }

  if (host === "bsky.app") {
    const [kind, handle, ...rest] = path;
    if (kind === "profile" && handle !== undefined && /^[A-Za-z0-9:._-]+$/.test(handle) && rest.length === 0) {
      return [`https://bsky.app/profile/${handle}/rss`];
    }
    return [];
  }

  return [];
}
