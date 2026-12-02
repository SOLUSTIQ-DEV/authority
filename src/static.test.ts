/**
 * Static checks on the source: no SQL built by interpolation (every value is a bound parameter),
 * every statement filters on the tenant.
 */
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

import { MIGRATION_STATEMENTS } from "./store/schema.js"

const file = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8")

describe("static", () => {
  it("the SQL store never interpolates values into a statement", () => {
    const src = file("./store/postgres.ts")
    const templates = src.match(/`[^`]*`/g) ?? []
    const sqlTemplates = templates.filter((t) => /\b(SELECT|INSERT|UPDATE|DELETE)\b/.test(t))
    expect(sqlTemplates.length).toBeGreaterThan(5)
    for (const t of sqlTemplates) {
      const interpolations = t.match(/\$\{[^}]*\}/g) ?? []
      // Only the column lists are interpolated, and they are constants.
      for (const i of interpolations) expect(["${ACTION_COLS}", "${DECISION_COLS}"]).toContain(i)
      expect(t, t).toMatch(/tenant = \$1|INSERT INTO/)
    }
  })

  it("the schema creates both tables and the append-only trigger", () => {
    const all = MIGRATION_STATEMENTS.join("\n")
    expect(all).toContain("CREATE TABLE IF NOT EXISTS authority_actions")
    expect(all).toContain("CREATE TABLE IF NOT EXISTS authority_decisions")
    expect(all).toContain("BEFORE UPDATE OR DELETE ON authority_decisions")
  })
})
