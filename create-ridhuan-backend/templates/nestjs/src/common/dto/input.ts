import { Transform } from "class-transformer";
import { ValidateIf } from "class-validator";

/** Optional, but null is refused. IsOptional() skips every check for null. */
export function IsOmittable(): PropertyDecorator {
  return ValidateIf((_object, value: unknown) => value !== undefined);
}

/** Trims first, so text made only of spaces fails MinLength(1). */
export function Trim(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  );
}
