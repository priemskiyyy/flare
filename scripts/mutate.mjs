import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import { mutants } from "./mutants.mjs";
import { workspace } from "./packages.mjs";

// `pnpm test:mutation sentry` runs only the mistakes that say so, or that are in a file with that name.
const [, , wanted = ""] = process.argv;

// Long enough for all tests of a package on a slow machine. Tests that hang on a mistake have noticed it.
const PATIENCE = 60_000;

for (const { file, find, describes } of mutants) {
  const places =
    readFileSync(path.join(workspace, file), "utf8").split(find).length - 1;

  if (places !== 1) {
    console.error(
      `"${describes}" fits ${places} places in ${file}. It has to fit one:\n${find}`,
    );
    process.exit(1);
  }
}

// Vitest writes its report into one file for all runs unless it is told otherwise.
const reports = mkdtempSync(path.join(tmpdir(), "flare-mutants-"));

const running = new Set();

// Each run is a process group of its own, so one that hangs would outlive this script.
process.on("exit", () => {
  for (const pid of running) {
    process.kill(-pid, "SIGKILL");
  }

  rmSync(reports, { recursive: true, force: true });
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => process.exit(1));
}

const describe = (name, message = "") => `${name} (${message.split("\n")[0]})`;

// The red tests and the files that did not load, or `null` when Vitest wrote no report.
const readReport = (report) => {
  try {
    const { testResults } = JSON.parse(readFileSync(report, "utf8"));

    return {
      failed: testResults.flatMap(({ assertionResults }) =>
        assertionResults
          .filter(({ status }) => status === "failed")
          .map(({ fullName, failureMessages }) =>
            describe(fullName, failureMessages[0]),
          ),
      ),
      unloaded: testResults
        .filter(({ message }) => message !== "")
        .map(({ name, message }) =>
          describe(path.relative(workspace, name), message),
        ),
    };
  } catch {
    return null;
  }
};

// A mistake runs the tests of the package it is in. `vue*` is Vue and its server render, and `datadog*` would be three adapters.
const getProject = (file) => {
  const [, group, adapter] = file.split("/");

  return group === "adapters" ? adapter : `${group}*`;
};

const run = (project, number) =>
  new Promise((resolve) => {
    const report = path.join(
      reports,
      `${project.replace("*", "")}-${number}.json`,
    );

    const child = spawn(
      "node_modules/.bin/vitest",
      [
        "run",
        "--config",
        "scripts/mutate.config.mjs",
        "--project",
        project,
        "--reporter",
        "json",
        "--outputFile",
        report,
        // What a random story notices today, it can miss tomorrow. A mistake counts only when a fixed test sees it.
        "--exclude",
        "**/*.oracle.property.test.ts",
        "--maxWorkers",
        "1",
        // The devtools' tests take much longer when all files share one page.
        ...(project === "devtools*" ? [] : ["--no-isolate"]),
      ],
      {
        cwd: workspace,
        env: { ...process.env, FLARE_MUTANT: number },
        stdio: "ignore",
        detached: true,
      },
    );

    running.add(child.pid);

    let hangs = false;

    const timer = setTimeout(() => {
      hangs = true;
      process.kill(-child.pid, "SIGKILL");
    }, PATIENCE);

    child.on("close", (code) => {
      clearTimeout(timer);
      running.delete(child.pid);
      resolve({ code, hangs, report: readReport(report) });
    });
  });

const waiting = [...mutants.entries()].filter(([, { file, describes }]) =>
  `${file}: ${describes}`.includes(wanted),
);

const count = waiting.length;

const projects = [...new Set(waiting.map(([, { file }]) => getProject(file)))];

// All at once they starve each other, and the slowest one runs out of time without any mistake.
const runAll = async (items, task) => {
  const queue = [...items];

  const drain = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      await task(next);
    }
  };

  await Promise.all(Array.from({ length: availableParallelism() }, drain));
};

const describeProblem = ({ code, hangs, report }) => {
  if (hangs) {
    return `not done after ${PATIENCE / 1000} seconds`;
  }

  if (report === null) {
    return `no report, Vitest ended with ${code}`;
  }

  const red = [...report.failed, ...report.unloaded];

  if (red.length > 0) {
    return `red: ${red.join(", ")}`;
  }

  return code === 0 ? null : `Vitest ended with ${code}, and no test is red`;
};

const problems = [];

await runAll(projects, async (project) => {
  const problem = describeProblem(await run(project, undefined));

  if (problem !== null) {
    problems.push(`${project}: ${problem}`);
  }
});

if (problems.length > 0) {
  console.error(
    `Before any mistake is planted:\n  ${problems.join("\n  ")}\nA mutation run against them proves nothing. Without \`pnpm build\` the bindings are always red.`,
  );
  process.exit(1);
}

console.log(`Baseline green. Planting ${count} mistakes.\n`);

const survivors = [];

await runAll(waiting, async ([number, { file, describes }]) => {
  const { hangs, report } = await run(getProject(file), `${number}`);
  const red = report?.failed.length ?? 0;

  if (hangs) {
    console.log(`caught   ${describes} (the tests hang)`);

    return;
  }

  // A run also fails when the mistake does not compile, and then no test has noticed it.
  if (red > 0) {
    console.log(`caught   ${describes} (${red} tests went red)`);

    return;
  }

  survivors.push(describes);
  console.log(`SURVIVED ${describes}`);
});

console.log(`\n${count - survivors.length} of ${count} mutants caught.`);

if (survivors.length > 0) {
  console.error(
    `\nSurvivors, each a missing test or dead code:\n  ${survivors.join("\n  ")}`,
  );
  process.exit(1);
}
