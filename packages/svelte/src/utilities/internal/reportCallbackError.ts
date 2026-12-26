/**
 * Hands over what an application's own callback threw. Thrown on, it would take the fallback away
 * from the user, who sees it because something else failed already.
 */
export const reportCallbackError = (error: unknown) => {
  if (typeof globalThis.reportError === "function") {
    globalThis.reportError(error);

    return;
  }

  // Node and older React Native runtimes have no reportError, and a throw in a later task would end a server.
  console.error(error);
};
