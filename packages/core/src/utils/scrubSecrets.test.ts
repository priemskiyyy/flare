import { scrubSecrets } from "src/utils/scrubSecrets";
import { expect, test } from "vitest";

test.each([
  [
    "request failed: Authorization: Bearer eyJhbGciOi.J9-x_1/+==, retrying",
    "request failed: Authorization: Bearer [Redacted], retrying",
  ],
  ["bearer abcdefghijklmnopqrst", "bearer [Redacted]"],
  ["Bearer eyJhbGciOi", "Bearer [Redacted]"],
  [
    "GET https://api.test/a?page=2&access_token=t0k3n&sort=up#top",
    "GET https://api.test/a?page=2&access_token=[Redacted]&sort=up#top",
  ],
  [
    "https://app.test/#id_token=abc.def",
    "https://app.test/#id_token=[Redacted]",
  ],
  [
    "at load (https://cdn.test/app.js?token=abc:10:5)",
    "at load (https://cdn.test/app.js?token=[Redacted]:10:5)",
  ],
  [
    "connect postgres://admin:p@ss:word@db.test:5432/shop failed",
    "connect postgres://admin:[Redacted]@db.test:5432/shop failed",
  ],
  ["redis://:hunter2@cache.test", "redis://:[Redacted]@cache.test"],
])(
  "a secret in a text is replaced, and what is around it stays: %s",
  (text, scrubbed) => {
    expect(scrubSecrets(text)).toBe(scrubbed);
  },
);

test.each([
  "The bearer token is missing",
  "Bearer of bad news",
  "https://api.test:8080/users/@me?page=2",
  "https://shop.test/a?author=ada&key=value",
  "mail ada@example.test at 10:30",
  "TypeError: x is not a function\n    at load (https://cdn.test/app.js:10:5)",
])("an ordinary text stays as it is: %s", (text) => {
  expect(scrubSecrets(text)).toBe(text);
});

test.each([
  "a.",
  "Bearer ",
  "Bearer aA",
  "&token=",
  "://a:",
  "&a",
  ":1",
  "://",
  "token=a:1",
])("a text of a million characters made of %j is scrubbed at once", (part) => {
  const startedAt = performance.now();

  scrubSecrets(part.repeat(Math.ceil(1_000_000 / part.length)));

  expect(performance.now() - startedAt).toBeLessThan(1_000);
});
