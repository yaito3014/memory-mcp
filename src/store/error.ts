export type StoreErrorKind =
  "not_allowed" | "not_found" | "invalid" | "unavailable";

/** A refusal whose message names only repository-relative paths, so it is safe to show to the caller. */
export class StoreError extends Error {
  readonly kind: StoreErrorKind;

  constructor(kind: StoreErrorKind, message: string) {
    super(message);
    this.name = "StoreError";
    this.kind = kind;
  }
}
