/*
 * The website Organic Mitra reads and answers from: only approved addresses — the expo's own site, bharatorganicexpo.com
 * (CHATBOT_APPROVED_SITES can list others, comma-separated). A staging, local or any other copy of the site is never
 * read: the live site is read instead.
 */

const OFFICIAL_SITE = "https://bharatorganicexpo.com";

const APPROVED_SITES = (process.env.CHATBOT_APPROVED_SITES || "bharatorganicexpo.com")
  .split(",")
  .map((site) =>
    site
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/[/:].*$/, "")
  )
  .filter(Boolean);

/** An address on one of the approved sites (https only) */
export const isApprovedSite = (url: string) => {
  try {
    const { protocol, hostname } = new URL(url);
    const host = hostname.toLowerCase().replace(/^www\./, "");
    return protocol === "https:" && APPROVED_SITES.some((site) => host === site || host.endsWith(`.${site}`));
  } catch {
    return false;
  }
};

/** The website to read: CHATBOT_SITE_URL, the live site's or the frontend's address — the first that is approved */
export const siteUrl = () =>
  [process.env.CHATBOT_SITE_URL, process.env.LIVE_SITE_URL, process.env.FRONTEND_URL]
    .map((url) => String(url || "").trim().replace(/\/+$/, ""))
    .find((url) => url && isApprovedSite(url)) || OFFICIAL_SITE;
