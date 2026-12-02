/**
 * Runs against a real Postgres when AUTHORITY_TEST_DATABASE_URL is set (`sh scripts/test-db.sh`
 * prints one). Skipped otherwise. Also checks that the decisions table is append-only.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { pgAdapter } from "../adapters/pg.js"
import { storeContract } from "./contract.js"
import { sqlStore, type SqlStore } from "./postgres.js"

const url = process.env.AUTHORITY_TEST_DATABASE_URL

describe.skipIf(!url)("postgres", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pool: any
  let store: SqlStore

  beforeAll(async () => {
    const { Pool } = await import("pg")
    pool = new Pool({ connectionString: url })
    store = sqlStore({ db: pgAdapter(pool) })
    await store.migrate()
    await pool.query("DELETE FROM authority_actions")
  })

  afterAll(async () => {
    await pool?.end()
  })

  storeContract("postgres", async () => {
    await pool.query("DELETE FROM authority_actions")
    return store
  })

  it("refuses to update or delete a decision", async () => {
    const d = await store.insertDecision({
      id: `d-${Date.now()}`,
      tenant: "acme",
      agentId: "betty",
      level: "A",
      tool: "read_report",
      argsHash: "x",
      args: null,
      channel: "chat",
      byEmail: null,
      outcome: "executed",
      actionId: null,
      approvedBy: null,
      note: null,
      now: new Date(),
    })
    await expect(pool.query("UPDATE authority_decisions SET note = 'changed' WHERE id = $1", [d.id])).rejects.toThrow(/append-only/)
    await expect(pool.query("DELETE FROM authority_decisions WHERE id = $1", [d.id])).rejects.toThrow(/append-only/)
  })
})
