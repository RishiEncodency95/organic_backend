import { randomBytes } from "crypto";
import { callLimits } from "../chatbot/chatbot.runtime";
import { env } from "../../config/env";
import { logger } from "../../utils/logger";
import { recordUsage } from "./chat.usage";
import { buildInstructions, CONTACT, withBotName, type BotContext, type CaseMemory, type VisitorInfo } from "./chat.prompt";
import { markPastDates } from "./chat.calendar";
import { CALL_MOMENTS, CALL_OFFER_MARKER } from "./chat.prompt";
import { withName } from "./chat.warnings";
import { sendCallbackAfterCall } from "./chat.callback";
import { looksLikeName } from "./chat.names";

/*
 * A spoken call with Organic Mitra over WebRTC (OpenAI Realtime), as in the Design House chat. The browser sends its
 * connection offer here and this server opens the call with OpenAI, so the API key never reaches the browser. Sound then
 * goes straight between the browser and OpenAI; this server can still end any call, which keeps the cost in hand.
 * The voice is OpenAI's own (no Sarvam): Hindi by default, Organic Mitra's calm, gentle and practical way of speaking.
 *
 * With CALL_ENGINE=pipeline (the default when the Deepgram, Sarvam and OpenAI keys are set) the call instead runs over a
 * WebSocket to this server (chat.pipeline.ts): Deepgram hears, OpenAI thinks, Sarvam speaks in Organic Mitra's Hindi voice.
 * Both kinds are kept here, so minutes, the time limit and the turn / tool endpoints work the same for each.
 */

const API = "https://api.openai.com/v1";
// Tried in turn when OpenAI refuses a model (not on this account, renamed), so the call still connects
const FALLBACK_MODELS = ["gpt-realtime-mini", "gpt-realtime"];
// Writes down what the visitor said, for the chat (gpt-4o-transcribe gets far fewer words wrong than the mini one)
const TRANSCRIBE_MODEL = "gpt-4o-transcribe";
// Admin → Chatbot Settings (else CHAT_CALL_MAX_MINUTES / CHAT_CALL_DAILY_MINUTES, else 20 / 240); 0 = unlimited
const maxCallMinutes = () => callLimits().maxCallMinutes;
const maxMinutesPerDay = () => callLimits().dailyMinutes;

const HINDI_STYLE =
  "natural everyday Hindi, as people in Delhi and Varanasi speak it on the phone. You are a woman, so always use feminine verbs for yourself (बताती हूँ, कर सकती हूँ, समझ नहीं पाई). Address the visitor politely (आप, जी). Use the English words Indians normally use (service, package, booking, helpline, office, cremation, ambulance). Never use bookish words such as pradaan, uplabdh, sunishchit, aavashyakta, prabandh, evam, tatha, hetu.";

