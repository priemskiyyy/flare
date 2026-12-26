import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Compiles every `ts` and `tsx` fence in the documentation and the skills
// against the built packages, so an example cannot drift from the API it shows.
// Intent's validator cannot do this for the skills: it compiles each package's
// `src` without the `src/*` paths, so every export it sees is `any`.
//
// A documentation fence that is deliberately not a whole statement is marked
// `<!-- snippet: fragment -->` on the line before it and is skipped. The fence
// properties are Intent's: `no-check` skips a fence, and `expect-error` or
// `expect-error=TS2339` requires it to fail with those codes. A fence that
// Intent rejects only because the library is `any` to it keeps `no-check` and
// is marked `<!-- snippet: check -->` on the line before, so it is checked here.
//
// Each skill compiles on its own, as the application it describes. A fence
// that starts with `// src/<path>.ts` is that file, and the skill's other
// fences import it. `scripts/snippets/` declares the application modules a
// skill imports without showing them, and the names a skill's excerpts take
// from the code around them.

const workspace = fileURLToPath(new URL("..", import.meta.url));
const output = path.join(workspace, ".artifacts", "snippets");
const declarations = path.join(workspace, "scripts", "snippets");
const FRAGMENT = "<!-- snippet: fragment -->";
const CHECK = "<!-- snippet: check -->";

// Every published entry, read from each package's own `exports`, so a new
// package is checked without being listed here.
const entryName = (packageName, subpath) => {
  if (subpath === ".") {
    return packageName;
  }

  return `${packageName}/${subpath.slice("./".length)}`;
};

const entries = Object.fromEntries(
  ["packages", "packages/adapters"].flatMap((group) =>
    readdirSync(path.join(workspace, group))
      .filter((directory) =>
        existsSync(path.join(workspace, group, directory, "package.json")),
      )
      .flatMap((directory) => {
        const manifest = JSON.parse(
          readFileSync(
            path.join(workspace, group, directory, "package.json"),
            "utf8",
          ),
        );

        return Object.entries(manifest.exports ?? {}).flatMap(
          ([subpath, target]) => {
            if (typeof target?.types !== "string") {
              return [];
            }

            return [
              [
                entryName(manifest.name, subpath),
                [path.join(workspace, group, directory, target.types)],
              ],
            ];
          },
        );
      }),
  ),
);

const listMarkdown = (directory) =>
  readdirSync(path.join(workspace, directory), { withFileTypes: true }).flatMap(
    (entry) => {
      const relative = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        const skipped = ["node_modules", "dist", ".vitepress", ".artifacts"];

        return skipped.includes(entry.name) ? [] : listMarkdown(relative);
      }

      return entry.name.endsWith(".md") ? [relative] : [];
    },
  );

