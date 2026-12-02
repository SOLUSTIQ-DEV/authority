import type { IntentPattern } from "./types.js"

/** The first intent whose test matches the request, or null. Regexes see the lowercased text, functions the original. */
export function detectIntent(text: string | null | undefined, patterns: IntentPattern[]): string | null {
  const original = text ?? ""
  const lower = original.toLowerCase()
  for (const p of patterns) {
    const hit = typeof p.test === "function" ? p.test(original) : p.test.test(lower)
    if (hit) return p.label
  }
  return null
}

/**
 * Starter patterns for the four things a company never lets an agent do on its own: hiring and
 * firing, pay, payments and contracts. English only; add your languages and your own words. They
 * are deliberately narrow ("raise the price" is not a pay raise); a false refusal costs a person a
 * minute, a missed one costs more, so err on the side of your own additions.
 */
export const STARTER_INTENTS: IntentPattern[] = [
  { label: "hiring/firing", test: /\bfire (him|her|them|(the|our|my|that) \w+( \w+)?)\b|\bhire (him|her|them|someone|a new \w+)\b|\bdismiss\b|\blay off\b/i },
  { label: "salary", test: /\ba (\d+\s*%\s*)?raise\b|\braise (his|her|their|\w+'s) (salary|pay|wage)\b|\bsalary\b|\bpayroll\b/i },
  { label: "discipline", test: /\bwarning letter\b|\bdisciplinary\b/i },
  { label: "payment", test: /\bmake (a |the )?payment\b|\bpay (the |a |an )?\w+ (invoice|bill|hotel|supplier)\b|\bpay (him|her|them)\b|\bwire\b.*\bmoney\b|\btransfer\b.*\bfunds\b/i },
  { label: "contract", test: /\bsign (the |a )?contract\b|\bterminate (the |a )?contract\b/i },
]
