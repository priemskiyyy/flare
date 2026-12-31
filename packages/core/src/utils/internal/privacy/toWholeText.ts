// With the `u` flag, a pair counts as one letter and only a half without its partner matches.
const HALVES = /[\uD800-\uDFFF]/gu;

/** Replaces each half of an emoji that a cut left behind. It is no text, and a server that reads strictly, such as one for Sentry, drops the whole report for it. */
export const toWholeText = (text: string) => text.replace(HALVES, "\uFFFD");
