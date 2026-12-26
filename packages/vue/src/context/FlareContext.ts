import type { RegisteredFlare } from "src/types/Register";
import type { ComputedRef, InjectionKey } from "vue";

export const FLARE_CONTEXT: InjectionKey<ComputedRef<RegisteredFlare>> =
  Symbol("flare");
