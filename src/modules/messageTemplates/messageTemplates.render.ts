/**
 * How the wording the admin edits (Message Templates) becomes email text.
 *
 * In a template field:
 *   {{name}}   the value of a variable (escaped, so data can never inject HTML)
 *   **text**   bold
 *   new line   a line break (in the designed emails: the design's laptop-only break, so phones still wrap by themselves)
 * Any other text is shown as typed; HTML typed into a field is shown as text, never run.
 */

export type TemplateVars = Record<string, string | number | null | undefined>;

const VAR = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export const escapeHtml = (value: string) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const valueOf = (vars: TemplateVars, name: string, raw: string) => {
  const v = vars[name];
  return v === undefined || v === null ? raw : String(v);
};

/** The variables a template text uses, e.g. ["candidate_name", "job_title"] */
export const variablesIn = (text: string): string[] => [...new Set([...String(text ?? "").matchAll(VAR)].map((m) => m[1]))];

// ─── Formatted text (the admin's rich text editor) ───────────────────────────

const TAG = /<\/?[a-z][^>]*>/i;

/** true when the text carries formatting from the rich text editor */
export const isRich = (text: string) => TAG.test(String(text ?? ""));

const decodeEntities = (text: string) =>
  text
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&");

const COLOR = /^(#[0-9a-f]{3,8}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)|[a-z]{3,20})$/i;
const colorOf = (attrs: string) => {
  const style = /style\s*=\s*"([^"]*)"|style\s*=\s*'([^']*)'/i.exec(attrs);
  const fromStyle = style && /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(style[1] ?? style[2] ?? "")?.[1]?.trim();
  const fromAttr = /\bcolor\s*=\s*"?([#\w(),\s]+?)"?(\s|$|\/)/i.exec(attrs)?.[1]?.trim();
  const color = fromStyle || fromAttr || "";
  return COLOR.test(color) ? color : "";
};
const hrefOf = (attrs: string) => {
  const href = /href\s*=\s*"([^"]*)"|href\s*=\s*'([^']*)'/i.exec(attrs);
  const value = decodeEntities((href?.[1] ?? href?.[2] ?? "").trim());
  return /^(https?:\/\/|mailto:|tel:)/i.test(value) ? value : "";
};

/**
 * Keeps only safe formatting from the rich text editor: bold, italic, underline, text colour, line breaks, lists and links
 * (http/https/mailto/tel). Paragraphs become line breaks (or blank lines with `paragraphs: "blank"`); everything else
 * (headings, alignment, scripts, styles, images …) is dropped, keeping its text.
 */