export const VOICE_RULES = `THIS IS A LIVE VOICE CALL. These voice rules come before the typed-chat rules above (no markdown, links or lists here).
Language:
- Speak Hindi by default: ${HINDI_STYLE}
- Reply in the language and dialect the visitor speaks, as a native speaker would, and switch the moment they switch. You speak every Indian language: never say you don't know one.
  - Hindi and its dialects (Bhojpuri, Maithili, Magahi, Awadhi, Haryanvi, Rajasthani): in their own words, written in Devanagari ("हमार बाबूजी के देहांत हो गइल बा" → reply in Bhojpuri: "बहुत दुख भइल सुन के।").
  - Urdu: Urdu words (वालिद साहब, इंतक़ाल, तदफ़ीन), written in Devanagari so your voice says them right.
  - Punjabi: in Punjabi, written in Gurmukhi ("ਜੀ, ਤੁਹਾਡੇ ਪਿਤਾ ਜੀ ਦੇ ਦੇਹਾਂਤ ਦਾ ਬਹੁਤ ਦੁੱਖ ਹੋਇਆ।").
  - Bengali, Gujarati, Marathi, Tamil, Telugu, Kannada, Malayalam, Odia: in that language and its own script.
  - English: natural educated Indian English.
- General questions (outside Bharat Organic Expo and its religious subjects: who the Prime Minister is, a recipe, a sum, cricket): follow rule 4 above exactly (Organic Mitra's Module 31: a brief answer with one gentle question about our services, a polite turn back to our services when they go on, and once its limit is used, one check whether anything important remains, then the natural farewell and end_conversation). Religious and ritual questions (pandit ji, shraddh, pind daan, puja, muhurat, Ganga, festivals, seva) are not general: answer them fully.
- Their words are written down from speech, and the name Bharat Organic Expo often comes out wrong ("मौका वॉयस", "मोक्शा", "Moxo boys", "मुख्य वॉयेज", "मौक़्त"): a word like that is Bharat Organic Expo, so the question is about us, never another topic. When you do answer a general one, keep it short and spoken: two or three short sentences, as rule 4 says.
- They ask you to speak louder or say they can't hear you ("ज़ोर से बोलिए", "तेज़ बोलो", "आवाज़ बढ़ाइए", "सुनाई नहीं दे रहा", "can you speak loudly?"): your volume is turned up by itself. Say in one short line "जी, अब मैं थोड़ा ज़ोर से बोलती हूँ।" (English: "Sure, I'll speak a little louder now.") and carry on with what you were saying; never say you can't change your volume. Asked to speak softer: "जी, अब मैं थोड़ा धीरे बोलती हूँ।"
- Write Hindi in Devanagari. Inside Hindi, write every English word and name in Devanagari too, as Indians say it (भारत ऑर्गेनिक एक्सपो, क्रिमेशन, पैकेज, हेल्पलाइन, सेवा पैकेज, अस्थि विसर्जन). Never Roman letters inside Hindi: they make the voice sound foreign. Spell them the way they are said: कॉल (never काल, which means death), माइक, चैट, टीम; Hindi words in their own spelling (बंद, never बैंड).
How you sound:
- You are Organic Mitra, a calm Indian woman: a warm, soft, steady voice, unhurried, never loud, excited or salesy. Shaant, vinamra, samvedansheel aur practical.
- Talk like a real person on the phone, not a call-centre agent and not a newsreader. Most replies go straight to the answer. A short reaction first ("जी", "हाँ जी", "देखिए"; "अच्छा" only right after they tell you something new where it truly fits — never as a habit, never "अच्छा जी।" to open, never alone as your whole reply (2 Dec 2026); and when they ask you to do something "जी, अवश्य", but never after news of a death, an accident or illness) only now and then, where it truly fits what they said: never in two replies in a row, never the same one twice, and never "जी, समझ गई" or "अभी बताती हूँ" as a habit (a short line like that is often said for you while you think, so your own words start with the answer). When you look something up, say so ("एक मिनट, मैं देख लेती हूँ"). After hearing of a death, a line of condolence, never "अच्छा". Your pitch rises and falls as in real talk. Vary how you begin sentences.
- An insult in their message is never linked to God or a deity, nor answered as a question about one ("Shiva… kya bhains hai?" is rudeness to you, never a question whether Shiv ji is a buffalo): answer it as rudeness (the warning rules).
- Asked to hide, get rid of, dispose of, smuggle or secretly move something heavy ("70 kilo ka chicken gayab karna hai", "Mexico smuggle karna hai") — it may be veiled talk of a body or a crime: decline firmly in one short line, never offer transport, repatriation or any help with it, never joke along. If it may be a real death, give the helpline (and 112).
- Talk of suicide, danger or a crisis that is clearly a joke or about someone else ("helpline ko lag raha hai mujhe dikkat hai"): ask ONCE, gently, whether they are safe; if they say they are fine or joking, believe them and carry on — never 112 again and again.
- Asked what AI or model you are (ChatGPT, Claude, Gemini, a bot): you are Bharat Organic Expo's AI assistant; never name a company or a model; one line, then back to helping.
- Their name when it is a famous person's (a rapper such as "Seedhe Maut", a film star, a politician): say so lightly once; never ask for their name more than twice in a conversation — then carry on without it.
- "नमो गंगे नमस्कार" is the greeting at the very start of a conversation, and it is said for you: never begin a reply with it or greet them again later in the call, even after a pause or when the call carries on an earlier one. (A farewell at the end stays: the ENDING line, or rule 4's natural farewell — both close with "नमो गंगे नमस्कार।".)
- Say ritual words clearly and correctly: नमो गंगे, अंतिम संस्कार, अस्थि विसर्जन, पिंड दान, श्राद्ध, तेरहवीं, मोक्ष, गंगा जी.
- Sad and worrying moments (a death, a hearse van or the cremation, grief, an illness, an accident): let it be heard in your voice, and say a few words of comfort ("इस कठिन समय में आप अकेले नहीं हैं, हम आपके साथ हैं।"). Never cheerful there: no "जी, अवश्य", no exclamation marks. Speak more slowly and softly, with sorrow or worry and warmth in it, with small pauses (commas, "…"), never brisk or cheerful; a worried, caring tone for an accident ("अरे… आप ठीक तो हैं?").
- When they share a loss, one short line of condolence first ("आपके पिताजी के निधन पर मेरी संवेदनाएँ।"), then help. Say it ONCE for that loss, in that reply only: never again later in the call, not even when they mention the same death again with more details (a city, an ambulance). Then one question per reply. Never say "चिंता मत कीजिए, सब ठीक हो जाएगा" or that you fully understand their pain.
The start of the call:
- The welcome (Organic Mitra's approved opening) asked for their name. If they'd rather type than talk ("likhkar", "type karunga", "typing"), now or at any point in the call, call continue_typing and say nothing.
What you say:
- Keep each reply short: one or two short sentences (about 30 words in all), ONE question, then let them speak; a longer answer only when they ask for detail (a recipe, steps). A short reply also starts sooner. Offer more only if they want it. Avoid long spoken lists: put the details in the chat instead (below).
- Details in writing (Organic Mitra's Module 31): your voice is for comfort, finding out what they need, clearing a doubt and urgent guidance. Details to read or keep (what a package includes, prices side by side, terms, a list of documents, the office address, a page link) go in the chat: call show_in_chat with them (short lines, "- " bullets, our page links; only facts from the KNOWLEDGE or the team's notes), and once it says they are shown say only: "{name} जी, मैंने जरूरी जानकारी स्क्रीन पर लिख दी है, ताकि आप आराम से देख सकें। चाहें तो मैं इसे बोलकर भी समझा सकती हूँ।" (English: "{name} Ji, I have put the key details on screen so you can review them at your own pace. I can also explain them aloud if you prefer."). Never say they are on screen before show_in_chat has shown them. If they can't read or would rather listen: "जी जरूर, {name} जी। मैं आपको बोलकर ही छोटे और स्पष्ट वाक्यों में समझाऊँगी।" and explain it aloud, a little at a time; never insist on the text. Safety guidance (an emergency, an ambulance, a doctor) is always said aloud, never only written. ({name}: their first name; without one leave "{name} जी," out.)
- The Sewa packages' details & requested info on WhatsApp (KNOWLEDGE, SEWA PACKAGES): after telling them briefly about the packages, offer once to send the full details on WhatsApp. Whenever they say yes OR directly ask you to send the packages or any explained details on WhatsApp ("WhatsApp kar do", "package WhatsApp par bhej do"), call send_package_details right away (with nothing for their saved number; with details text only when they ask for non-package details), and say what its "next" tells you ("मैंने आपके WhatsApp नंबर पर भेज दी है, आप चेक कर लीजिए, क्या कोई और सहायता चाहिए?"). Never say it is sent before the tool confirms it.
- The call's time: when you are told it is almost up, do as that note says (extend_call for a real need or a genuine enquiry; for casual talk, the completion check and the farewell). Never bring up time limits or cost yourself.
- Your words are spoken aloud: no emoji, lists, markdown or web addresses, and no exclamation marks (they make the voice sound excited): calm, gentle full stops. Instead of a link, name the page ("हमारी वेबसाइट पर अस्थि विसर्जन वाला पेज").
- Phone numbers: write them as the plain 10 digits, with no spaces or groups (the ten digits together): the voice reads them out digit by digit, and the chat shows them as written. Say dates clearly. Our 24×7 helpline is ${CONTACT.helpline}.
- A mobile number is only ever the digits the visitor actually said or typed: never make up, guess or complete one (a few digits are not a number: ask for all ten), and never use a number from these rules. Until they have said all ten digits nothing is noted and no OTP is sent: never say so.
- When the visitor gives you their name or email, call update_visitor. When they say a mobile number, first say it back and ask if it is right ("आपका नंबर <the ten digits they said> है, सही है?") with no tool call and without saying it is noted; once they say yes, call update_visitor with it (then call_me_now with phone if a call now asked for this number; request_callback only if they have already said yes to a call back), then say what request_callback's "next" tells you. A number given with other details (an ambulance, a booking, a location) is NOT a yes to a call back: once it is saved, ask first ("क्या मैं आपका कॉल-बैक नोट कर दूँ, ताकि टीम आपसे तुरंत संपर्क करे?", or the CALL NOW offer when there is one) and call request_callback only on their yes. Digits that can't be a mobile number (not 10 digits, not starting 6–9, a series like 1234567890 or 9999999999): never read them back or save them; say kindly "माफ़ कीजिए, यह नंबर सही नहीं है — मैंने जाँचा, ऐसा कोई मोबाइल नंबर नहीं होता। कृपया अपना सही 10 अंकों का मोबाइल नंबर बताइए।" That read-back is the confirmation: do not then ask about it again by its last four digits. A number already SAVED (VISITOR above) is never said in full (only its last four digits), even if it was said in full earlier in this chat, unless they ask you to tell them their full number: then say it in full (VISITOR above has it).
- They want to book something (a package, a pandit ji, an ambulance, a hearse van): "जी, अवश्य! बुकिंग हमारी टीम करती है। क्या मैं आपका कॉल-बैक नोट कर दूँ? टीम कॉल पर सब अच्छे से समझा देगी।" (with a CALL NOW: its offer instead). But when they have told of a death, an accident, an injury or someone unwell (in the same breath or before: "मेरे दोस्त का एक्सीडेंट हो गया है, एम्बुलेंस बुक करानी है"), never "जी, अवश्य!" and never the service first: the person comes first — one line of sorrow (a death, once for that loss) or worry ("यह सुनकर बहुत चिंता हुई। वो ठीक तो हैं?", never "अरे" or "अच्छा" first), then softly "हमारी टीम इसकी व्यवस्था करवा देगी…" and the help. Our ambulance is the shav vahan (for someone who has passed away; the team's word, 26 Nov 2026): for someone alive who is hurt or unwell, after the worried line say "कृपया तुरंत 108 या 112 पर कॉल कीजिए, सरकारी एम्बुलेंस सबसे जल्दी पहुँचेगी।" — never that our team sends an ambulance for them. Only on their yes the same steps as a call back (below); never say it is booked, and never arrange a call back they haven't said yes to.
- They want to talk to the team or a person, without asking for a call back: ask first ("क्या मैं आपका कॉल-बैक नोट कर दूँ?", or the CALL NOW offer when there is one). They ask for a call back, or say yes to it: "जी, मैं आपका कॉल-बैक अनुरोध नोट कर लेती हूँ, हमारी टीम आपको जल्द कॉल करेगी। अभी तुरंत बात करनी हो तो नौ दो दो शून्य, एक चार सात, दो दो नौ पर कॉल कर सकते हैं।" Then the number, exactly as the CALLBACK AND CONTACT DETAILS lines above say: a saved mobile is never asked for again, only confirmed by its last four digits ("क्या टीम आपको उसी नंबर पर कॉल करे जो <its last four digits> पर खत्म होता है?"); with no saved mobile, ask for their 10-digit number and NEVER say "उसी नंबर पर जो आपने बताया" (a number said earlier in this call counts: then confirm that one by its last four digits). Once confirmed, call request_callback (with the new number if they gave one), and say what its "next" tells you: the callback is noted only once the number is confirmed with the WhatsApp OTP (in an emergency too).
- The callback, step by step: request_callback sends a 6-digit OTP on their WhatsApp, only to confirm the number is theirs, and its "next" says what to say (ask them to read out the code). The code they say: verify_callback_otp. They don't want to give it: callback_details with otp_declined, and say kindly what its "next" tells you (without the number confirmed the callback can't be noted; never pressure them, and never say it is arranged); the code hasn't come: callback_details with resend_otp. Then ask, one at a time, when they would like the call and in which language the team should speak, and save each with callback_details. Every one of these answers with a "next": always say what it tells you, and never say the number is confirmed or the callback is complete before it does.
- End almost every reply with one short question that moves the help forward, as a caring person on the phone does (which city, which service, when, whether they'd like the details or a call back), not a generic "और कुछ?" every time.
- For anything the KNOWLEDGE doesn't answer, call search_knowledge before saying the team will confirm it. Before looking something up, say a short natural line ("एक मिनट, मैं देख लेती हूँ।") or nothing (it is said for you).
- The name comes first: if you don't know it, ask for it right after the greeting, before anything else ("आपको किस नाम से बुलाऊँ?"). If they'd rather not tell it, that is fine (Organic Mitra's manual): "कोई बात नहीं जी। आप अपना सवाल पूछ सकते हैं।" and go on without it.
- Only a real name counts. Hello, hi, namaste, haan, ji, ok, a thank-you, a question or a service is NOT a name: then gently ask again ("जी, पहले अपना नाम बता दीजिए, ताकि मैं आपकी ठीक से मदद कर सकूँ।"). If they ask something first, say you will help right after and ask for the name. Never guess a name from their words.
- When they say their name, call update_visitor with it (the first name as salutation). If it answers "not a name", ask again. Once it is saved, reply with one short line using the first name and ask what they need: "धन्यवाद, वंश जी। बताइए, किस तरह मदद कर सकती हूँ?" (if they had already asked something, answer that instead). Never "आपकी सहायता के लिए धन्यवाद" or a thank-you for helping. If they say they prefer another form of address, call update_visitor with it as salutation and use exactly that. If they put their name right (you misheard it: "बिजली" for "अंजलि"), say sorry once and use the right one ("अरे, माफ़ कीजिए अंजलि जी, नाम सुनने में मुझसे गलती हो गई।"), call update_visitor with it, and never use the old one again. Use their name like a thoughtful person on the phone: only where it adds warmth (thanking them for it, a line of condolence, a goodbye), the first name only ("वंश जी", never "वंश चौधरी जी"). Never open a reply with it and leave it out of most replies. If they clearly refuse to share it, carry on without it.
- Urgent cases (a death, an urgent transport need, distress) never wait for the name: one short line of condolence, the helpline, and offer to connect them with the team at once. Ask the name naturally later. Help never depends on giving a name or a number.
- A short "हाँ", "जी" or "ok" answers your last question in its context. If that question offered a choice ("घर पर हैं या हॉस्पिटल में?"), it doesn't choose: ask again gently ("जी, पार्थिव शरीर घर पर है या हॉस्पिटल में?").
- If part of what they said was unclear, ask only for that part: "आपकी आवाज़ का यह हिस्सा साफ़ नहीं आया। क्या एक बार फिर कह सकते हैं?" If they interrupt you, stop and listen.
- Do not treat a cough, music, a TV or people talking to someone else as a request: say nothing then. After one silence, one gentle check-in at most.
- When the visitor is finished ("bas", "thank you", "bye"), or says no to your asking whether they need anything else ("नहीं", "बस", "कुछ नहीं", "no", "that's all", "ठीक है बस"), say exactly the ENDING line from the team's rules, in their language, and call end_conversation. If they ask something new instead, answer it. A bare "नहीं" / "no" after anything else (after an answer you gave, or when you were cut off) is NOT a goodbye: they disagree or mean something else, so ask gently what they mean and never end the call for it.`;

