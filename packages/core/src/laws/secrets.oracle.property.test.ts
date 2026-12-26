import { differs, oracleProperty, pass } from "@tanstack/oracles";
import fc from "fast-check";
import { createMockAdapter } from "src/mock/createMockAdapter";
import type { FlareDiagnosticEvent } from "src/types/FlareDiagnosticEvent";
import { Flare } from "src/utils/Flare";

/*
 * A value under a name that is redacted leaves Flare nowhere, whatever it is and wherever it stands.
 *
 *   context("request", { headers: { Authorization: SECRET } })   // -> [Redacted]
 *   context("request", { cardToken: { number: SECRET } })        // -> [Redacted], the whole object
 *   breadcrumb("secret", { value: SECRET })                      // -> the name, and no data
 *   context("credentials", { value: SECRET })                    // -> left out whole
 *
 * How the oracle knows: every value below a name from the list in docs/privacy.md carries one word,
 * and every other value another one. Then it is a plain search for the word in the text of all that
 * left. The names are written here again, and not taken from the library.
 *
 * Not here: a secret inside of a text, which needs `scrub`, and a report that is cut to its size.
 */
const LAWS = {
  secret: "no value under a redacted name is in what a destination gets",
  open: "what stands under no redacted name still arrives",
};

const SECRET = "hunter2";
const OPEN = "harmless";

// From docs/privacy.md, "Without configuration, `isSensitiveKey` decides".
const SENSITIVE: string[] = [
  "token",
  "cardToken",
  "authorization",
  "Authorization",
  "PASSWORD",
  "oldPasswd",
  "client_secret",
  "Set-Cookie",
  "credentials",
  "bearer",
  "jwtValue",
  "session_id",
  "sessionId",
  "session-id",
  "x-api-key",
  "apiKey",
  "accessKey",
  "PRIVATE_KEY",
  "iban",
  "cardNumber",
  "otpCode",
];

const PLAIN = ["url", "accept", "size", "__proto__", "constructor", "id", "0"];

type Shape = "text" | "object" | "array" | "url" | "nested";

/** One value, and the names on the way to it. */
type Leaf = { path: string[]; shape: Shape };

type Place =
  | "tag"
  | "context"
  // Its own name is the first of the path, and the rest is what it holds.
  | "named context"
  | "breadcrumb"
  | "named breadcrumb"
  | "capture tag"
  | "capture context"
  | "scope context"
  | "default context"
  | "cause"
  | "thrown";

type Entry = { place: Place; leaf: Leaf };

// These have one name and no way below it.
const FLAT: Place[] = [
  "tag",
  "capture tag",
  "named context",
  "named breadcrumb",
];

const isSecret = ({ place, leaf: { path } }: Entry) => {
  const names = FLAT.includes(place) ? path.slice(0, 1) : path;

  return names.some((name) => SENSITIVE.includes(name));
};

const createValue = (shape: Shape, word: string): unknown => {
  const values: Record<Shape, () => unknown> = {
    text: () => word,
    object: () => ({ value: word }),
    array: () => [1, [word]],
    url: () => new URL(`https://api.test/${word}`),
    nested: () => ({ list: [{ value: word }] }),
  };

  return values[shape]();
};

