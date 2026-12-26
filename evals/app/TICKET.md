# Errors of the shop go to the pager

We use `@priemskiyyy/flare` for error reports, and our monitoring service is the pager in `src/pager.ts`. Nothing connects the two yet.

## 1. `src/fromPager.ts`

Export `fromPager({ sdk })`, a Flare adapter for the pager. Its name is `pager`.

- The title of a page is the name and the message of the error, like `TypeError: Boom`. The details are the contexts of the report.
- A page has no place for tags. Whoever looks at the receipt has to be able to see that the tags of a report did not get there.
- The pager takes only errors. A plain message is not sent, and the receipt says why.
- The number of the page stands on the receipt.
- When the pager refuses a page, the receipt says that it failed.
- An error of one customer never gets filed under another one. Then it is better not to send it.
- The login can take a while. Errors from before that are not lost: `reporter.start()` is called again when the login has finished.

## 2. `src/createReporter.ts`

Export `createReporter({ sdk })`. It returns a started Flare with the pager as its only destination, named `pager`.

- Passwords and tokens never leave the app, and neither does an `iban`, wherever it stands in the data.

## 3. `src/uploadPhoto.ts`

Export `uploadPhoto({ reporter, upload, photoId })`, where `upload` is a function that returns a promise.

- When the upload fails, it is reported with a context `photo` that holds the `id`, and `uploadPhoto` still rejects with the same error.
- An upload can take minutes, and on our tablets the next customer often signs in meanwhile. A failure of the first customer's upload must not show up as one of the second customer.
- An upload that works reports nothing.

`npm run check` has to be green. Write tests for what you build. Do not use `any`, casts or `!`.