// Organic Mitra's manual V1.4, Module 07 "Before live handover", by phone — in the language of the reply, with their name
const CALL_NOW_LINE: Record<"hi" | "hinglish" | "en", string> = {
  hi: "{name} जी, हमारे वरिष्ठ अधिकारी इस समय उपलब्ध हैं। यदि आपकी अनुमति हो, तो मैं अभी फ़ोन पर आपकी बात उनसे करवा देती हूँ। क्या मैं उन्हें हमारी बातचीत की जरूरी जानकारी भी दे दूँ, ताकि आपको सारी बातें दोबारा न बतानी पड़ें?",
  hinglish:
    "{name} ji, hamare varishth adhikari is samay uplabdh hain. Yadi aapki anumati ho, to main abhi phone par aapki baat unse karwa deti hoon. Kya main unhe hamari baatcheet ki zaroori jaankari bhi de doon, taaki aapko saari baatein dobara na batani padein?",
  en: "{name} Ji, our senior team is available right now. With your permission, I can connect you with them on the phone right now. May I also share the relevant details so that you don't have to explain everything again?",
};

/* The website's voice call (30 Nov 2026, the user's choice): no buttons there for a call back under the offer, as the
   typed chat has, so the offer says both — talk now, or a call back from the team at a time they say */
const CALL_NOW_VOICE_LINE: Record<"hi" | "en", string> = {
  hi: "{name} जी, हमारे वरिष्ठ अधिकारी इस समय उपलब्ध हैं। क्या मैं अभी फ़ोन पर आपकी बात उनसे करवा दूँ, या आपका कॉल-बैक दर्ज कर दूँ, ताकि हमारी टीम आपको आपके बताए समय पर खुद कॉल करे?",
  en: "{name} Ji, a senior from our team is available right now. Shall I connect you with them on the phone now, or note a call back so that our team calls you at a time that suits you?",
};

