/**
 * The team Organic Mitra may name when asked. Bharat Organic Expo's website has no "Our Team" section (the chatbot this one
 * was copied from read its About Us team here), so she names nobody and sends the visitor to the expo team's contact instead
 * (chat.prompt OUR TEAM). Kept with the same functions so the chat code that calls them is unchanged.
 */

export type TeamMember = { name: string; role?: string; text?: string };

const leaders: TeamMember[] = [];

/** The leadership the website shows (none on this website) */
export const teamLeaders = () => leaders;

/** Nothing to read again: the website has no team section */
export const refreshTeam = async () => undefined;

export const startTeamRefresh = () => undefined;
