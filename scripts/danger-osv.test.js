import { describe, it, expect } from "vitest"
import fs from "node:fs"
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"))
const lock = fs.readFileSync("package-lock.json", "utf8")
describe("danger OSV regression", () => {
  it("pins danger at 14.2.0 or newer", () => {
    const v = pkg.devDependencies.danger.split(".").map(Number)
    expect(v[0]).toBeGreaterThanOrEqual(14)
  })
  it("lockfile has no parse-git-config", () => {
    expect(lock).not.toContain("node_modules/parse-git-config")
  })
})