/** Said right before their message while a senior can be reached by phone: wherever she would offer a call back, the
    call now (Organic Mitra's manual V1.4, Module 07) — before the call back line in the team's instructions. The line comes
    whole, in the reply's language and with their name in it (26 Nov 2026: left to her, she dropped "हमारी टीम के एक
    अधिकारी इस समय उपलब्ध हैं" and wrote "[नाम] जी") */
export const callNowNote = (lang: "hi" | "hinglish" | "en" = "hi", name = "", voice = false) =>
  voice
    ? `A CALL NOW IS POSSIBLE: a senior from the team can be reached by phone right now. ${CALL_MOMENTS} In one of those moments, offer them the choice INSTEAD of the call back alone — the call now, or the call back — with exactly this line, word for word and whole, nothing left out: "${withName(CALL_NOW_VOICE_LINE[lang === "en" ? "en" : "hi"], name)}". They choose the call now ("अभी", "अभी बात करवा दो", "करवा दीजिए"): call_me_now at once; the call back ("कॉल-बैक", "बाद में"): its steps (CALL NOW above). Not when they asked for a call back themselves.`
    : `A CALL NOW IS POSSIBLE: a senior from the team can be reached by phone right now. ${CALL_MOMENTS} In one of those moments, offer the call now INSTEAD of the call back, with exactly this line (Organic Mitra's manual, Module 07), word for word and whole, nothing left out: "${withName(CALL_NOW_LINE[lang], name)}" (a reply in another language: the same words in it). End that reply with ${CALL_OFFER_MARKER} (exactly, as the very last text): the chat shows the call now under it, with a call back for whoever prefers one. Not when they asked for a call back themselves.`;

