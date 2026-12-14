// The application's own client calls, which the skills import without showing.
import type { HttpRequest } from "@priemskiyyy/flare-http";

export declare const sendReport: (request: HttpRequest) => Promise<void>;
export declare const saveDocument: (documentId: string) => Promise<void>;
export declare const uploadAvatar: (file: Blob) => Promise<void>;
export declare const submitOrder: () => Promise<void>;
