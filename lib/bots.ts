// Which automated visitors we turn away. Search engines and link previews
// (WhatsApp, Telegram, X…) are welcome: they bring people. AI crawlers, SEO
// crawlers and scripts only cost us requests. A bot can lie about its name;
// Vercel's Bot Protection (see docs/08-deploy.md) is the layer that catches those.

/** AI and SEO crawlers, also named in robots.txt. */
export const BLOCKED_CRAWLERS = [
  "GPTBot", "ChatGPT-User", "OAI-SearchBot", "ClaudeBot", "Claude-User", "Claude-SearchBot", "anthropic-ai",
  "CCBot", "PerplexityBot", "Perplexity-User", "Google-Extended", "Applebot-Extended", "meta-externalagent",
  "meta-externalfetcher", "FacebookBot", "Bytespider", "TikTokSpider", "Amazonbot", "cohere-ai", "Diffbot",
  "omgili", "ImagesiftBot", "YouBot", "Timpibot", "DuckAssistBot", "PetalBot", "AhrefsBot", "SemrushBot",
  "MJ12bot", "DotBot", "BLEXBot", "DataForSeoBot", "serpstatbot", "SeekportBot", "Barkrowler", "ZoominfoBot",
  "MegaIndex", "SiteAuditBot", "AwarioBot",
];

const TOOLS = [
  "curl/", "wget/", "python-requests", "python-urllib", "python-httpx", "aiohttp", "scrapy", "go-http-client",
  "java/", "okhttp", "apache-httpclient", "libwww-perl", "node-fetch", "undici", "axios/", "got \\(", "guzzle",
  "postmanruntime", "insomnia", "headlesschrome", "phantomjs", "puppeteer", "playwright", "selenium", "httrack",
  "masscan", "zgrab", "nikto", "sqlmap", "nuclei", "censys", "internetmeasurement", "colly",
];

const BLOCKED = new RegExp([...BLOCKED_CRAWLERS, ...TOOLS].join("|"), "i");

/** True for a visitor with no user agent, or one that names a blocked bot or tool. */
export const isBlockedBot = (userAgent: string | null): boolean => !userAgent?.trim() || BLOCKED.test(userAgent);

/** Our own pages call our API from the browser, which says so. Anything else is a script. */
export function fromOurPages(headers: Headers, host: string): boolean {
  const site = headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  try {
    return new URL(headers.get("referer") ?? "").host === host; // browsers without Sec-Fetch-Site
  } catch {
    return false;
  }
}