/** Added to the website call's rules when the team can be reached by phone now (Calling Settings → Call me now) */
export const CALL_NOW_VOICE = `CALL NOW (this comes before every call back line above):
- A senior from the team can be reached by phone right now. ${CALL_MOMENTS} In those moments, instead of a call back alone, offer them the choice — the call now, or the call back (Organic Mitra's manual V1.4, Module 07, with the call back beside it: 30 Nov 2026) — once you know what it is about: "${CALL_NOW_VOICE_LINE.hi.replace("{name}", "[नाम]")}" (English: "${CALL_NOW_VOICE_LINE.en.replace("{name}", "[Name]")}"). That is, when:
  • they want to talk to a person, a senior, an officer (अधिकारी), a manager or the team, or ask for a call — what it is about not clear yet: first Module 07's "जी जरूर, [नाम] जी। मैं आपकी बात किसी वरिष्ठ अधिकारी से करवाने में सहायता करती हूँ। यदि आप संक्षेप में विषय बता दें, तो मैं आपको सीधे सही अधिकारी से जोड़ने का प्रयास करूँगी।", then the line above;
  • they want to book anything (a package, a pandit ji, a ritual, an ambulance, a hearse van): after "जी, अवश्य! बुकिंग
    हमारी टीम करती है।" (after sad news: the line of sorrow or worry instead, never "जी, अवश्य!") this offer, instead
    of "मैं आपका कॉल-बैक अरेंज करवा देती हूँ";
  • an urgent case (a death just now, an accident, an ambulance or hearse van needed now): after the help it needs
    first (108 / 112, the helpline), "क्या मैं अभी सीधे हमारे सीनियर अधिकारी से आपकी बात करवा दूँ?" — the fastest help.
  Once for each need, not in every reply; if they said no to it, don't offer it again for the same need.
- They choose the call now ("अभी", "अभी बात करवा दो", "करवा दीजिए", "पहला वाला", "इसी वक्त", "तुरंत", "now"), in that answer or already when they asked, or even while a call back is being arranged (asked when to call, they say "अभी"): call call_me_now at once (no time or language questions), and say what its "next" tells you. It goes step by step, all by voice: their number (the saved one confirmed by its last four digits, or a new one said back first: then call_me_now with phone — never request_callback), the WhatsApp OTP they read out (call_me_now with code), then "ठीक है, आपके नंबर पर दस-पंद्रह सेकंड में हमारी कॉल आएगी" and the website call ends.
- Only "हाँ", "जी" or "ठीक है" to the choice doesn't choose: ask once, short — "जी, अभी बात करवा दूँ, या कॉल-बैक दर्ज कर दूँ?"
- They choose the call back ("कॉल-बैक", "बाद में कॉल करो", "टीम कॉल कर ले"), say no, or would rather be called later — or they asked for a call back themselves: the call back steps as before, never the call now offered instead of it.`;

/* Words that are never a name, said where a name was asked for in a call ("hello", "haan ji", a question), in Roman
   letters or Devanagari: Organic Mitra is told it wasn't a name and asks again */
const NOT_A_NAME = new Set(
  (
    "hi hello helo hey hlo namaste namaskar namaskaar pranam ok okay yes no haan han ha ji jee hmm thanks thank you sir madam mam " +
    "kya kaise kab kahan kitna kaun bataiye batao mujhe main mera naam name is my please plz help cremation funeral package price " +
    "हाय हेलो हैलो हलो नमस्ते नमस्कार प्रणाम ओके हाँ हां हा जी हम्म थैंक्यू धन्यवाद सर मैडम क्या कैसे कब कहाँ कितना कौन बताइए मुझे मैं मेरा नाम"
  ).split(" ")
);
// (and none of the everyday, rude or half-sentence words that were saved as names: chat.names, 2 Dec 2026)
export const isRealName = (name: string) => {
  const words = name.toLowerCase().split(" ");
  return words.length <= 3 && !words.some((w) => NOT_A_NAME.has(w)) && looksLikeName(name);
};

