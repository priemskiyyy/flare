import type { createReporter } from "./createReporter";

type Options = {
  reporter: ReturnType<typeof createReporter>;
  upload: () => Promise<unknown>;
  photoId: string;
};

export const uploadPhoto = async ({ reporter, upload, photoId }: Options) => {
  const scope = reporter.scope({ contexts: { photo: { id: photoId } } });

  try {
    await upload();
  } catch (error) {
    scope.capture(error);

    throw error;
  }
};
