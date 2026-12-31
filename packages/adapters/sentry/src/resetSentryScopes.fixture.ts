import * as Sentry from "@sentry/browser";

/**
 * Empties the scopes a test wrote to. Sentry 11 has no `scope.clear` any more,
 * and `setTag(key, undefined)` leaves the key behind, which hides a tag of the
 * native scope from the next test. The scope hands out its own objects.
 */
export const resetSentryScopes = () => {
  for (const scope of [Sentry.getIsolationScope(), Sentry.getCurrentScope()]) {
    const { tags, contexts } = scope.getScopeData();

    for (const key of Object.keys(tags)) {
      Reflect.deleteProperty(tags, key);
    }

    for (const name of Object.keys(contexts)) {
      Reflect.deleteProperty(contexts, name);
    }

    scope.setUser(null);
    scope.clearBreadcrumbs();
  }
};