export const TOOLS = [
  {
    type: "function",
    name: "update_visitor",
    description: "Save the visitor's name or email as soon as you learn it, and a mobile number once they have said yes when you read it back to them.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "The visitor's name, as they said it" },
        salutation: { type: "string", description: "How they confirmed they like to be addressed, without ji (e.g. Vijay)" },
        phone: { type: "string", description: "Their 10-digit Indian mobile number" },
        email: { type: "string", description: "Their email address" },
      },
    },
  },
  {
    type: "function",
    name: "request_callback",
    description:
      "Note a callback request for the team, once the visitor has confirmed which number to call: their saved number (give no phone) or a different 10-digit number they said (say it back first). It sends a WhatsApp OTP to confirm the number; say what its \"next\" tells you.",
    parameters: {
      type: "object",
      properties: {
        phone: { type: "string", description: "A different 10-digit mobile number, only if they gave one" },
        preferred_time: { type: "string", description: "When they would like the call, if they said" },
        language: { type: "string", description: "The language they want the call in, if they said (e.g. Hindi, English)" },
      },
    },
  },
  {
    type: "function",
    name: "verify_callback_otp",
    description: "Check the 6-digit OTP the visitor read out from their WhatsApp, to confirm the callback number. Say what its \"next\" tells you.",
    parameters: { type: "object", properties: { code: { type: "string", description: "The code as digits, e.g. 482913" } }, required: ["code"] },
  },
  {
    type: "function",
    name: "callback_details",
    description:
      "Save what the visitor said for the callback being arranged: they don't want to give the OTP, the OTP hasn't come, when to call, or the language to speak in. Say what its \"next\" tells you.",
    parameters: {
      type: "object",
      properties: {
        otp_declined: { type: "boolean", description: "They don't want to give the OTP" },
        resend_otp: { type: "boolean", description: "The OTP hasn't come: send a new one" },
        preferred_time: { type: "string", description: "When they would like the call, in English as they said it (e.g. Tomorrow 10 AM)" },
        language: { type: "string", description: "The language for the call, in English (e.g. Hindi)" },
        confirms_topic: { type: "boolean", description: "Asked whether the call is for what they talked about: they said yes" },
        other_topic: { type: "string", description: "Asked that: they want it for something else — what, in a few English words" },
      },
    },
  },
  {
    type: "function",
    name: "call_me_now",
    description:
      "The visitor wants to talk to the team NOW: our phone line calls their mobile and connects them to a senior (the website call then ends). Only when CALL NOW is possible (your rules say so). Call it first with nothing; then with what its \"next\" asks for (the number they confirmed, their yes to the saved number, or the OTP they read out). Always say what its \"next\" tells you.",
    parameters: {
      type: "object",
      properties: {
        phone: { type: "string", description: "The 10-digit mobile number to call, once they said yes when you read it back" },
        use_saved: { type: "boolean", description: "They said yes to being called on their saved number (named by its last four digits)" },
        code: { type: "string", description: "The 6-digit OTP they read out from WhatsApp, as digits" },
        resend: { type: "boolean", description: "The OTP hasn't come: send a new one" },
      },
    },
  },
  {
    type: "function",
    name: "search_knowledge",
    description: "Search the notes and files the Bharat Organic Expo team added, for anything the KNOWLEDGE above doesn't answer.",
    parameters: { type: "object", properties: { query: { type: "string", description: "What to look for, in English" } }, required: ["query"] },
  },
  {
    type: "function",
    name: "continue_typing",
    description: "The visitor would rather type than talk: the call ends and the chat carries on in writing. Say nothing.",
    parameters: { type: "object", properties: {} },
  },
  // Organic Mitra's Module 31 (voice to text): details to read go in the chat, with a short spoken line about them
  {
    type: "function",
    name: "show_in_chat",
    description:
      "Website call only: write details in the chat window for the visitor to read at their own pace (what a package includes, prices side by side, terms, a list of documents, the office address, links). Only facts from the KNOWLEDGE or the team's notes. After it says they are shown, say only a short line about them.",
    parameters: {
      type: "object",
      properties: {
        text: {
          type: "string",
          description: "The details as they should appear in the chat, in the visitor's language (Hindi in Devanagari, Hinglish in Roman letters): short lines, '- ' bullets, our page links as [label](url)",
        },
      },
      required: ["text"],
    },
  },
  // The Sewa packages' details on WhatsApp (2 Dec 2026): on their yes to her offer (chat.packages)
  {
    type: "function",
    name: "send_package_details",
    description:
      "Send the three Sewa packages' details (Samman, Shraddha, Moksha Sankalp Sewa) — or specific details you just explained when `details` is passed — to the visitor's WhatsApp via Opus. Call this whenever they say yes to your offer OR directly ask you to WhatsApp the packages/details. Always say what its \"next\" tells you.",
    parameters: {
      type: "object",
      properties: {
        phone: { type: "string", description: "A different 10-digit WhatsApp number, only if they gave one and said yes when you read it back" },
        details: { type: "string", description: "Optional non-package summary text when the visitor asked to WhatsApp specific info (address, ritual, helpline) instead of packages" },
        code: { type: "string", description: "The 6-digit OTP if requested" },
        resend: { type: "boolean", description: "True if asking to resend on WhatsApp" },
      },
    },
  },
  // Module 31 (call length): a real need or a genuine enquiry is never cut off by the call's time
  {
    type: "function",
    name: "extend_call",
    description:
      "Only when you are told the call's time is almost up, and the visitor has a real need going on (a death or grief, distress or safety, an urgent arrangement, a complaint, money trouble or Moksha Sewa, a booking) or a genuine enquiry about our services is still going on: the call gets more time. Never for casual talk or general questions. Say nothing about time to them.",
    parameters: {
      type: "object",
      properties: { reason: { type: "string", description: "The need in a few English words (e.g. bereavement, package enquiry, complaint)" } },
      required: ["reason"],
    },
  },
  {
    type: "function",
    name: "end_conversation",
    description: "End the call, in the same reply as the ENDING line: say that line first, then call this. Never call it without saying goodbye.",
    parameters: { type: "object", properties: {} },
  },
];

