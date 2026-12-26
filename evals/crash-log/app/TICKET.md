# Errors and crashes of the shop go to the crash log

We use `@priemskiyyy/flare` for error reports, and our crash service is the crash log in `src/crashLog.ts`. Nothing connects the two yet. When the app crashes, the crash log notices that by itself, without Flare, and files the crash under the user it has at that moment. It keeps that user on the tablet, also over a restart of the app.

## 1. `src/fromCrashLog.ts`

Export `fromCrashLog({ sdk, ambient })`, a Flare adapter for the crash log. Its name is `crash-log`.

- The title of an entry is the name and the message of the error, like `TypeError: Boom`. The details are the contexts of the report.
- An entry has no place for tags. Whoever looks at the receipt has to be able to see that the tags of a report did not get there.
- The crash log takes only errors. A plain message is not sent, and the receipt says why.
- With `ambient: { user: true }`, the crashes that the crash log notices by itself are filed under the customer who is signed in to Flare. `ambient` can be left out, and then the adapter never changes the user of the crash log.
- An error or a crash of one customer never gets filed under another one. Then it is better not to send the error.
- After `reporter.dispose()`, the crash log has no user that came from Flare.

## 2. `src/createReporter.ts`

Export `createReporter({ sdk })`. It returns a started Flare with the crash log as its only destination, named `crashLog`, and with `ambient: { user: true }`.

`npm run check` has to be green. Write tests for what you build. Do not use `any`, casts or `!`.
