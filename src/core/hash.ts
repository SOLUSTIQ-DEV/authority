import { createHash, randomUUID } from "node:crypto"

/** JSON with object keys sorted at every depth and `undefined` as null, so equal arguments hash equally. */
export function stableJson(value: unknown): string {
  return JSON.stringify(stable(value))
}

function stable(v: unknown): unknown {
  if (v === undefined) return null
  if (Array.isArray(v)) return v.map(stable)
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>
    return Object.fromEntries(
      Object.keys(o)
        .sort()
        .map((k) => [k, stable(o[k])]),
    )
  }
  return v
}

/** 16 hex characters of the SHA-256 of the stable JSON: the identity of a call's arguments. */
export function hashArgs(args: unknown): string {
  return createHash("sha256").update(stableJson(args)).digest("hex").slice(0, 16)
}

export const newId = (): string => randomUUID()
