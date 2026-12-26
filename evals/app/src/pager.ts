/** What our monitoring service gives us. We cannot change it. */
export type PagerSdk = {
  /** Only after the login of the app has finished. Before that, `page` loses what it is given. */
  isReady: () => boolean;
  /** Who the service files a page under. The app keeps it up to date by itself. */
  currentUserId: () => string | null;
  /** Rejects when the service does not take it. The answer is the number of the page. */
  page: (entry: PageEntry) => Promise<string>;
};

/** There is nothing else to fill in, and it is only for errors. */
export type PageEntry = {
  title: string;
  details: Record<string, unknown>;
};