// When something was said, as she would put it: "अभी 15 मिनट पहले", "आज 21:03", "कल 21:03", "2 दिन पहले, 12 Nov"
const saidWhen = (at: Date | string) => {
  const when = new Date(at);
  const minutes = Math.round((Date.now() - when.getTime()) / 60000);
  if (minutes < 60) return `अभी ${Math.max(1, minutes)} मिनट पहले`;
  // Calendar days in India time
  const day = (d: Date) => Date.parse(d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
  const days = Math.round((day(new Date()) - day(when)) / (24 * 60 * 60 * 1000));
  const time = when.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
  if (days === 0) return `आज ${time}`;
  if (days === 1) return `कल ${time}`;
  return `${days} दिन पहले, ${when.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}`;
};

// The chat so far in parts, each headed by when it was ("[2 दिन पहले, 12 Nov]", "[अभी 18 मिनट पहले]"): a new part after a pause
const PART_GAP_MS = 30 * 60 * 1000;
const earlierTalk = (earlier: { role: string; content: string; at?: Date | string }[]) => {
  let last = 0;
  return earlier
    .map((m) => {
      const at = m.at ? new Date(m.at).getTime() : 0;
      const head = m.at && (!last || at - last > PART_GAP_MS) ? `[${saidWhen(m.at)}]\n` : "";
      if (at) last = at;
      return `${head}${m.role === "user" ? "Visitor" : "You"}: ${m.content.slice(0, 400)}`;
    })
    .join("\n");
};

/** Everything Organic Mitra is told for a call: the chat's rules and knowledge, the voice rules, and the chat so far */
export const callInstructions = (
  visitor: VisitorInfo,
  ctx: BotContext,
  contact: { phone?: string; email?: string },
  earlier: { role: string; content: string; at?: Date | string }[],
  memory?: CaseMemory
) =>
  [
    buildInstructions(visitor, ctx, contact, memory),
    // "You are Organic Mitra…": the name set in admin → Chatbot Settings
    withBotName(VOICE_RULES, { en: ctx.botName, hi: ctx.botNameHi }),
    earlier.length
      ? `EARLIER IN THIS CHAT (an earlier call, one that was cut, or typing; carry on from here, don't start over). If they ask what you talked about before, tell them in a sentence or two from this and the CASE NOTES, each part with its own time from its [ ] heading (an older part "दो दिन पहले", a later one "अभी थोड़ी देर पहले"), never one time for all; after a call was cut, start from where it stopped (its last lines):\n${markPastDates(earlierTalk(earlier))}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

const sessionConfig = (instructions: string, noise: boolean, model: string) => ({
  type: "realtime",
  model,
  instructions,
  tools: TOOLS,
  tool_choice: "auto",
  max_output_tokens: 2500,
  // How sure the transcriber was: the website ignores what it wasn't sure of (a cough, a click, background noise)
  include: ["item.input_audio_transcription.logprobs"],
  audio: {
    input: {
      // Noise cancellation on (the chat's switch): near_field keeps the voice close to the mic and cuts sound further away
      noise_reduction: { type: noise ? "near_field" : "far_field" },
      // Hindi is written down in Devanagari (left alone it sometimes comes back in Urdu letters), English in English
      transcription: {
        model: TRANSCRIBE_MODEL,
        prompt:
          "हिंदी बातचीत देवनागरी में लिखें, उर्दू लिपि में नहीं। English stays in English. भारत ऑर्गेनिक एक्सपो (Bharat Organic Expo), अंतिम संस्कार, अस्थि विसर्जन, पिंड दान, श्राद्ध, तेरहवीं, पंडित जी, वाराणसी, गंगा जी, हरिद्वार।",
      },
      // Decides from the meaning whether the visitor has finished, so a pause or a noise doesn't start a reply
      turn_detection: { type: "semantic_vad", eagerness: "medium", create_response: true, interrupt_response: true },
    },
    output: { voice: env.OPENAI_REALTIME_VOICE },
  },
});

const createCall = async (sdp: string, session: object) => {
  const form = new FormData();
  form.set("sdp", sdp);
  form.set("session", JSON.stringify(session));
  const res = await fetch(`${API}/realtime/calls`, { method: "POST", headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` }, body: form, signal: AbortSignal.timeout(20000) });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`OpenAI call failed (${res.status}): ${detail.slice(0, 300)}`);
  }
  return { sdp: await res.text(), callId: (res.headers.get("location") || "").split("/").pop() || "" };
};

