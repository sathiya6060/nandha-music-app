// PRD C5: free tier only, no paid service or card route. A dependency for a
// payment/billing SDK is the one thing the repo itself can show; console
// plan changes remain an owner check.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'))
const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
const PAID = /^(stripe|@stripe\/.*|razorpay|braintree|@paypal\/.*|paypal-.*|@paddle\/.*|lemonsqueezy.*|@lemonsqueezy\/.*|square|@adyen\/.*|checkout-sdk-node)$/

describe('free tier only', () => {
  it('no payment / billing SDK in dependencies', () => {
    expect(deps.filter((d) => PAID.test(d))).toEqual([])
  })
})
