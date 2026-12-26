import type { Breadcrumb } from "src/types/Breadcrumb";
import type { FlareSchema } from "src/types/FlareSchema";
import type { PrivacyPolicy } from "src/types/internal/PrivacyPolicy";
import type { MappingLoss } from "src/types/MappingLoss";
import { isRecord } from "src/utils/common/isRecord";
import { sanitizeString } from "src/utils/internal/privacy/sanitizeString";
import { sanitizeValue } from "src/utils/internal/privacy/sanitizeValue";
import { validateDeclared } from "src/utils/internal/schema/validateDeclared";

/** Validates, redacts and bounds one breadcrumb before it may be retained. */
export const prepareBreadcrumb = (
  breadcrumb: { name: string; data: unknown; timestamp: number },
  declared: FlareSchema["breadcrumbs"],
  policy: PrivacyPolicy,
): { value: Breadcrumb | null; losses: MappingLoss[] } => {
  const { timestamp } = breadcrumb;
  const path = `breadcrumbs.${breadcrumb.name}`;
  const losses: MappingLoss[] = [];

  const name = sanitizeString(breadcrumb.name, {
    path,
    maxLength: policy.limits.stringLength,
    scrub: policy.scrub,
    losses,
  });

  // A loss is told to diagnostics, where the name may stand only as it was scrubbed.
  const getLosses = () =>
    losses.map((loss) => ({
      ...loss,
      path: `breadcrumbs.${name}${loss.path.slice(path.length)}`,
    }));

  const validation = validateDeclared(
    declared,
    breadcrumb.name,
    breadcrumb.data,
  );

  if (
    !validation.valid ||
    (validation.value !== undefined && !isRecord(validation.value))
  ) {
    return {
      value: null,
      losses: [{ path: `breadcrumbs.${name}`, reason: "invalid" }],
    };
  }

  // A breadcrumb the predicate names keeps its name and loses its data.
  if (policy.redact(breadcrumb.name, path)) {
    return {
      value: Object.freeze({ name, data: null, timestamp }),
      losses: getLosses(),
    };
  }

  const sanitized = sanitizeValue(validation.value, path, policy);

  losses.push(...sanitized.losses);

  if (!isRecord(sanitized.value)) {
    if (validation.value !== undefined && sanitized.losses.length === 0) {
      losses.push({ path, reason: "unsupported" });
    }

    return {
      value: Object.freeze({ name, data: null, timestamp }),
      losses: getLosses(),
    };
  }

  return {
    value: Object.freeze({ name, data: sanitized.value, timestamp }),
    losses: getLosses(),
  };
};
