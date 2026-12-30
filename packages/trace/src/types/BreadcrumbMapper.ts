import type { TraceBreadcrumb } from "src/types/TraceBreadcrumb";

/**
 * A mapper that was looked up by the name of its event. It is a method on
 * purpose, as in `BreadcrumbTarget`: its parameter is compared bivariantly, so
 * the mapper of one event fits without a cast.
 */
export type BreadcrumbMapper = {
  map(properties: unknown): TraceBreadcrumb | null;
}["map"];
