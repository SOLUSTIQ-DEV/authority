/** A tool definition, name or option is malformed. Nothing was stored. */
export class ValidationError extends Error {
  override readonly name = "ValidationError"
}

/** The store could not park or update an action. `check` turns this into a failed decision. */
export class StoreError extends Error {
  override readonly name = "StoreError"
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message)
  }
}
