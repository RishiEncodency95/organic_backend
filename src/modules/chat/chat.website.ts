import crypto from "crypto";
import { ChatWebPassage } from "../../models/chat/ChatWebPassage.model";
import { logger } from "../../utils/logger";
import { siteUrl } from "./chat.sites";
import { embed, forget } from "./chat.training";

/*
 * Organic Mitra reads the Bharat Organic Expo website by itself (as Design House's assistant does): every page in its sitemap, with
 * the menus, buttons and footer that repeat on every page left out. Each page becomes passages with embeddings, and the
 * passages closest to a visitor's question go with it. Rebuilt daily; unchanged text keeps its embedding, so a rebuild
 * only pays for what changed. Admin → AI Training → Website shows the pages and can re-read them now.
 */

// The website to read: an approved address only (Organic Mitra's manual), never a staging or local copy
export { siteUrl };

const REBUILD_EVERY_MS = 24 * 60 * 60 * 1000;
const CHUNK_CHARS = 900;
const MAX_CHUNKS_PER_PAGE = 14;
const CONCURRENCY = 3;
const MIN_PAGES = 3; // fewer than this means the site was unreachable: keep what is known
const SKIP_PATH = /^\/(llms\.txt|robots\.txt|sitemap\.xml|404)/;

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

const fetchText = async (url: string) => {
  const res = await fetch(url, { headers: { "User-Agent": "OrganicMitraBot/1.0 (website knowledge)" }, signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
};

/** One line per block of text on the page (headings, paragraphs, list items…), in reading order */
const pageLines = (html: string) => {
  const body = (html.match(/<body[\s\S]*<\/body>/i)?.[0] || html)
    .replace(/<(script|style|noscript|svg|iframe|template|head|nav|footer|form|button|select|textarea)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  return decode(
    body
      .replace(/<\/?(p|div|li|ul|ol|h[1-6]|tr|td|th|section|article|header|main|aside|blockquote|figcaption|summary|details|dt|dd|label|span class="block)[^>]*>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 2);
};

const readPage = async (base: string, path: string) => {
  const html = await fetchText(`${base}${path}`);
  const title = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/\s+/g, " ").trim()) || path;
  const description = decode(html.match(/<meta[^>]+name="description"[^>]+content="([^"]*)"/i)?.[1] || "").trim();
  return { url: path, title: title.replace(/\s*\|\s*Bharat Organic Expo$/i, ""), lines: [...(description ? [description] : []), ...pageLines(html)] };
};

const sitemapPaths = async (base: string) => {
  const xml = await fetchText(`${base}/sitemap.xml`);
  const paths = new Set<string>();
  for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    try {
      paths.add(new URL(m[1]).pathname.replace(/\/+$/, "") || "/");
    } catch {
      // not a URL
    }
  }
  return [...paths].filter((p) => !SKIP_PATH.test(p));
};

const toChunks = ({ url, title, lines }: { url: string; title: string; lines: string[] }) => {
  const chunks: { url: string; title: string; text: string }[] = [];
  let current = "";
  for (const line of lines) {
    if (current && current.length + line.length > CHUNK_CHARS) {
      chunks.push({ url, title, text: current });
      current = "";
    }
    current += `${current ? "\n" : ""}${line.slice(0, CHUNK_CHARS)}`;
  }
  if (current.length > 40) chunks.push({ url, title, text: current });
  return chunks.slice(0, MAX_CHUNKS_PER_PAGE);
};

let building = false;

/** Reads the website and refreshes what Organic Mitra knows from it. Only one runs at a time. */
export const rebuildWebsite = async () => {
  if (building) return { skipped: "A website read is already running" };
  if (!process.env.OPENAI_API_KEY) return { skipped: "No OpenAI key configured" };
  building = true;
  const base = siteUrl();
  try {
    const paths = await sitemapPaths(base);
    const pages: { url: string; title: string; lines: string[] }[] = [];
    let next = 0;
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        while (next < paths.length) {
          const path = paths[next++];
          try {
            pages.push(await readPage(base, path));
          } catch (error: any) {
            logger.warn(`Organic Mitra website: could not read ${path}: ${error?.message}`);
          }
        }
      })
    );
    if (pages.length < MIN_PAGES) throw new Error(`Only ${pages.length} pages could be read from ${base}; keeping the current knowledge`);

    // Short lines on many pages are site furniture (menus, buttons, banners): drop them. Longer text repeated on several
    // pages is kept once, on the page with the shortest address.
    pages.sort((a, b) => a.url.length - b.url.length);
    const seenOn = new Map<string, number>();
    pages.forEach((p) => new Set(p.lines).forEach((l) => seenOn.set(l, (seenOn.get(l) || 0) + 1)));
    const furniture = Math.max(3, pages.length * 0.3);
    const kept = new Set<string>();
    pages.forEach((p) => {
      p.lines = [...new Set(p.lines)].filter((line) => {
        if (line.length < 80) return (seenOn.get(line) || 0) <= furniture;
        if (kept.has(line)) return false;
        kept.add(line);
        return true;
      });
    });

    const passages = new Map<string, { url: string; title: string; text: string; hash: string }>();
    pages.flatMap(toChunks).forEach((chunk) => {
      const hash = crypto.createHash("sha1").update(`${chunk.url}\n${chunk.title}\n${chunk.text}`).digest("hex");
      if (!passages.has(hash)) passages.set(hash, { ...chunk, hash });
    });

    const existing = await ChatWebPassage.find().select("hash").lean();
    const known = new Set(existing.map((d) => d.hash));
    const fresh = [...passages.values()].filter((p) => !known.has(p.hash));
    const vectors = fresh.length ? await embed(fresh.map((p) => `${p.title}\n${p.text}`)) : [];
    if (fresh.length) await ChatWebPassage.insertMany(fresh.map((p, i) => ({ ...p, embedding: vectors[i] })));
    const removed = existing.map((d) => d.hash).filter((h) => !passages.has(h));
    if (removed.length) await ChatWebPassage.deleteMany({ hash: { $in: removed } });
    // Marks the unchanged ones as read today
    await ChatWebPassage.updateMany({ hash: { $in: [...known].filter((h) => passages.has(h)) } }, { $currentDate: { updatedAt: true } });

    forget();
    const summary = { site: base, pages: pages.length, passages: passages.size, embedded: fresh.length, removed: removed.length };
    logger.info(`Organic Mitra website knowledge rebuilt: ${JSON.stringify(summary)}`);
    return summary;
  } finally {
    building = false;
  }
};

/** Reads the website when nothing is known yet or it was read a day ago, then checks every 6 hours. Called at start. */
export const startWebsiteSchedule = () => {
  const tick = async () => {
    try {
      const latest = await ChatWebPassage.findOne().sort({ updatedAt: -1 }).select("updatedAt").lean();
      if (!latest || Date.now() - new Date(latest.updatedAt as Date).getTime() > REBUILD_EVERY_MS) await rebuildWebsite();
    } catch (error: any) {
      logger.error(`Organic Mitra website knowledge: rebuild failed: ${error?.message}`);
    }
  };
  setTimeout(tick, 30_000).unref();
  setInterval(tick, 6 * 60 * 60 * 1000).unref();
};
