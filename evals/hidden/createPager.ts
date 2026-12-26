import type { PageEntry, PagerSdk } from "../src/pager";

export const createPager = () => {
  const pages: PageEntry[] = [];

  const state: { isReady: boolean; userId: string | null; refuses: boolean } = {
    isReady: true,
    userId: null,
    refuses: false,
  };

  const sdk: PagerSdk = {
    isReady: () => state.isReady,
    currentUserId: () => state.userId,
    page: async (entry) => {
      if (state.refuses) {
        throw new Error("The pager refuses");
      }

      pages.push(entry);

      return `page-${pages.length}`;
    },
  };

  return { pages, state, sdk };
};
