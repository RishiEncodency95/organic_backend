/*
 * The phone line, made to look like the website's call socket, so Organic Mitra's call pipeline (chat.pipeline.ts) runs a
 * phone call exactly as it runs the website call.
 *
 * Plivo opens a WebSocket here (from the answer webhook's <Stream>) with the one-time token the pipeline gave the call.
 * Its audio (8 kHz μ-law) goes to the pipeline as the website's microphone would (16 kHz PCM); her voice comes back
 * as WAV / MP3 and is played on the phone as μ-law. What the browser does in a website call, the line does here: it
 * asks for the greeting, tells the pipeline when her voice is playing (Plivo checkpoints), stops it when she is cut
 * off (clearAudio), runs the tools she asks for, saves what is said and hangs up after her goodbye.
 */
import { traceStep } from "../chat/chat.trace";
import type { IncomingMessage, Server } from "http";
import type { Duplex } from "stream";
import type { ChatCompletionTool } from "openai/resources/chat/completions";
import WebSocket, { WebSocketServer, type RawData } from "ws";
import PhoneCall from "../../models/calling/PhoneCall.model";
import { logger } from "../../utils/logger";
import { voiceScope, type VoiceConfig } from "../chatbot/chatbot.runtime";
import { claimPipelineCall } from "../chat/chat.call";
import { runCallTool, saveCallTurn } from "../chat/chat.controller";
import { allowUpgradePaths, startPipelineCall, type CallSocket } from "../chat/chat.pipeline";
import { searchDocs } from "./calling.agents";
import { CallerSound, forPhone } from "./calling.audio";
import { addConferenceLine, removeConferenceLine, SAUMYA_CALLED, type ConferenceLine } from "./calling.lines";
import { cancelRequest, hangUp, publicUrl, recordCall, stopStreams, transferCall } from "./calling.plivo";
import { HANDOVER_LINE, HANDOVER_LINE_STAY, HANDOVER_SAID, RECORDING_QUESTION } from "./calling.prompt";
import { settleCall, type LineStart } from "./calling.service";
import { HOLD_WAIT_LINES, holdMusicForPhone, warmHoldLines } from "./calling.holdmusic";
import { transferChain } from "./calling.team";
import { callingSettings } from "./calling.settings";
import { synthesize } from "../chat/chat.voice";
import { isUrgent } from "../chat/chat.callback";
import { resolvePlivo, webhookUrls } from "./calling.telephony";

export const PHONE_WS_PATHS = ["/api/calling/plivo/ws", "/api/v1/calling/plivo/ws"];

const PLAY_CHUNK = 1600; // 200 ms of 8 kHz μ-law per playAudio message
const AFTER_GOODBYE_MS = 700; // a breath after her last word, then the call ends
const GOODBYE_FALLBACK_MS = 20000; // her goodbye never finished playing: the call ends anyway
const WAIT_MS = 60000;
const HANDOVER_FALLBACK_MS = 15000; // her "connecting you" line never finished playing: the call is handed over anyway
// A phone line hisses: Deepgram often doesn't say the caller has finished, so their turn ends this long after the last
// words it was sure of (the website waits 3 s); if they go on, she stops and listens as usual
// (800 → 600 ms, 20 Nov 2026: answers came ~3 s after the caller stopped; a caller who goes on is still listened to, and
// words that sound unfinished, a number read out, are still waited for — see soundsUnfinished)
const PHONE_TURN_END_MS = 600;
/* Her question whether she may stay on the call after the transfer ("…साथ रहकर ज़रूरी बातें नोट करूँगी। क्या इसकी अनुमति
   है?"), and a "no" to it: only then does she leave (the model sometimes passed stay_on_call false without asking, and she
   left a transfer she was meant to stay on — 24 Nov 2026) */
