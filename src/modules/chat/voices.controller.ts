import { Request, Response } from "express";
import asyncHandler from "../../utils/asyncHandler";
import { ApiResponse } from "../../utils/ApiResponse";
import { ApiError } from "../../utils/ApiError";
import { env } from "../../config/env";
import { logger } from "../../utils/logger";
import { DIARIZE_PARAMS, separateVoices, type SpokenWord } from "./chat.speakers";

/*
 * Admin → Demo Bot → Voice separation: a recording from the admin's microphone (two people talking, a TV behind…) is
 * written down by Deepgram with its voices told apart (diarize), as the website's voice call now does — each voice's
 * words in order, and what Organic Mitra would keep (the first voice, the visitor's) and leave out (30 Nov 2026).
 */
export const separateVoicesDemo = asyncHandler(async (req: Request, res: Response) => {
  const file = (req as Request & { file?: Express.Multer.File }).file;
  if (!file?.buffer?.length) throw new ApiError(400, "Record something first.");
  if (!env.DEEPGRAM_API_KEY) throw new ApiError(503, "Deepgram isn't set up (DEEPGRAM_API_KEY).");
  // (the newest diarizer: Deepgram's default one heard a woman and a man in Hindi as one voice)
  const params = new URLSearchParams({ model: env.DEEPGRAM_STT_MODEL, language: env.DEEPGRAM_STT_LANGUAGE, ...DIARIZE_PARAMS });
  const started = Date.now();
  const dg = await fetch(`https://api.deepgram.com/v1/listen?${params}`, {
    method: "POST",
    headers: { Authorization: `Token ${env.DEEPGRAM_API_KEY}`, "Content-Type": file.mimetype || "audio/webm" },
    body: new Uint8Array(file.buffer),
    signal: AbortSignal.timeout(30_000),
  }).catch((error: Error) => {
    throw new ApiError(502, `Deepgram couldn't be reached: ${error.message}`);
  });
  if (!dg.ok) {
    const body = await dg.text().catch(() => "");
    logger.warn(`Voice separation demo: Deepgram ${dg.status} ${body.slice(0, 160)}`);
    throw new ApiError(502, dg.status === 402 ? "Deepgram is out of credits." : `Deepgram couldn't write it down (${dg.status}).`);
  }
  const data: any = await dg.json();
  const words: SpokenWord[] = data?.results?.channels?.[0]?.alternatives?.[0]?.words || [];
  const result = separateVoices(words);
  res.status(200).json(
    ApiResponse.ok("Voices", {
      ...result,
      seconds: Number(data?.metadata?.duration || 0),
      tookMs: Date.now() - started,
      model: env.DEEPGRAM_STT_MODEL,
    })
  );
});