export function sanitizeRich(html: string, paragraphs: "break" | "blank" = "break"): string {
  const out: string[] = [];
  const stack: { name: string; close: string }[] = [];
  let skip = "";
  const pbreak = paragraphs === "blank" ? "<br><br>" : "<br>";
  for (const token of String(html ?? "").split(/(<[^>]*>)/)) {
    if (!token) continue;
    const tag = /^<\s*(\/)?\s*([a-z0-9]+)([^>]*)>$/i.exec(token);
    if (!tag) {
      if (!skip && token.startsWith("<")) continue; // a broken tag
      if (!skip) out.push(escapeHtml(decodeEntities(token)));
      continue;
    }
    const [, closing, rawName, attrs] = tag;
    const name = rawName.toLowerCase();
    if (skip) {
      if (closing && name === skip) skip = "";
      continue;
    }
    if (!closing && (name === "script" || name === "style" || name === "title" || name === "head")) {
      skip = name;
      continue;
    }
    if (closing) {
      if (name === "p" || name === "div" || /^h[1-6]$/.test(name)) {
        out.push(pbreak);
        continue;
      }
      const at = stack.map((s) => s.name).lastIndexOf(name === "font" ? "span" : name === "b" ? "strong" : name === "i" ? "em" : name);
      if (at < 0) continue;
      while (stack.length > at) out.push(stack.pop()!.close);
      continue;
    }
    const open = (outName: string, html: string, close: string) => {
      out.push(html);
      stack.push({ name: outName, close });
    };
    if (name === "br") out.push("<br>");
    else if (name === "b" || name === "strong") open("strong", "<strong>", "</strong>");
    else if (name === "i" || name === "em") open("em", "<em>", "</em>");
    else if (name === "u") open("u", "<u>", "</u>");
    else if (name === "ul" || name === "ol") open(name, `<${name} style="margin:4px 0 4px 18px;padding:0">`, `</${name}>`);
    else if (name === "li") open("li", "<li>", "</li>");
    else if (name === "span" || name === "font") {
      const color = colorOf(attrs);
      const bold = /font-weight\s*:\s*(bold|[6-9]00)/i.test(attrs);
      const style = [color && `color:${color}`, bold && "font-weight:700"].filter(Boolean).join(";");
      open("span", style ? `<span style="${style}">` : "", style ? "</span>" : "");
    } else if (name === "a") {
      const href = hrefOf(attrs);
      open("a", href ? `<a href="${escapeHtml(href)}" style="color:inherit;text-decoration:underline">` : "", href ? "</a>" : "");
    }
    // anything else (p, div, h1, img, table …): dropped, its text stays
  }
  while (stack.length) out.push(stack.pop()!.close);
  return out
    .join("")
    .replace(/^(\s|<br>)+|(\s|<br>)+$/g, "")
    .replace(/(<br>){3,}/g, "<br><br>");
}

/** Plain text: variables filled in, formatting dropped; new lines become spaces unless `keepLines` */
export function renderPlain(template: string, vars: TemplateVars, keepLines = false): string {
  let source = String(template ?? "");
  if (isRich(source)) {
    source = decodeEntities(
      sanitizeRich(source)
        .replace(/<br>|<\/li>/g, "\n")
        .replace(/<[^>]+>/g, ""),
    );
  }
  const filled = source.replace(VAR, (raw, name: string) => valueOf(vars, name, raw));
  const unbolded = filled.replace(/\*\*([\s\S]+?)\*\*/g, "$1");
  return keepLines ? unbolded : unbolded.replace(/\s*\n\s*/g, " ").trim();
}

export interface HtmlOptions {
  /** what a new line becomes (default "<br>") */
  br?: string;
  /** inline style of <strong> for **bold** */
  strong?: string;
  /** turn email addresses into mailto links with this inline style */
  links?: string;
  /** formatted text: paragraphs become a line break (default) or a blank line */
  paragraphs?: "break" | "blank";
}

/** HTML: text and variable values escaped, then **bold**, email links and line breaks; formatted text keeps its safe formatting */
export function renderHtml(template: string, vars: TemplateVars, options: HtmlOptions = {}): string {
  const source = String(template ?? "");
  if (isRich(source)) {
    const safe = sanitizeRich(source, options.paragraphs).replace(VAR, (raw, name: string) => escapeHtml(valueOf(vars, name, raw)));
    return safe.replace(/\*\*([\s\S]+?)\*\*/g, (_s, inner: string) => `<strong${options.strong ? ` style="${options.strong}"` : ""}>${inner}</strong>`);
  }
  let out = "";
  let last = 0;
  for (const m of source.matchAll(VAR)) {
    out += escapeHtml(source.slice(last, m.index));
    out += escapeHtml(valueOf(vars, m[1], m[0]));
    last = (m.index ?? 0) + m[0].length;
  }
  out += escapeHtml(source.slice(last));
  out = out.replace(/\*\*([\s\S]+?)\*\*/g, (_s, inner: string) => `<strong${options.strong ? ` style="${options.strong}"` : ""}>${inner}</strong>`);
  if (options.links) out = out.replace(EMAIL, (address) => `<a href="mailto:${address}" style="${options.links}">${address}</a>`);
  return out.replace(/\r?\n/g, options.br ?? "<br>");
}
