import { execFileSync } from "node:child_process";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { readField } from "src/readField";

const BUGSINK = "http://127.0.0.1:54320";
const API = `${BUGSINK}/api/canonical/0`;

const isReady = async () => {
  try {
    const { ok } = await fetch(`${BUGSINK}/health/ready`);

    return ok;
  } catch {
    // Nobody listens yet.
    return false;
  }
};

const waitUntilReady = async () => {
  const deadline = Date.now() + 60_000;

  while (Date.now() < deadline) {
    if (await isReady()) {
      return;
    }

    await setTimeout(200);
  }

  throw new Error(
    "Bugsink is not running. Start it with `pnpm --filter test-services services:up`.",
  );
};

const createToken = () => {
  const written = execFileSync(
    "docker",
    ["compose", "exec", "-T", "bugsink", "bugsink-manage", "create_auth_token"],
    {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    },
  );

  const token = written.trim().split("\n").at(-1);

  if (token === undefined || !/^[0-9a-f]{40}$/.test(token)) {
    throw new Error("Bugsink gave no token.");
  }

  return token;
};

const readText = (value: unknown, field: string) => {
  const text = readField(value, field);

  if (typeof text !== "string") {
    throw new Error(`Bugsink answered without \`${field}\`.`);
  }

  return text;
};

/** Bugsink takes the 32 letters of Sentry's event id only with the dashes of a UUID. */
const toUuid = (id: string) =>
  id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

/** Opens a project of its own in Bugsink, which takes what Sentry's SDKs send. */
export const startBugsink = async () => {
  await waitUntilReady();

  const headers = {
    authorization: `Bearer ${createToken()}`,
    "content-type": "application/json",
  };

  const ask = async (path: string, body?: Record<string, string>) => {
    const response = await fetch(`${API}${path}`, {
      headers,
      ...(body === undefined
        ? {}
        : { method: "POST", body: JSON.stringify(body) }),
    });

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw new Error(`Bugsink answered ${response.status} for ${path}.`);
    }

    const answer: unknown = await response.json();

    return answer;
  };

  const name = `flare-${Date.now()}`;
  const team = readText(await ask("/teams/", { name }), "id");
  const project = readText(await ask("/projects/", { team, name }), "id");

  return {
    dsn: readText(await ask(`/projects/${project}/`), "dsn"),
    /** The event as Bugsink keeps it and the issue it is filed under, or `null` while it has none. */
    readEvent: async (id: string) => {
      const event = await ask(
        `/events/lookup/?project=${project}&event_id=${toUuid(id)}`,
      );

      if (event === null) {
        return null;
      }

      return {
        issue: readText(event, "issue"),
        data: readField(event, "data"),
      };
    },
  };
};