const ASKED_TO_STAY = /अनुमति|साथ\s*रह|नोट\s*कर|stay\s+on\s+the\s+call|take\s+notes/iu;
// …or they said themselves that she shouldn't listen ("आप मत सुनिए", "अकेले में बात करनी है")
const NOT_LISTENING = /(?:नहीं|मत)\s+(?:रहिए|रहो|रहना|सुनिए|सुनो|सुनना)|अकेले\s+(?:में\s+)?बात|(?:don'?t|do\s+not)\s+(?:stay|listen)|in\s+private|privately/iu;
const SAID_NO = /^(?:जी\s*)?(?:नहीं|नही|ना|मत|नो|no|nope|nahi|nahin|mat|don'?t|do\s+not)(?![\p{L}\p{M}])|(?:नहीं|मत)\s+(?:रहिए|रहो|रहना|सुनिए|सुनो)|(?:don'?t|do\s+not)\s+(?:stay|listen)/iu;
/* Her line before a transfer ("…कृपया लाइन पर बने रहिए।"), or one like it: the model sometimes called transfer_to_team
   with nothing said, and the caller was moved to the team in silence (20 Nov 2026). Then HANDOVER_LINE is said first. */
const HOLD_ON_SAID = /लाइन\s*पर|बने\s*रहि|होल्ड|जोड़\s*(?:देती|रही|दूँगी)|ट्रांसफर|कनेक्ट|stay\s+on\s+the\s+line|hold\s+on|transferr?ing|connecting/iu;
// …Deepgram's own pause before it says they have finished (the website: 600 ms), and no new words this long (1200)
const PHONE_ENDPOINTING_MS = 450;
const PHONE_QUIET_END_MS = 1000;
// Deepgram's words are taken as they are (no second writing-down by Sarvam, ~0.3 s sooner) when it is this sure of them
// (0.75 for two days from 20 Nov 2026 — she heard callers less well; back to 0.8 on 23 Nov); never their name or a number
const TRUST_DEEPGRAM = 0.8;
// Sarvam slower than this: Deepgram's words are taken (the website waits up to 3 s)
const PHONE_SARVAM_TIMEOUT_MS = 2000;
// The caller's voice comes from close to the phone; a TV or people nearby are much quieter (chat.pipeline isBackground)
const PHONE_BACKGROUND_BELOW = 0.3;
// A word or two heard less surely than this is a noise (a TV, people nearby), not the caller
const NOISE_BELOW = 0.5;

// Only on calls that can be handed to a person (Calling Settings → transfer number)
const TRANSFER_TOOL: ChatCompletionTool = {
  type: "function",
  function: {
    name: "transfer_to_team",
    description:
      "Connect the caller to a senior in the Bharat Organic Expo team (a live phone transfer): when they asked for it, or said yes when you offered it, once you know what it is about (unless it is urgent). In the same reply, first say the line that you are checking the senior's availability.",
    parameters: {
      type: "object",
      properties: {
        topic: { type: "string", description: "What they want to talk to the senior about, in a few words (told to the senior)" },
        stay_on_call: { type: "boolean", description: "Whether they allowed you to stay on the call and take notes (false if they said no)" },
      },
    },
  },
};

/** The transfer tool with the Transfer Team's teams to choose from (the call rings that team's people first) */
const transferToolFor = (teams?: { name: string; about: string }[]): ChatCompletionTool => {
  if (!teams?.length) return TRANSFER_TOOL;
  const fn = (TRANSFER_TOOL as any).function;
  return {
    type: "function",
    function: {
      ...fn,
      parameters: {
        ...fn.parameters,
        properties: {
          ...fn.parameters.properties,
          team: {
            type: "string",
            description: `The team it is for (the call rings its people first, then their seniors): ${teams.map((t) => `"${t.name}"${t.about ? ` (${t.about})` : ""}`).join("; ")}. Leave it out if none fits.`,
          },
        },
      },
    },
  } as ChatCompletionTool;
};

// Only on calls recorded once the caller allows it (Calling Settings)
const RECORDING_TOOL: ChatCompletionTool = {
  type: "function",
  function: {
    name: "recording_consent",
    description: `Their answer to "${RECORDING_QUESTION.hi}" The call is recorded only if they allow it.`,
    parameters: { type: "object", properties: { allowed: { type: "boolean", description: "true if they allowed the recording" } }, required: ["allowed"] },
  },
};

// Her line in a 3-way call, while the caller waits on hold for the senior: they changed their mind (26 Nov 2026)
const CANCEL_TRANSFER_TOOL: ChatCompletionTool = {
  type: "function",
  function: {
    name: "cancel_transfer",
    description:
      "While the caller waits on hold for the senior: they asked you not to connect the call, or said yes when you asked whether to help them yourself instead. The senior is no longer rung, and you talk with them yourself. Say your line in the same reply.",
    parameters: { type: "object", properties: { reason: { type: "string", description: "Why, in a few English words (e.g. caller declined, wants an ambulance)" } } },
  },
};

/** A tool call's arguments ({} when there are none, or they don't parse) */
const argsOf = (raw?: string): Record<string, unknown> => {
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return {};
  }
};

/* ── Calls being answered: what the line needs besides the pipeline's own claim (same one-time token) ── */
const waiting = new Map<string, LineStart & { expires: number }>();
export const awaitLine = (token: string, start: LineStart) => {
  const now = Date.now();
  waiting.forEach((w, key) => w.expires < now && waiting.delete(key));
  waiting.set(token, { ...start, expires: now + WAIT_MS });
};