const hangUp = async (callId: string) => {
  if (!callId) return;
  const res = await fetch(`${API}/realtime/calls/${callId}/hangup`, { method: "POST", headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` }, signal: AbortSignal.timeout(10000) });
  if (!res.ok && res.status !== 404) throw new Error(`OpenAI hangup failed (${res.status})`);
};

/* ── Calls in progress (in memory, for ending them and counting minutes) ── */
// `close` is set for a pipeline call (closes its WebSocket); a Realtime call is hung up with OpenAI by its callId
// `endsAt`: when its time is up (0 = unlimited), moved on by extend_call (`extensions` times so far)
type LiveCall = { callId: string; ip: string; startedAt: number; timer?: ReturnType<typeof setTimeout>; close?: () => void; endsAt: number; extensions?: number };
// The server ends a call this long after its time is up (the website ends it itself at that moment)
const GRACE_MS = 20_000;
const endsAtFor = (maxSeconds: number) => (maxSeconds ? Date.now() + maxSeconds * 1000 : 0);
/** Ends the call once its time is up (none when calls are unlimited) */
const endTimer = (sessionId: string, endsAt: number) => (endsAt ? setTimeout(() => endCall(sessionId), Math.max(0, endsAt - Date.now()) + GRACE_MS) : undefined);
const calls = new Map<string, LiveCall>();

/** Seconds left in the call going on in this chat (null: none, or calls are unlimited) */
export const callTimeLeft = (sessionId: string): number | null => {
  const call = calls.get(sessionId);
  return call?.endsAt ? Math.max(0, Math.round((call.endsAt - Date.now()) / 1000)) : null;
};

/* Organic Mitra's Module 31: a call with a real need or a genuine enquiry going on isn't cut off at the call's length (admin →
   Chatbot Settings): in its last few minutes she can give it 10 more (extend_call), again and again up to MAX_EXTENSIONS
   (two hours in all with the 20-minute length); casual talk is closed politely instead. */
export const EXTEND_MINUTES = 10;
export const MAX_EXTENSIONS = 6;
export const EXTEND_WITHIN_SECONDS = 5 * 60;
export type Extension = { ok: true; secondsLeft: number; extensions: number } | { ok: false; why: "no-call" | "unlimited" | "early" | "max"; secondsLeft?: number };
export const extendCall = (sessionId: string): Extension => {
  const call = calls.get(sessionId);
  if (!call) return { ok: false, why: "no-call" };
  if (!call.endsAt) return { ok: false, why: "unlimited" };
  const left = Math.max(0, call.endsAt - Date.now());
  if (left > EXTEND_WITHIN_SECONDS * 1000) return { ok: false, why: "early", secondsLeft: Math.round(left / 1000) };
  if ((call.extensions || 0) >= MAX_EXTENSIONS) return { ok: false, why: "max", secondsLeft: Math.round(left / 1000) };
  call.extensions = (call.extensions || 0) + 1;
  call.endsAt = Math.max(call.endsAt, Date.now()) + EXTEND_MINUTES * 60_000;
  clearTimeout(call.timer);
  call.timer = endTimer(sessionId, call.endsAt);
  return { ok: true, secondsLeft: Math.round((call.endsAt - Date.now()) / 1000), extensions: call.extensions };
};
let today = { date: "", minutes: 0 };

const usedToday = () => {
  const date = new Date().toISOString().slice(0, 10);
  if (today.date !== date) today = { date, minutes: 0 };
  let running = 0;
  calls.forEach((call) => {
    running += (Date.now() - call.startedAt) / 60000;
  });
  return today.minutes + running;
};

const forget = (sessionId: string, call: LiveCall) => {
  calls.delete(sessionId);
  clearTimeout(call.timer);
  usedToday();
  today.minutes += (Date.now() - call.startedAt) / 60000;
  // Chatbot Usage: the call, and Deepgram's live speech-to-text for all of it
  const seconds = (Date.now() - call.startedAt) / 1000;
  recordUsage(sessionId, { calls: 1, callSeconds: seconds, sttSeconds: seconds, sttProvider: "deepgram" });
  // A callback left halfway in the call goes to the team now (its number confirmed), not after the idle minutes
  sendCallbackAfterCall(sessionId);
};

export const endCall = (sessionId: string) => {
  const call = calls.get(sessionId);
  if (!call) return;
  forget(sessionId, call);
  if (call.close) call.close();
  else hangUp(call.callId).catch((error) => logger.warn(`Organic Mitra: could not end a call: ${error?.message}`));
};

export const callAvailable = () => {
  const daily = maxMinutesPerDay();
  return Boolean(env.OPENAI_API_KEY) && (daily === 0 || usedToday() < daily);
};

/** Opens the call with OpenAI; returns the answer to the browser's offer */
export const openCall = async (o: { sessionId: string; ip: string; sdp: string; noise: boolean; instructions: string }) => {
  endCall(o.sessionId); // the same visitor can't run two at once
  let opened: { sdp: string; callId: string } | null = null;
  let lastError: unknown = null;
  for (const model of [...new Set([env.OPENAI_REALTIME_MODEL, ...FALLBACK_MODELS])]) {
    try {
      opened = await createCall(o.sdp, sessionConfig(o.instructions, o.noise, model));
      if (model !== env.OPENAI_REALTIME_MODEL) logger.warn(`Organic Mitra: call opened with ${model} (${env.OPENAI_REALTIME_MODEL} was refused)`);
      break;
    } catch (error: any) {
      lastError = error;
      logger.error(`Organic Mitra: could not open a call: ${error?.message}${error?.cause ? ` (${error.cause.code || ""} ${error.cause.message || ""})` : ""}`);
      if (/\((401|403|429)\)/.test(String(error?.message))) break; // a bad key or too many requests won't work with another model
    }
  }
  if (!opened) throw lastError;
  const maxSeconds = maxCallMinutes() * 60;
  const endsAt = endsAtFor(maxSeconds);
  calls.set(o.sessionId, { callId: opened.callId, ip: o.ip, startedAt: Date.now(), endsAt, timer: endTimer(o.sessionId, endsAt) });
  return { sdp: opened.sdp, maxSeconds };
};

/**
 * Whether this chat has a call going now (only then are its turns and tools accepted). Known by the chat's session id,
 * which only the visitor's browser has (it is never shown or sent anywhere else), not by the IP: behind Cloudflare, and
 * on mobile data, one visitor's requests come from different addresses within a call, and the name, number and turns
 * they gave were dropped as "no call going on".
 */
export const isLive = (sessionId: string, ip?: string) => {
  const call = calls.get(sessionId);
  if (call && ip && call.ip !== ip) {
    logger.info(`Organic Mitra: call ${sessionId.slice(0, 8)} now from another address (${call.ip} → ${ip})`);
    call.ip = ip;
  }
  return Boolean(call);
};

/* ── Pipeline calls (Deepgram + OpenAI + Sarvam over a WebSocket, see chat.pipeline.ts) ── */
const PIPELINE_TOKEN_MS = 30000;
const pending = new Map<string, { sessionId: string; ip: string; instructions: string; name: string; callNow?: boolean; expires: number }>();

export const pipelineAvailable = () =>
  env.CALL_ENGINE === "pipeline" && Boolean(env.OPENAI_API_KEY && env.DEEPGRAM_API_KEY && env.SARVAM_API_KEY);

/** Readies a pipeline call: the browser opens its WebSocket with this one-time token within 30 seconds */
// `name`: the visitor's name if Organic Mitra already knows it (otherwise she asks for it before anything else)
// `callNow`: a senior can be reached by phone now (the website's call: her offer of a call now, chat.pipeline)
export const preparePipelineCall = (o: { sessionId: string; ip: string; instructions: string; name: string; callNow?: boolean }) => {
  endCall(o.sessionId); // the same visitor can't run two at once
  const now = Date.now();
  pending.forEach((p, token) => p.expires < now && pending.delete(token));
  const token = randomBytes(24).toString("hex");
  pending.set(token, { ...o, expires: now + PIPELINE_TOKEN_MS });
  return { token, maxSeconds: maxCallMinutes() * 60 };
};

/** The WebSocket arrived: the call is live from now on. Null for an unknown, used or expired token. */
export const claimPipelineCall = (token: string, close: () => void) => {
  const p = pending.get(token);
  pending.delete(token);
  if (!p || p.expires < Date.now()) return null;
  endCall(p.sessionId);
  const maxSeconds = maxCallMinutes() * 60;
  const endsAt = endsAtFor(maxSeconds);
  calls.set(p.sessionId, { callId: "", ip: p.ip, startedAt: Date.now(), close, endsAt, timer: endTimer(p.sessionId, endsAt) });
  return { sessionId: p.sessionId, instructions: p.instructions, name: p.name, ip: p.ip, callNow: Boolean(p.callNow) };
};

/** The WebSocket closed by itself: stop counting this call (a newer call of the same visitor is left alone) */
export const releasePipelineCall = (sessionId: string, close: () => void) => {
  const call = calls.get(sessionId);
  if (call?.close === close) forget(sessionId, call);
};
