import { spawnSync } from "node:child_process";
import path from "node:path";
import { workspace } from "./packages.mjs";

// `FLARE_RUNS=5000 pnpm test:tear` plays more stories, and another FLARE_SEED other ones. Tear needs Bun.
const { FLARE_RUNS = "150", FLARE_SEED = "1" } = process.env;

// Tear finds the models by itself, and fails without one. They import `src/...`, which Bun resolves through the tsconfig of the package it runs in.
const { status } = spawnSync(
  path.join(workspace, "node_modules/.bin/tear"),
  ["test", "--runs", FLARE_RUNS, "--seed", FLARE_SEED],
  { cwd: path.join(workspace, "packages/core"), stdio: "inherit" },
);

if (status !== 0) {
  console.error(
    `Again: FLARE_SEED=${FLARE_SEED} FLARE_RUNS=${FLARE_RUNS} pnpm test:tear`,
  );
}

process.exit(status ?? 1);
