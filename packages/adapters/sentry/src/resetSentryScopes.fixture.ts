import * as Sentry from "@sentry/browser";

/** Empties the scopes a test wrote to. Sentry 11 has no `scope.clear` any more. */
export const resetSentryScopes = () => {
  for (const scope of [Sentry.getIsolationScope(), Sentry.getCurrentScope()]) {
    const { tags, contexts } = scope.getScopeData();

    for (const key of Object.keys(tags)) {
      scope.setTag(key, undefined);
    }

    for (const name of Object.keys(contexts)) {
      scope.setContext(name, null);
    }

    scope.setUser(null);
    scope.clearBreadcrumbs();
  }
};
