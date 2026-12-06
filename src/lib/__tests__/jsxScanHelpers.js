import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Shared source scanners for the console/DevTools contract tests:
// list every .jsx under src (excluding tests) and extract whole
// opening tags for a tag-name pattern, respecting quotes/braces.
export function jsxFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : jsxFiles(path)
    return path.endsWith('.jsx') ? [path] : []
  })
}

export function scanTags(source, pattern) {
  const tags = []
  let match
  while ((match = pattern.exec(source))) {
    let i = pattern.lastIndex
    let depth = 0
    let quote = null
    while (i < source.length) {
      const char = source[i]
      if (quote) {
        if (char === '\\') i += 1
        else if (char === quote) quote = null
      } else if (char === '"' || char === "'" || char === '`') quote = char
      else if (char === '{') depth += 1
      else if (char === '}') depth = Math.max(0, depth - 1)
      else if (char === '>' && depth === 0) break
      i += 1
    }
    tags.push(source.slice(match.index, i + 1))
  }
  return tags
}
