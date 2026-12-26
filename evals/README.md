# Do the skills help?

`run.mjs` gives an agent that has never seen this repository a small app and one ticket, with the skills of the package or without them. Tests that the agent does not see grade the work. `pnpm test:evals` proves that each ticket can be solved and that no app solves it by itself. The runs with agents are made by hand.

## What came out

Each row is one round with a small model, two runs with the skills and two without. Four runs show a tendency at most, never a rate.

| Ticket      | About                                              | With the skills | Without them      |
| ----------- | -------------------------------------------------- | --------------- | ----------------- |
| `pager`     | an adapter, redaction and a scope over a long wait | 11 of 11, twice | 11 of 11, twice   |
| `crash-log` | an ambient mirror over an SDK that keeps its user  | 9 of 9, twice   | 9 of 9 and 7 of 9 |

- `pager` shows no difference. The types and the README of the package were enough.
- In `crash-log`, the ticket and the comment in `crashLog.ts` say as a fact that the user is still there after a restart. One run without the skills did not act on it: its mirror wrote the user only once somebody signed in, so a crash was filed under the customer of before, and an error without a sign-in was not sent. The other run without the skills got it right by itself. Both runs with the skills write the user when the destination opens, as `write-adapter` says.
- That is one run of two, so it may be chance.
- The agents were started from a session inside this repository, and its `AGENTS.md` may have been in front of them. It says nothing about the mirror, but these runs are not as clean as an agent on another machine.