const readSnippets = (file) => {
  const lines = readFileSync(path.join(workspace, file), "utf8").split("\n");
  const snippets = [];
  let open = null;

  for (const [index, line] of lines.entries()) {
    if (open === null) {
      const fence = line.match(/^```(tsx?)(?:\s+(\S.*)|\s*)$/);

      if (fence === null) {
        continue;
      }

      const properties = (fence[2] ?? "").split(/\s+/);

      const before = lines
        .slice(0, index)
        .findLast((text) => text.trim() !== "")
        ?.trim();

      const expectError = properties
        .map((property) =>
          property.match(/^expect-error(?:="?(TS\d+(?:,TS\d+)*)"?)?$/),
        )
        .find((match) => match !== null);

      open = {
        file,
        line: index + 1,
        extension: fence[1],
        skipped:
          before === FRAGMENT ||
          (properties.includes("no-check") && before !== CHECK),
        expectedErrors:
          expectError === undefined ? null : (expectError[1]?.split(",") ?? []),
        body: [],
      };
      continue;
    }

    if (line.startsWith("```")) {
      snippets.push(open);
      open = null;
      continue;
    }

    open.body.push(line);
  }

  return snippets;
};

const documentation = [
  "README.md",
  ...listMarkdown("docs"),
  ...listMarkdown("packages").filter((file) => file.endsWith("README.md")),
  ...(existsSync(path.join(workspace, "examples"))
    ? listMarkdown("examples")
    : []),
];

// `packages/react/skills/react-flare/references/x.md` belongs to the skill in
// `packages/react/skills/react-flare`.
const skills = Object.groupBy(
  listMarkdown("packages").filter((file) => file.includes("/skills/")),
  (file) => file.match(/^.+?\/skills\/[^/]+/)[0],
);

const options = {
  target: ts.ScriptTarget.ES2022,
  lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.ReactJSX,
  strict: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  verbatimModuleSyntax: true,
  skipLibCheck: true,
  noEmit: true,
  types: ["node", "vite/client"],
  paths: entries,
};

// The programs share the library and package declarations, so each is parsed
// once.
const host = ts.createCompilerHost(options);
const parsed = new Map();
const getSourceFile = host.getSourceFile.bind(host);

host.getSourceFile = (fileName, ...rest) => {
  if (fileName.startsWith(output)) {
    return getSourceFile(fileName, ...rest);
  }

  if (!parsed.has(fileName)) {
    parsed.set(fileName, getSourceFile(fileName, ...rest));
  }

  return parsed.get(fileName);
};

const failures = [];
let checked = 0;
let skipped = 0;

const locate = (snippets, diagnostic) => {
  const snippet = snippets.find(
    (candidate) => candidate.path === diagnostic.file?.fileName,
  );

  if (snippet === undefined) {
    return path.relative(workspace, diagnostic.file?.fileName ?? "tsc");
  }

  const { line } = diagnostic.file.getLineAndCharacterOfPosition(
    diagnostic.start ?? 0,
  );

  // Line 0 of the generated file is the `// file:line` header.
  return `${snippet.file}:${snippet.line + line}`;
};

const verify = ({ directory, files, rootNames, overrides }) => {
  const snippets = files.flatMap(readSnippets).filter((snippet) => {
    if (snippet.skipped) {
      skipped += 1;
    }

    return !snippet.skipped;
  });

  mkdirSync(directory, { recursive: true });

  for (const snippet of snippets) {
    const application = snippet.body[0]?.match(/^\/\/ (src\/[\w./-]+\.tsx?)$/);

    snippet.path =
      application === undefined || application === null
        ? path.join(
            directory,
            `${snippet.file.replace(/[^a-z0-9]+/gi, "_")}__L${snippet.line}.${snippet.extension}`,
          )
        : path.join(directory, application[1]);

    if (existsSync(snippet.path)) {
      failures.push(
        `${snippet.file}:${snippet.line}: another fence of this skill is already ${application[1]}`,
      );
      continue;
    }

    mkdirSync(path.dirname(snippet.path), { recursive: true });
    writeFileSync(
      snippet.path,
      `// ${snippet.file}:${snippet.line}\n${snippet.body.join("\n")}\nexport {};\n`,
    );
  }

  const program = ts.createProgram({
    rootNames: [...snippets.map((snippet) => snippet.path), ...rootNames],
    options: { ...options, ...overrides },
    host,
  });

  const diagnostics = ts.getPreEmitDiagnostics(program);

  checked += snippets.length;

  for (const diagnostic of diagnostics) {
    const snippet = snippets.find(
      (candidate) => candidate.path === diagnostic.file?.fileName,
    );

    if (snippet === undefined || snippet.expectedErrors === null) {
      failures.push(
        `${locate(snippets, diagnostic)}: TS${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`,
      );
    }
  }

  for (const snippet of snippets) {
    if (snippet.expectedErrors === null) {
      continue;
    }

    const reported = new Set(
      diagnostics
        .filter((diagnostic) => diagnostic.file?.fileName === snippet.path)
        .map((diagnostic) => `TS${diagnostic.code}`),
    );

    const isExpected =
      reported.size > 0 &&
      snippet.expectedErrors.every((code) => reported.has(code));

    if (!isExpected) {
      failures.push(
        `${snippet.file}:${snippet.line}: expected ${snippet.expectedErrors.join(", ") || "an error"}, but got ${[...reported].join(", ") || "none"}`,
      );
    }
  }
};

rmSync(output, { recursive: true, force: true });

// Names an example may use without declaring them: the application's own
// objects, and the provider SDKs, which are peers a reader installs.
verify({
  directory: output,
  files: documentation,
  rootNames: ["ambient", "modules"].map((name) =>
    path.join(workspace, "scripts", `snippets.${name}.d.ts`),
  ),
  overrides: {},
});

for (const [skill, files] of Object.entries(skills)) {
  const name = path.basename(skill);
  const directory = path.join(output, "skills", name);
  const excerpts = path.join(declarations, `${name}.d.ts`);

  verify({
    directory,
    files,
    rootNames: [
      path.join(workspace, "scripts", "snippets.modules.d.ts"),
      ...(existsSync(excerpts) ? [excerpts] : []),
    ],
    overrides: {
      paths: {
        ...entries,
        "src/*": [
          path.join(directory, "src", "*"),
          path.join(declarations, "src", "*"),
        ],
      },
      ...(skill.startsWith("packages/solid/")
        ? { jsx: ts.JsxEmit.Preserve, jsxImportSource: "solid-js" }
        : {}),
    },
  });
}

const fileCount = documentation.length + Object.values(skills).flat().length;

if (failures.length > 0) {
  process.stderr.write(`${failures.join("\n")}\n`);
  process.stderr.write(
    `\nSome of the ${checked} snippets do not compile as marked.\n`,
  );
  process.exit(1);
}

process.stdout.write(
  `${checked} snippets compile as marked across ${fileCount} files. ${skipped} fragments and no-check fences skipped.\n`,
);