// `fromEntries` defines the name, so `__proto__` is one like any other.
const createData = ({ path, shape }: Leaf, word: string) => {
  let data = createValue(shape, word);

  for (const name of [...path].reverse()) {
    data = Object.fromEntries([[name, data]]);
  }

  return data;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const listEntries = (entries: Entry[], place: Place) =>
  entries.flatMap((entry, at) => {
    if (entry.place !== place) {
      return [];
    }

    const word = `${isSecret(entry) ? SECRET : OPEN}-${at}-`;
    const data = createData(entry.leaf, word);

    return isRecord(data) ? [{ at, word, data, leaf: entry.leaf }] : [];
  });

// A tag has one value and no path, so its name is the first of the path.
const createTags = (entries: Entry[], place: Place) =>
  Object.fromEntries(
    listEntries(entries, place).map(({ word, leaf }) => [
      leaf.path[0] ?? "none",
      word,
    ]),
  );

const createContexts = (entries: Entry[], place: Place) =>
  Object.fromEntries(
    listEntries(entries, place).map(({ at, data }) => [`${place} ${at}`, data]),
  );

const createThrown = (entries: Entry[]) => {
  const [thrown] = listEntries(entries, "thrown");

  if (thrown !== undefined) {
    return thrown.data;
  }

  const [cause] = listEntries(entries, "cause");

  return new Error("could not save", { cause: cause?.data });
};

/** Says all of it to a real Flare, and answers everything that left. */
const play = (entries: Entry[]) => {
  const events: FlareDiagnosticEvent[] = [];
  const mock = createMockAdapter({ ambient: true });

  const flare = new Flare({
    destinations: { mock: mock.adapter },
    defaults: { contexts: createContexts(entries, "default context") },
  });

  flare.diagnostics.events.subscribe((event) => events.push(event));
  flare.start();
  flare.user({ id: "ada" });

  for (const { word, leaf } of listEntries(entries, "tag")) {
    flare.tag(leaf.path[0] ?? "none", word);
  }

  for (const { at, data } of listEntries(entries, "context")) {
    flare.context(`context ${at}`, data);
  }

  for (const { word, leaf } of listEntries(entries, "named context")) {
    flare.context(leaf.path[0] ?? "none", { value: word });
  }

  for (const { at, data } of listEntries(entries, "breadcrumb")) {
    flare.breadcrumb(`step ${at}`, data);
  }

  for (const { word, leaf } of listEntries(entries, "named breadcrumb")) {
    flare.breadcrumb(leaf.path[0] ?? "none", { value: word });
  }

  const receipt = flare
    .scope({ contexts: createContexts(entries, "scope context") })
    .capture(createThrown(entries), {
      tags: createTags(entries, "capture tag"),
      contexts: createContexts(entries, "capture context"),
    });

  return {
    report: mock.submissions.map((submission) => submission.report),
    ambient: mock.sessions.map((session) => session.ambient),
    diagnostics: [...events, flare.diagnostics.get(), receipt.status.get()],
  };
};

/** Each number stands for the entry whose word was found. */
const findWords = (value: unknown, word: string) => {
  const text = JSON.stringify(value);

  return [...text.matchAll(new RegExp(`${word}-(\\d+)-`, "g"))]
    .map(([, at]) => Number(at))
    .filter((at, index, all) => all.indexOf(at) === index)
    .sort((one, other) => one - other);
};

// Tags with one name replace each other, and of what was thrown only the names of its fields are kept.
const KEEPS_ALL: Place[] = [
  "context",
  "breadcrumb",
  "capture context",
  "scope context",
  "default context",
];

const nameArbitrary = fc.oneof(
  fc.constantFrom(...SENSITIVE),
  fc.constantFrom(...PLAIN),
);

const entryArbitrary: fc.Arbitrary<Entry> = fc.record({
  place: fc.constantFrom(
    "tag",
    "context",
    "named context",
    "breadcrumb",
    "named breadcrumb",
    "capture tag",
    "capture context",
    "scope context",
    "default context",
    "cause",
    "thrown",
  ),
  leaf: fc.record({
    path: fc.array(nameArbitrary, { minLength: 1, maxLength: 2 }),
    shape: fc.constantFrom("text", "object", "array", "url", "nested"),
  }),
});

const MAX_ENTRIES = 12;

const append =
  (...entries: Entry[]) =>
  (generated: Entry[]) => [
    ...generated.slice(0, MAX_ENTRIES - entries.length),
    ...entries,
  ];

oracleProperty({
  id: "flare/secrets",
  law: {
    statement: `${LAWS.secret}, and ${LAWS.open}.`,
    authority: "docs/privacy.md, Redacting by key",
    limits:
      "The names are those of the docs in a few spellings, and a name that no rule knows is the application's own matter.",
  },
  owns: [
    "src/utils/internal/privacy/sanitizeValue.ts",
    "src/utils/internal/intake/prepareTags.ts",
    "src/utils/internal/intake/prepareContexts.ts",
    "src/utils/internal/intake/prepareBreadcrumb.ts",
    "src/utils/isSensitiveKey.ts",
  ],
  histories: {
    arbitrary: fc.array(entryArbitrary, {
      maxLength: MAX_ENTRIES,
      size: "max",
    }),
    runs: 300,
    fixedSeeds: [20_261_226],
    states: ["a secret", "a secret below another name", "harmless"],
    constructed: [
      {
        name: "a header",
        enters: ["a secret below another name", "harmless"],
        build: append(
          { place: "context", leaf: { path: ["url"], shape: "text" } },
          {
            place: "capture context",
            leaf: { path: ["accept", "Authorization"], shape: "text" },
          },
        ),
      },
      {
        name: "a whole object",
        enters: ["a secret"],
        build: append({
          place: "breadcrumb",
          leaf: { path: ["cardToken"], shape: "nested" },
        }),
      },
      {
        name: "the name of a context and of a breadcrumb",
        enters: ["a secret"],
        build: append(
          {
            place: "named context",
            leaf: { path: ["credentials"], shape: "text" },
          },
          {
            place: "named breadcrumb",
            leaf: { path: ["session_id"], shape: "text" },
          },
        ),
      },
    ],
  },
  resolve: (entries) => entries,
  model: (entries) => ({
    secrets: [],
    open: entries.flatMap((entry, at) =>
      !isSecret(entry) && KEEPS_ALL.includes(entry.place) ? [at] : [],
    ),
  }),
  reached: (entries) =>
    entries.flatMap((entry) => {
      if (!isSecret(entry)) {
        return ["harmless"];
      }

      return SENSITIVE.includes(entry.leaf.path[0] ?? "")
        ? ["a secret"]
        : ["a secret below another name"];
    }),
  driver: (entries, observe) => {
    const left = play(entries);

    observe("secrets", findWords(left, SECRET));
    observe(
      "open",
      findWords(left.report, OPEN).filter((at) =>
        KEEPS_ALL.includes(entries[at]?.place ?? "thrown"),
      ),
    );
  },
  check: (_entries, trace, expected) => {
    const seen = new Map(
      [...trace].map(({ checkpoint, value }) => [checkpoint, value]),
    );

    return (
      differs(
        "secrets",
        LAWS.secret,
        seen.get("secrets") ?? "nothing",
        expected.secrets,
      ) ??
      differs(
        "open",
        LAWS.open,
        seen.get("open") ?? "nothing",
        expected.open,
      ) ??
      pass
    );
  },
  calibrations: [
    {
      name: "one secret leaves",
      law: LAWS.secret,
      history: { constructed: "a whole object" },
      corrupt: (trace) =>
        [...trace].map((observation) =>
          observation.checkpoint === "secrets"
            ? { ...observation, value: [0] }
            : observation,
        ),
    },
    {
      name: "everything is redacted",
      law: LAWS.open,
      history: { constructed: "a header" },
      corrupt: (trace) =>
        [...trace].map((observation) =>
          observation.checkpoint === "open"
            ? { ...observation, value: [] }
            : observation,
        ),
    },
  ],
});
