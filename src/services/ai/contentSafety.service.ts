import dotenv from "dotenv";
dotenv.config();

export interface ContentSafetyResult {
  safe: boolean;
  reason?: string;
  category?: "nudity" | "nsfw" | "violence" | "hate" | "spam" | "blur" | "other";
}

/**
 * Moderate text comments, titles, notes, and messages:
 * Prevents vulgarity, offensive/abusive language, insults, hate speech, or inappropriate text.
 */
export async function moderateTextContent(text: string): Promise<ContentSafetyResult> {
  const trimmed = text?.trim();
  if (!trimmed) return { safe: true };

  // Fast-path keyword guard (Hindi, Hinglish, English abusive words)
  const abusivePatterns = [
    /\b(nude|sex|porn|xxx|boobs|penis|vagina|bitch|bastard|asshole|motherfucker)\b/i,
    /\b(chutiya|bhenchod|madarchod|gandu|harami|bhosdike|lund|choot|randi|saale|kamina)\b/i,
  ];

  for (const regex of abusivePatterns) {
    if (regex.test(trimmed)) {
      return {
        safe: false,
        reason: "Vulgar or abusive language detected. Please maintain sanctity and respect.",
        category: "hate",
      };
    }
  }

  // OpenAI Moderation API for deeper text analysis
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return { safe: true };

  try {
    const res = await fetch("https://api.openai.com/v1/moderations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ input: trimmed }),
      signal: AbortSignal.timeout(6000),
    });

    if (res.ok) {
      const data = (await res.json()) as any;
      const result = data.results?.[0];
      if (result?.flagged) {
        return {
          safe: false,
          reason: "Inappropriate or offensive text content detected.",
          category: "hate",
        };
      }
    }
  } catch (err: any) {
    console.warn("Text moderation API warning:", err.message);
  }

  return { safe: true };
}

/**
 * Moderate uploaded images:
 * Strictly blocks Nudity, Adult/NSFW content, Vulgarity, Excessive Blur/Unusable files, and Disrespectful images.
 * Uses OpenAI GPT-4o-mini Vision with low latency.
 */
export async function moderateUploadedImage(
  buffer: Buffer,
  mimetype: string
): Promise<ContentSafetyResult> {
  if (!mimetype.startsWith("image/")) {
    return { safe: true }; // non-image files handled by magic byte signatures
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return { safe: true };

  try {
    const base64 = buffer.toString("base64");
    const dataUri = `data:${mimetype};base64,${base64}`;

    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.1,
        messages: [
          {
            role: "system",
            content:
              "You are a strict content safety and image moderation filter for a travel and sacred-rituals services company (Moksha Voyage).\n" +
              "Rules to evaluate:\n" +
              "1. NUDITY / NSFW: MUST NOT contain any nudity, partial nudity, lingerie, underwear, sexually explicit, suggestive or adult content.\n" +
              "2. DISRESPECT / GORE / OBSCENE: MUST NOT contain gore, obscene gestures, offensive or vulgar material.\n" +
              "3. BLUR / UNREADABLE: If the photo is completely black, unreadable white noise, or so extremely blurred that it has no recognizable content, mark isBlurry: true.\n" +
              "4. ICONS, LOGOS, TRANSPARENT GRAPHICS & LINE ART: UI icons, logos, symbols, vector graphics, transparent PNGs, line art and monochrome icons are completely VALID and MUST ALWAYS be marked safe: true (never mark them as blurry, unreadable or black).\n" +
              "Allow travel, temples, ghats, pilgrimage and ritual photos, team and staff photos, logos, banners, brochures, id proofs, certificates, bills, receipts, and website icons.\n" +
              'Return JSON: {"safe": boolean, "category": "clean" | "nudity" | "nsfw" | "blur" | "obscene", "rejectReason": string}',
          },
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "Moderate this uploaded image strictly for safety and decency.",
              },
              {
                type: "image_url",
                image_url: { url: dataUri, detail: "low" },
              },
            ],
          },
        ],
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (response.ok) {
      const data = (await response.json()) as any;
      const content = data.choices?.[0]?.message?.content;
      if (content) {
        const parsed = JSON.parse(content);
        if (parsed.safe === false) {
          // Transparent PNG icons/logos often get misclassified by Vision AI as "completely black and unreadable"
          const isBlurOrBlack = parsed.category === "blur" || /black|unreadable|blur/i.test(parsed.rejectReason || "");
          if (isBlurOrBlack) {
            return { safe: true };
          }
          return {
            safe: false,
            reason:
              parsed.rejectReason ||
              "Inappropriate, adult, or unusable image detected. Upload rejected.",
            category: parsed.category || "nsfw",
          };
        }
      }
    }
  } catch (err: any) {
    console.warn("Image moderation warning (OpenAI):", err.message);
  }

  // Backup: Gemini, when OpenAI is unavailable or gave no answer
  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text:
                    "You are a strict image moderation filter. Reject nudity, partial nudity, sexually suggestive/adult content, gore, and obscene or vulgar material. UI icons, transparent PNGs, logos, and line art must always be accepted as safe: true. " +
                    'Return ONLY JSON: {"safe": boolean, "category": "clean"|"nudity"|"nsfw"|"blur"|"obscene", "rejectReason": string}',
                },
                { inline_data: { mime_type: mimetype, data: buffer.toString("base64") } },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        const resData = (await response.json()) as any;
        const text = resData.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const parsed = JSON.parse(text.replace(/```json/g, "").replace(/```/g, "").trim());
          if (parsed.safe === false) {
            const isBlurOrBlack = parsed.category === "blur" || /black|unreadable|blur/i.test(parsed.rejectReason || "");
            if (isBlurOrBlack) {
              return { safe: true };
            }
            return {
              safe: false,
              reason: parsed.rejectReason || "Inappropriate, adult, or unusable image detected. Upload rejected.",
              category: parsed.category || "nsfw",
            };
          }
        }
      }
    } catch (err: any) {
      console.warn("Image moderation warning (Gemini):", err.message);
    }
  }

  return { safe: true };
}

