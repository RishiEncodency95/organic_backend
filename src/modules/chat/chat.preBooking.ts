/**
 * The knowledge that goes with a visitor's message: the team's rules and the AI Training passages related to it
 * (chat.training). The chatbot this one was copied from added its pre-booking master's passages here; Bharat Organic Expo
 * has no such master, so these are the team's passages only. The names stay so the chat and the calls call them as before.
 */
import { contextFor, search } from "./chat.training";

type Passage = { title: string; text: string; url?: string; source?: "pre-booking" };

/** What goes with a visitor's message: the team's rules and the passages related to it */
export const knowledgeFor = async (question: string, _recent = ""): Promise<{ rules: string; passages: Passage[] }> => contextFor(question);

/** A call's search_knowledge: the team's passages */
export const searchWithPreBooking = async (query: string): Promise<{ title: string; text: string; source?: "pre-booking" }[]> =>
  search(query).catch(() => []);
