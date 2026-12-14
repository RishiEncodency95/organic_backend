/*
 * AI Calling — the agent's lines in 3-way calls (a transfer she stays on): what the conference events (the team member
 * joined, left, couldn't be reached) need to reach her while she is on the call. Kept apart so the conference and the
 * phone line don't import each other.
 */

export type ConferenceLine = {
  /** She answers this at once (something happened on the call) */
  prompt: (instruction: string) => void;
  /** true: she only answers when called by name; false: she talks with the caller again */
  listenOnly: (on: boolean) => void;
  /** The senior didn't pick up and is rung again: she says this, and the caller stays on hold (music, her waiting lines) */
  hold: (line: string) => void;
};

const lines = new Map<string, ConferenceLine>();

export const addConferenceLine = (callId: string, line: ConferenceLine) => lines.set(callId, line);
export const removeConferenceLine = (callId: string, line: ConferenceLine) => {
  if (lines.get(callId) === line) lines.delete(callId);
};
export const conferenceLineOf = (callId: string) => lines.get(callId);

/** Her name as people say it on a call (Deepgram writes it several ways) */
// (and as it is misheard on a phone line: "सौमिया", "शौम्या", "somiya" — 23 Nov 2026)
export const SAUMYA_CALLED =
  "(?:अवनी|अवनि|अवानी|आवनी|अबनी|avani|avni|awani|abni|ऑर्गेनिक मित्र|ऑर्गनिक मित्र|आर्गेनिक मित्र|ऑर्गेनिक मितर|organic ?mitra|organic ?mittra|organic ?mitr|सोम्या|सौमया|सौम्य|सोमिया|सौमिया|सोम्मया|सौम्मया|शौम्या|अवनीजी|सोमया|सुमया|सुम्या|अवनीं|अवनीँ|somya|saumya|soumya|sowmya|saumia|somiya|soumiya|saumiya|shaumya|somaya|soumia|somia|sowmiya)";
