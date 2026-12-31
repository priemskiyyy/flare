import { sanitizeString } from "src/utils/internal/privacy/sanitizeString";
import { expect, test } from "vitest";

const HALVES = /[\uD800-\uDFFF]/u;

const sanitize = (text: string, maxLength = 100) =>
  sanitizeString(text, { path: "message", maxLength, scrub: null, losses: [] });

test("a cut through an emoji leaves no half of it, because a server that reads strictly drops the whole report", () => {
  for (const maxLength of [1, 2, 3, 4, 5, 6, 7]) {
    const text = sanitize("a😀b😀c", maxLength);

    expect(text).not.toMatch(HALVES);
    expect(text).toHaveLength(maxLength);
  }

  expect(sanitize("a😀b😀c", 2)).toBe("a\uFFFD");
});

test("half of an emoji that the application cut itself is replaced, and a whole one stays", () => {
  expect(sanitize("Ada \uD83D")).toBe("Ada \uFFFD");
  expect(sanitize("\uDE00 Ada")).toBe("\uFFFD Ada");
  expect(sanitize("Ада 👩‍💻 𝒜")).toBe("Ада 👩‍💻 𝒜");
});

test("what the scrubber answers is made whole as well", () => {
  const text = sanitizeString("Ada", {
    path: "message",
    maxLength: 100,
    scrub: () => "Ada \uD83D",
    losses: [],
  });

  expect(text).toBe("Ada \uFFFD");
});