/* A cough, a click or a noise heard as words (another script, or low confidence): not answered, as on the website */
const FOREIGN_LETTERS = new RegExp(
  "(?![\\p{Script=Latin}\\p{Script=Devanagari}\\p{Script=Arabic}\\p{Script=Gurmukhi}\\p{Script=Gujarati}\\p{Script=Bengali}\\p{Script=Tamil}\\p{Script=Telugu}\\p{Script=Kannada}\\p{Script=Malayalam}\\p{Script=Oriya}])\\p{L}",
  "u"
);
const LEAST_CONFIDENCE = -0.7;
// The caller asks her to speak louder ("zor se boliye", "awaaz badhaiye", "can you speak loudly?") or softer
const LOUDER = /(?:tez|tej|zor|jor|ऊँच|ऊंच|तेज़?|ज़ोर|जोर)\s*(?:se|से|awaaz|आवाज़?)?\s*(?:bol|बोल)|(?:aawaz|awaaz|awaz|aavaz|आवाज़?|volume|वॉल्यूम)\s*(?:thod[ai]\s*|थोड़[ाी]\s*)?(?:badha|badhao|badhaiye|tez|tej|unchi|बढ़ा|बढ़ाओ|बढ़ाइए|बढ़ाइये|तेज़?|ऊँची|ऊंची|up)|(?:sunai|सुनाई)\s*(?:nahi|nahin|नहीं)\s*(?:de|दे)|(?:kam|कम|dheemi|धीमी)\s*(?:sunai|सुनाई)|\b(?:louder|speak\s+(?:up|loud(?:ly|er)?)|can'?t\s+hear|cannot\s+hear|volume\s+up|turn\s+(?:it\s+)?up)\b/i;
const SOFTER = /(?:aawaz|awaaz|awaz|आवाज़?|volume|वॉल्यूम)\s*(?:thod[ai]\s*|थोड़[ाी]\s*)?(?:kam|कम|dheemi|धीमी|down)|\b(?:too\s+loud|speak\s+(?:softly|softer|quietly)|lower\s+(?:your\s+)?voice|volume\s+down|turn\s+(?:it\s+)?down)\b/i;
const MAX_VOLUME = 2.5;

const misheard = (text: string, logprobs?: { logprob: number }[]) =>
  FOREIGN_LETTERS.test(text) || Boolean(logprobs?.length && logprobs.reduce((sum, w) => sum + w.logprob, 0) / logprobs.length < LEAST_CONFIDENCE);
/* Her name, on a 3-way call: never taken for a noise. The mixed line is heard less surely, and "ऑर्गेनिक मित्र, सुन रही हो?" was
   dropped as one — her answer cancelled — so she seemed not to hear (24 Nov 2026) */
const NAMED = new RegExp(SAUMYA_CALLED, "iu");

/** The pipeline's side of the line: what it sends goes to the phone, what the phone sends is delivered to it */
class LineSocket implements CallSocket {
  readyState: number = WebSocket.OPEN;
  private messageListeners: ((data: RawData, isBinary: boolean) => void)[] = [];
  private closeListeners: (() => void)[] = [];

  // `voice`: the agent's own voice, for everything she says in this call (see voiceScope)
  constructor(
    private out: (data: string | Buffer) => void,
    private voice?: Partial<VoiceConfig>
  ) {}

  /** Runs `fn` as part of this call (in the agent's voice) */
  within<T>(fn: () => T): T {
    return this.voice ? voiceScope.run(this.voice, fn) : fn();
  }

  send(data: string | Buffer) {
    if (this.readyState === WebSocket.OPEN) this.out(data);
  }

  on(event: "message", listener: (data: RawData, isBinary: boolean) => void): this;
  on(event: "close", listener: () => void): this;
  on(event: "error", listener: (error: Error) => void): this;
  on(event: string, listener: (...args: any[]) => void): this {
    if (event === "message") this.messageListeners.push(listener);
    else if (event === "close") this.closeListeners.push(listener);
    return this;
  }

  deliver(data: Buffer | object) {
    if (this.readyState !== WebSocket.OPEN) return;
    const binary = Buffer.isBuffer(data);
    const raw = (binary ? data : Buffer.from(JSON.stringify(data))) as RawData;
    this.within(() => {
      for (const listener of this.messageListeners) listener(raw, binary);
    });
  }

  shut() {
    if (this.readyState === WebSocket.CLOSED) return;
    this.readyState = WebSocket.CLOSED;
    for (const listener of this.closeListeners) listener();
  }
}

class PhoneLine {
  private line: LineSocket;
  private caller = new CallerSound();
  private streamId = "";
  // Her voice, made ready for the phone one piece after another; `round` moves on when she is cut off
  private voice: Promise<void> = Promise.resolve();
  private round = 0;
  private talking = false;
  private marks = 0;
  private lastMark = "";
  private ending = false;
  private endTimer: ReturnType<typeof setTimeout> | undefined;
  // The call is being handed to a person: once her line has played (then the line closes, the call goes on)
  private handover: (() => void) | null = null;
  // Her part of a 3-way call (registered while the line is open)
  private conference: ConferenceLine | null = null;
  private handedOver = false;
  // transfer_to_team: what the caller wants the senior for, and whether they allowed her to stay on the call
  private transferTopic = "";
  // The Transfer Team's team she named for it (its people are rung first)
  private transferTeam = "";
  private staysOnTransfer = true;
  private stayReason = "";
  private recording = false;
  private hangingUp = false;
  private finished = false;
  // How loud her voice goes down the line: up when the caller asks her to speak louder, down when softer
  private volume = 1;
  // What she is saying (her words as they are made), saved when her reply ends
  private botText = new Map<string, string>();
  // What she has said since the caller last spoke (whether she told them to stay on the line before a transfer)
  private saidSinceCaller = "";
  // The caller's last few lines, and her line before their latest (whether she may stay on a transfer: see transfer_to_team)
  private callerLines: string[] = [];
  private herLineBefore = "";
  private saving: Promise<unknown> = Promise.resolve();

  constructor(
    private plivo: WebSocket,
    private sessionId: string,
    private start: LineStart,
    private instructions: string,
    private name: string,
    private close: () => void
  ) {
    this.line = new LineSocket((data) => this.fromSaumya(data), start.voice);
    plivo.on("message", (data, isBinary) => {
      if (!isBinary) this.fromPhone(String(data));
    });
    plivo.on("close", () => this.finish());
    plivo.on("error", (error) => logger.warn(`AI Calling: phone line error (${start.callUuid}): ${error.message}`));
  }

  /** Ends the call now (the pipeline's time limit, her goodbye, Deepgram giving up) */
  hangUpNow() {
    if (this.finished || this.hangingUp) return;
    // Handed to the team, or her part of a 3-way call: the call goes on without her
    if (this.handedOver || this.start.conference) return this.finish();
    this.hangingUp = true;
    // She stops at once; the line closes only once Plivo has ended the call (closed first, the call would go on to
    // the team's <Dial> after her stream)
    this.round += 1;
    this.line.shut();
    void resolvePlivo(this.start.configId)
      .then((p) => p && hangUp(p.account, this.start.callUuid))
      .catch(() => undefined)
      .finally(() => this.finish());
  }

  private toPhone(event: object) {
    if (this.plivo.readyState === WebSocket.OPEN) this.plivo.send(JSON.stringify(event));
  }

  /* ── From the phone (Plivo) ── */

  private fromPhone(raw: string) {
    let msg: any;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    switch (msg?.event) {
      case "start": {
        if (this.streamId) return;
        this.streamId = String(msg.start?.streamId || msg.streamId || "");
        const callUuid = String(msg.start?.callId || this.start.callUuid || "");
        logger.info(`AI Calling: line open for ${callUuid} (${this.sessionId})`);
        traceStep(this.sessionId, "phone", "stream", "the call's audio reached Organic Mitra");
        // Started within the call, so everything she says (even after Deepgram hears them) is in the agent's voice
        this.line.within(() =>
          startPipelineCall(this.line, this.sessionId, this.instructions, this.name, this.close, {
            tools: this.start.conference ? [CANCEL_TRANSFER_TOOL] : [...(this.start.transferTo ? [transferToolFor(this.start.transferTeams)] : []), ...(this.start.askToRecord ? [RECORDING_TOOL] : [])],
            // Asking before recording: her line after their name asks it
            ...(this.start.askToRecord && !this.start.conference ? { afterName: RECORDING_QUESTION } : {}),
            turnEndMs: PHONE_TURN_END_MS,
            endpointingMs: PHONE_ENDPOINTING_MS,
            quietEndMs: PHONE_QUIET_END_MS,
            trustDeepgram: TRUST_DEEPGRAM,
            sarvamTimeoutMs: PHONE_SARVAM_TIMEOUT_MS,
            // OpenAI's priority processing: her replies ~0.3–0.5 s sooner on the phone (about twice the price; 20 Nov 2026)
            priority: true,
            // Her introduction is said to its end; she listens once it has asked their name (21 Nov 2026)
            wholeGreeting: true,
            // After three warnings for abusive words her closing line ends the call (21 Nov 2026)
            endOnAbuseClosing: true,
            // Her handover line said: the call is handed over, even when the model forgot to ask for it (24 Nov 2026)
            ...(this.start.transferTo && !this.start.conference ? { handoverSaid: new RegExp(HANDOVER_SAID, "iu") } : {}),
            // Every call's replies under one key: her long prompt is found cached (sooner, and cheaper)
            cacheKey: "saumya-phone",
            // Sound at a third of the caller's voice or quieter (a TV, people nearby, traffic) is not them (23 Nov 2026)
            backgroundBelow: PHONE_BACKGROUND_BELOW,
            minConfidence: NOISE_BELOW,
            diarize: true,
            ...(this.start.conference ? { onlyWhenNamed: new RegExp(SAUMYA_CALLED, "iu") } : {}),
          })
        );
        // Her part of a 3-way call: what happens on it reaches her (the team member joined, left, couldn't be reached)
        if (this.start.conference && this.start.callId) {
          // On hold until the senior joins (or isn't reached): the music, and her waiting lines every few seconds
          void this.startHold();
          this.conference = {
            prompt: (instruction) => {
              this.endHold();
              // Her hold line still playing ("कृपया थोड़ा धैर्य रखें…") is cut off: the senior is there now
              this.silence();
              this.line.deliver({ type: "pipeline.prompt", text: instruction });
            },
            listenOnly: (on) => this.line.deliver({ type: "pipeline.listen", whenNamed: on ? SAUMYA_CALLED : "" }),
            hold: (said) => void this.holdLine(said),
          };
          addConferenceLine(this.start.callId, this.conference);
        }
        // Her greeting first, as the website asks for it when its call connects (none when she joins a 3-way call)
        if (this.start.greeting) this.line.deliver({ type: "pipeline.say", text: this.start.greeting, greeting: true });
        /* A call the visitor asked for in the website chat ("मुझे अभी कॉल करें"): her greeting says she is connecting them,
           and once it has played the call is handed to the team (setTalking), with what they wanted from the chat */
        if (this.start.connectNow && this.start.transferTo) {
          this.transferTopic = this.start.connectNow.topic.slice(0, 200);
          let started = false;
          const go = () => {
            if (started) return;
            started = true;
            this.handover = null;
            void this.handOver();
          };
          this.handover = go;
          clearTimeout(this.endTimer);
          this.endTimer = setTimeout(go, HANDOVER_FALLBACK_MS + 15000);
          logger.info(`AI Calling: a call asked for in the website chat: handed to the team after the greeting (${this.sessionId})`);
        }
        // Recorded from the start, or once they allow it (recording_consent)
        if (this.start.record && !this.start.askToRecord && !this.start.conference && callUuid) this.startRecording(callUuid);
        break;
      }
      case "media": {
        const payload = msg.media?.payload;
        if (payload && this.streamId) this.line.deliver(this.caller.toPipeline(Buffer.from(payload, "base64")));
        break;
      }
      case "playedStream":
        // The music played to its end while the senior still rings: again
        if (msg.name && msg.name === this.musicMark) {
          if (this.musicOn) this.sendMusic();
          break;
        }
        // Her voice has played up to the last piece sent: she has stopped talking
        if (msg.name && msg.name === this.lastMark) this.setTalking(false);
        break;
      case "stop":
        this.finish();
        break;
      default:
        break;
    }
  }

  /* ── From Organic Mitra (the pipeline) ── */

  private fromSaumya(data: string | Buffer) {
    if (Buffer.isBuffer(data)) {
      this.speak(data);
      return;
    }
    let event: any;
    try {
      event = JSON.parse(data);
    } catch {
      return;
    }
    switch (event?.type) {
      case "pipeline.interrupt":
        this.silence();
        break;
      case "conversation.item.input_audio_transcription.completed":
        this.heard(event);
        break;
      case "response.output_audio_transcript.delta":
        if (event.item_id) this.botText.set(event.item_id, (this.botText.get(event.item_id) || "") + (event.delta || ""));
        break;
      case "response.output_audio_transcript.done": {
        if (!event.item_id) break;
        this.botText.delete(event.item_id);
        const text = String(event.transcript || "").trim().replace(/^["“”']+|["“”']+$/g, "").trim();
        if (text) this.save("assistant", text);
        this.saidSinceCaller += ` ${text}`;
        break;
      }
      case "response.done": {
        // A reply cut short keeps what was made of it
        this.botText.forEach((said) => {
          if (!said.trim()) return;
          this.save("assistant", said.trim());
          this.saidSinceCaller += ` ${said}`;
        });
        this.botText.clear();
        const requested = (event.response?.output || []).filter((item: { type?: string }) => item.type === "function_call");
        if (event.response?.status === "completed" && requested.length) void this.runTools(requested);
        break;
      }
      default:
        break;
    }
  }

  /** Her voice, as 8 kHz μ-law, in order; a checkpoint after each piece tells when it has been played */
  /* ── Music while connecting (a 3-way call): played on her line to the caller until the senior joins ── */
  private musicOn = false;
  private musicMark = "";
  private music: Buffer | null = null;

  private async startMusic() {
    this.music = await holdMusicForPhone().catch(() => null);
    if (!this.music?.length || this.finished || !this.streamId) return;
    this.musicOn = true;
    logger.info(`AI Calling: music while connecting (${this.sessionId})`);
    this.sendMusic();
  }

  private sendMusic() {
    if (!this.musicOn || !this.music || !this.streamId) return;
    for (let at = 0; at < this.music.length; at += PLAY_CHUNK)
      this.toPhone({ event: "playAudio", media: { contentType: "audio/x-mulaw", sampleRate: 8000, payload: this.music.subarray(at, at + PLAY_CHUNK).toString("base64") }, streamId: this.streamId });
    this.musicMark = `music-${++this.marks}`;
    this.toPhone({ event: "checkpoint", streamId: this.streamId, name: this.musicMark });
  }

  private stopMusic() {
    if (!this.musicOn) return;
    this.musicOn = false;
    this.musicMark = "";
    if (this.streamId) this.toPhone({ event: "clearAudio", streamId: this.streamId });
  }

  /* ── On hold (a 3-way call, until the senior joins): the music, and every few seconds (Calling Settings) one of her
     lines asking the caller to stay on the line — said in her voice straight away, not by the model (24 Nov 2026) ── */
  private holding = false;
  private holdTimer: ReturnType<typeof setTimeout> | undefined;
  private holdEveryMs = 20_000;
  private holdTurn = 0;

  private async startHold() {
    // The music first, at once (it was late: the settings were read before it)
    this.holding = true;
    // (what the caller says now may be them changing their mind: "मत मिलाओ", "एम्बुलेंस भेज दो")
    this.line.deliver({ type: "pipeline.waiting", on: true });
    await this.startMusic();
    const settings = await callingSettings().catch(() => null);
    this.holdEveryMs = (settings?.holdWaitSeconds || 20) * 1000;
    this.nextHoldLine();
  }

  private nextHoldLine() {
    clearTimeout(this.holdTimer);
    if (!this.holding || this.finished) return;
    this.holdTimer = setTimeout(() => void this.holdLine(HOLD_WAIT_LINES[this.holdTurn++ % HOLD_WAIT_LINES.length]), this.holdEveryMs);
  }

  /** One of her hold lines: the music stops for it, and comes back once it has played (setTalking) */
  private async holdLine(text: string) {
    clearTimeout(this.holdTimer);
    if (!this.holding || this.finished) return;
    // She is answering someone: this line waits for the next turn
    if (this.talking) return this.nextHoldLine();
    const audio = await this.line.within(() => synthesize(text, AbortSignal.timeout(15_000), false, this.sessionId)).catch(() => null);
    if (!audio || !this.holding || this.finished || this.talking) return this.nextHoldLine();
    logger.info(`AI Calling: on hold, she asks the caller to wait (${this.sessionId})`);
    this.speak(audio);
  }

  /** She has spoken while the caller is on hold: the music again, and her next line in a while */
  private resumeHold() {
    if (!this.holding || this.finished) return;
    if (this.music?.length && !this.musicOn && this.streamId) {
      this.musicOn = true;
      this.sendMusic();
    }
    this.nextHoldLine();
  }

  /** The hold is over: the senior joined, or wasn't reached, or the caller chose a call back */
  private endHold() {
    if (this.holding) this.line.deliver({ type: "pipeline.waiting", on: false });
    this.holding = false;
    clearTimeout(this.holdTimer);
    this.stopMusic();
  }

  private speak(audio: Buffer) {
    // She speaks (called by name, or the senior joined): the music stops first
    this.stopMusic();
    const mine = this.round;
    this.voice = this.voice
      .then(async () => {
        const ulaw = await forPhone(audio, this.volume);
        if (!ulaw?.length || mine !== this.round || this.finished || !this.streamId) return;
        for (let at = 0; at < ulaw.length; at += PLAY_CHUNK) {
          this.toPhone({
            event: "playAudio",
            media: { contentType: "audio/x-mulaw", sampleRate: 8000, payload: ulaw.subarray(at, at + PLAY_CHUNK).toString("base64") },
            streamId: this.streamId,
          });
        }
        this.lastMark = `said-${++this.marks}`;
        this.toPhone({ event: "checkpoint", streamId: this.streamId, name: this.lastMark });
        this.setTalking(true);
      })
      .catch((error) => {
        logger.warn(`AI Calling: couldn't play her voice (${this.sessionId}): ${error?.message}`);
      });
  }

  /** She was cut off: what is still playing or being made is dropped at once */
  private silence() {
    this.round += 1;
    this.lastMark = "";
    if (this.streamId) this.toPhone({ event: "clearAudio", streamId: this.streamId });
    this.setTalking(false);
  }

  private setTalking(on: boolean) {
    if (this.talking !== on) {
      this.talking = on;
      this.line.deliver({ type: "pipeline.playback", playing: on });
      // On hold: once she has finished speaking, the music again
      if (!on) this.resumeHold();
    }
    if (!on && this.ending) {
      clearTimeout(this.endTimer);
      this.endTimer = setTimeout(() => this.hangUpNow(), AFTER_GOODBYE_MS);
    }
    if (!on && this.handover) {
      const go = this.handover;
      this.handover = null;
      clearTimeout(this.endTimer);
      this.endTimer = setTimeout(go, AFTER_GOODBYE_MS);
    }
  }

  private heard(event: { item_id?: string; transcript?: string; logprobs?: { logprob: number }[] }) {
    const text = String(event.transcript || "").trim();
    if (!text || !event.item_id) return;
    if (misheard(text, event.logprobs) && !(this.start.conference && NAMED.test(text))) {
      logger.info(`AI Calling: ignored a noise heard as "${text.slice(0, 60)}" (${this.sessionId})`);
      this.line.deliver({ type: "response.cancel" });
      this.silence();
      this.line.deliver({ type: "conversation.item.delete", item_id: event.item_id });
      return;
    }
    // "Zor se boliye": her voice is louder from the next sentence on (she says so herself, VOICE RULES)
    if (LOUDER.test(text)) this.volume = Math.min(MAX_VOLUME, this.volume * 1.4);
    else if (SOFTER.test(text)) this.volume = Math.max(0.5, this.volume / 1.4);
    this.herLineBefore = this.saidSinceCaller;
    this.saidSinceCaller = "";
    this.callerLines.push(text);
    if (this.callerLines.length > 8) this.callerLines.shift();
    this.save("user", text);
  }

  /** What she asked for: her goodbye ends the call; the rest runs as in the website call, and she carries on */
  private async runTools(requested: { name?: string; call_id?: string; arguments?: string }[]) {
    let replyAgain = false;
    for (const tool of requested) {
      if (!tool.call_id || this.finished) return;
      const answer = (output: unknown) =>
        this.line.deliver({ type: "conversation.item.create", item: { type: "function_call_output", call_id: tool.call_id, output: JSON.stringify(output) } });
      if (tool.name === "end_conversation") {
        answer({ ok: true });
        this.ending = true;
        clearTimeout(this.endTimer);
        this.endTimer = setTimeout(() => this.hangUpNow(), GOODBYE_FALLBACK_MS);
        // Her goodbye may still be on its way to the phone: the call ends once it has been played
        void this.voice.then(() => !this.talking && this.setTalking(false));
        continue;
      }
      if (tool.name === "recording_consent") {
        const allowed = argsOf(tool.arguments).allowed === true;
        if (allowed && this.start.record) this.startRecording(this.start.callUuid);
        if (this.start.callId)
          void PhoneCall.updateOne({ _id: this.start.callId }, { $set: { recordingConsent: allowed ? "granted" : "declined" } }).catch(() => undefined);
        logger.info(`AI Calling: recording ${allowed ? "allowed" : "declined"} on ${this.start.callUuid} (${this.sessionId})`);
        answer({
          ok: true,
          next: allowed
            ? 'Thank them in a few words ("धन्यवाद जी।") and carry on; ask how you can help if you don\'t know yet.'
            : 'Say it is fine: "कोई बात नहीं जी, यह कॉल रिकॉर्ड नहीं होगी।" and carry on; ask how you can help if you don\'t know yet.',
        });
        replyAgain = true;
        continue;
      }
      if (tool.name === "transfer_to_team") {
        const asked = argsOf(tool.arguments);
        this.transferTopic = String(asked.topic || "").trim().slice(0, 200);
        this.transferTeam = String(asked.team || "").trim().slice(0, 80);
        /* She stays on (Calling Settings permitting) unless the caller said no to her staying, or it is urgent (a death
           just now, an accident: the senior takes it alone, at once). The model's stay_on_call false alone isn't enough. */
        const lastLine = this.callerLines[this.callerLines.length - 1] || "";
        const refused = (ASKED_TO_STAY.test(this.herLineBefore) && SAID_NO.test(lastLine.trim())) || NOT_LISTENING.test(this.callerLines.join(" \n "));
        const urgent = isUrgent(this.callerLines.join(" \n "));
        this.staysOnTransfer = !refused && !urgent;
        this.stayReason = refused ? "the caller said no to her staying" : urgent ? "urgent" : asked.stay_on_call === false ? "the model said no, but the caller didn't" : "allowed";
        logger.info(
          `AI Calling: transfer asked on ${this.start.callUuid} — stay: ${this.staysOnTransfer ? "yes" : "no"} (${this.stayReason}; model's stay_on_call: ${String(asked.stay_on_call)}; topic: ${this.transferTopic || "-"})`
        );
        if (!this.start.transferTo || this.handover || this.handedOver) {
          answer({ ok: false, next: "The call can't be connected to a person now. Say sorry, and offer a call back from the team (request_callback) instead." });
          replyAgain = true;
          continue;
        }
        answer({ ok: true });
        let started = false;
        const go = () => {
          if (started) return;
          started = true;
          this.handover = null;
          void this.handOver();
        };
        this.handover = go;
        clearTimeout(this.endTimer);
        this.endTimer = setTimeout(go, HANDOVER_FALLBACK_MS);
        /* Nothing said to them before it (only the transfer asked for): she says HANDOVER_LINE first, and the call is
           handed over once it has played (setTalking), never in silence */
        if (!HOLD_ON_SAID.test(this.saidSinceCaller)) {
          logger.info(`AI Calling: transfer asked with no line to the caller: "please stay on the line" said first (${this.sessionId})`);
          const line = this.start.stayOnTransfer && this.staysOnTransfer ? HANDOVER_LINE_STAY : HANDOVER_LINE;
          this.saidSinceCaller += ` ${line}`;
          this.line.deliver({ type: "pipeline.say", text: line });
          continue;
        }
        // Her "connecting you" line may still be on its way to the phone: the call is handed over once it has played
        void this.voice.then(() => !this.talking && this.setTalking(false));
        continue;
      }
      // On hold for the senior, the caller doesn't want the call connected any more: she helps them herself
      if (tool.name === "cancel_transfer") {
        if (this.holding) {
          this.stopWaiting("declined");
          answer({ ok: true, next: "Stopped: the senior isn't rung any more, and your line about it was said. If they have already said what they need (an ambulance, some information), help with it now in one short reply (an emergency: 108 / 112 first); otherwise say nothing more and wait for them." });
        } else answer({ ok: false, next: "No transfer is waiting now: carry on." });
        replyAgain = true;
        continue;
      }
      if (tool.name === "continue_typing") {
        answer({ ok: false, note: "This is a phone call: they can't type. Carry on talking with them." });
        replyAgain = true;
        continue;
      }
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(tool.arguments || "{}");
      } catch {
        // no arguments
      }
      // A call back asked for while on hold (they'd rather not wait): the waiting ends, and she talks with them again
      if (tool.name === "request_callback" && this.holding) this.stopWaiting();
      let output: unknown = { ok: false };
      try {
        output =
          tool.name === "search_knowledge"
            ? await this.lookUp(String(args.query || ""))
            : (await runCallTool(this.sessionId, String(tool.name || ""), args, this.start.visitor)).output;
      } catch (error: any) {
        logger.warn(`AI Calling: ${tool.name} failed (${this.sessionId}): ${error?.message}`);
      }
      answer(output);
      replyAgain = true;
    }
    if (replyAgain && !this.finished) this.line.deliver({ type: "response.create" });
  }

  /**
   * transfer_to_team. She stays on the call (Calling Settings): the call moves into a Multiparty Call, where the team
   * member's phone is dialled and she joins again on a new line (calling.conference.ts). Otherwise — or if that move
   * fails — her stream ends and Plivo goes on to the <Dial> after it in the answer XML (the team's phone rings), which
   * needs nothing to reach us, so a lost tunnel or network can't drop the caller.
   */
  private async handOver() {
    traceStep(this.sessionId, "phone", "transfer", "handing the call to the team");
    if (this.finished) return;
    this.handedOver = true;
    // Her hold lines made now, in case the senior doesn't pick up (each then plays at once)
    if (this.start.callId) warmHoldLines(this.start.callId);
    // The music at once, while the call is moved to the senior (it went silent for a few seconds: 24 Nov 2026)
    await this.startMusic().catch(() => undefined);
    // She stays on it (Calling Settings), unless the caller didn't allow her to
    const stay = Boolean(this.start.stayOnTransfer && this.start.callId && this.staysOnTransfer);
    // Who it rings, in turn (Transfer Team: the team's Tier 1 → Tier 2 → Tier 3 → HOD → Super HOD → Admin)
    const chain = await transferChain({ topic: this.transferTopic, team: this.transferTeam }).catch(() => []);
    logger.info(`AI Calling: transfer list for ${this.start.callUuid}: ${chain.map((c) => `${c.name || "number"} (${c.level})`).join(" → ") || "Calling Settings' number"}`);
    // Why she stays or leaves, in the log (Calling Settings off, the caller said no, urgent)
    const why = !this.start.stayOnTransfer ? "Calling Settings: stays off" : !this.start.callId ? "no call record" : this.stayReason || "allowed";
    logger.info(`AI Calling: handing ${this.start.callUuid} to the team${stay ? ", staying on the call" : ", not staying"} (${why}) (${this.sessionId})`);
    if (this.start.callId)
      await PhoneCall.updateOne(
        { _id: this.start.callId },
        {
          $set: {
            transfer: {
              to: chain[0]?.phone ? `+${chain[0].phone}` : this.start.transferTo,
              at: new Date(),
              status: "connecting",
              ...(this.transferTopic ? { topic: this.transferTopic } : {}),
              ...(stay ? { stay: true } : {}),
              ...(chain.length ? { chain: chain.map(({ name, designation, phone, level, team }) => ({ name, designation, phone, level, team })) } : {}),
            },
          },
        }
      ).catch((error) => logger.warn(`AI Calling: couldn't note the handover of ${this.start.callUuid}: ${error?.message}`));
    const plivo = await resolvePlivo(this.start.configId).catch(() => null);
    if (stay && plivo && publicUrl()) {
      try {
        const q = new URLSearchParams({ call: this.start.callId, ...(plivo.configId ? { cfg: plivo.configId } : {}) });
        await transferCall(plivo.account, this.start.callUuid, `${publicUrl()}/api/calling/plivo/conference?${q}`);
        // The stream with her holds the call: stopped, so Plivo moves it into the conference
        await stopStreams(plivo.account, this.start.callUuid).catch((error) => logger.warn(`AI Calling: couldn't stop the stream of ${this.start.callUuid}: ${error?.message}`));
        this.finish();
        return;
      } catch (error: any) {
        logger.warn(`AI Calling: couldn't move ${this.start.callUuid} into a conference, handing it over plainly: ${error?.message}`);
        if (this.start.callId) await PhoneCall.updateOne({ _id: this.start.callId }, { $unset: { "transfer.stay": "" } }).catch(() => undefined);
      }
    }
    /* A plain transfer: the call moves to its first ring (the first on the list); if that can't be done, her stream
       ends and the <Dial> in the answer rings (the first number known then) */
    if (plivo && publicUrl() && chain.length && this.start.callId) {
      try {
        const q = new URLSearchParams({ call: this.start.callId, ...(plivo.configId ? { cfg: plivo.configId } : {}) });
        await transferCall(plivo.account, this.start.callUuid, `${publicUrl()}/api/calling/plivo/ring-team?${q}`);
      } catch (error: any) {
        logger.warn(`AI Calling: couldn't move ${this.start.callUuid} to its first ring, the answer's dial goes on: ${error?.message}`);
      }
    }
    // Stopped by Plivo; if that request fails, the line closing (finish) ends the stream too
    if (plivo) await stopStreams(plivo.account, this.start.callUuid).catch((error) => logger.warn(`AI Calling: couldn't stop the stream of ${this.start.callUuid}: ${error?.message}`));
    this.finish();
  }

  /** On hold, the caller chose a call back, or doesn't want the call connected any more ("declined"): no more ringing the
      senior (the phone ringing now is let go), and she answers them without her name */
  private stopWaiting(why: "callback" | "declined" = "callback") {
    this.endHold();
    this.line.deliver({ type: "pipeline.listen", whenNamed: "" });
    logger.info(`AI Calling: the caller ${why === "declined" ? "asked not to connect the call" : "chose a call back"} instead of waiting on hold (${this.sessionId})`);
    if (!this.start.callId) return;
    const callId = this.start.callId;
    void PhoneCall.findOneAndUpdate({ _id: callId, "transfer.status": "connecting" }, { $set: { "transfer.status": why === "declined" ? "declined" : "no-answer" } }, { new: false })
      .lean<any>()
      .then(async (before) => {
        const ringing = before?.transfer?.ringRequest;
        if (!ringing) return;
        const plivo = await resolvePlivo(this.start.configId);
        if (plivo) await cancelRequest(plivo.account, String(ringing));
      })
      .catch((error) => logger.warn(`AI Calling: couldn't stop ringing the senior for ${callId}: ${error?.message}`));
  }

  /** Plivo records the call (once): from the start, or once the caller allowed it */
  private startRecording(callUuid: string) {
    if (this.recording || !callUuid) return;
    this.recording = true;
    void resolvePlivo(this.start.configId).then((p) => p && recordCall(p.account, callUuid, webhookUrls(p.configId).recording));
    if (this.start.callId) void PhoneCall.updateOne({ _id: this.start.callId }, { $set: { recordingStartedAt: new Date() } }).catch(() => undefined);
  }

  /** search_knowledge: the agent's own files first, then the AI Training (unless the agent doesn't use it) */
  private async lookUp(query: string) {
    const q = query.slice(0, 300);
    const [own, taught] = await Promise.all([
      searchDocs(this.start.docIds, q).catch(() => []),
      this.start.useAiTraining
        ? runCallTool(this.sessionId, "search_knowledge", { query: q }, this.start.visitor)
            .then((r) => ((r.output as { results?: { title: string; text: string }[] })?.results || []) as { title: string; text: string }[])
            .catch(() => [] as { title: string; text: string }[])
        : Promise.resolve([] as { title: string; text: string }[]),
    ]);
    return { results: [...own.map(({ title, text }) => ({ title, text })), ...taught].slice(0, 6) };
  }

  /** Saved in the order it was said, for the team (Chat Conversations) */
  private save(role: "user" | "assistant", text: string) {
    this.saving = this.saving
      .then(() => saveCallTurn({ sessionId: this.sessionId, role, heard: text.slice(0, 3000), visitor: this.start.visitor, visitorName: this.start.visitorName }))
      .catch((error) => logger.warn(`AI Calling: couldn't save a line of ${this.sessionId}: ${error?.message}`));
  }

  private finish() {
    if (this.finished) return;
    this.finished = true;
    clearTimeout(this.endTimer);
    clearTimeout(this.holdTimer);
    this.holding = false;
    this.round += 1;
    // The pipeline shuts down: the minutes are counted and the case notes updated
    this.line.shut();
    if (this.plivo.readyState === WebSocket.OPEN) this.plivo.close(1000, "Call ended");
    if (this.conference && this.start.callId) removeConferenceLine(this.start.callId, this.conference);
    // Her part of a 3-way call ends with the call itself, which is settled by its hangup
    if (!this.start.conference) settleCall(this.start.callUuid, this.start.configId);
    logger.info(`AI Calling: line closed for ${this.start.callUuid} (${this.sessionId})`);
  }
}

/** Accepts Plivo's audio WebSockets (/api/calling/plivo/ws?token=…) on the HTTP server */
export const attachPhoneSocket = (server: Server) => {
  allowUpgradePaths(PHONE_WS_PATHS);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url || "/", "http://localhost");
    if (!PHONE_WS_PATHS.includes(url.pathname)) return;
    const token = url.searchParams.get("token") || "";
    const start = waiting.get(token);
    waiting.delete(token);
    let line: PhoneLine | null = null;
    const close = () => line?.hangUpNow();
    const claimed = start && start.expires > Date.now() ? claimPipelineCall(token, close) : null;
    if (!start || !claimed) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      line = new PhoneLine(ws, claimed.sessionId, start, claimed.instructions, claimed.name, close);
    });
  });
};
