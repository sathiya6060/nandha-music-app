import pathlib, os
def rep(p,a,b):
 t=pathlib.Path(p).read_text(); assert a in t,(p,a[:50]); pathlib.Path(p).write_text(t.replace(a,b,1)); print(p)
rep('scripts/lib/previewAssets.mjs', 'export function versionMatches', "export function isAllowedPreviewBase(value) {\n  try {\n    const u = new URL(value)\n    return u.protocol === 'https:' && (u.hostname === 'nandhamusic.pages.dev' || u.hostname.endsWith('.nandhamusic.pages.dev'))\n  } catch { return false }\n}\nexport function versionMatches")
rep('scripts/lib/previewAssets.test.js', "import { parseAssetUrls, versionMatches }", "import { parseAssetUrls, versionMatches, isAllowedPreviewBase }")
rep('scripts/lib/previewAssets.test.js', "  it('stale version.json", "  it('only allows our Cloudflare preview hosts (SSRF guard)', () => {\n    expect(isAllowedPreviewBase('https://gate-preview.nandhamusic.pages.dev')).toBe(true)\n    expect(isAllowedPreviewBase('https://evil.example.com')).toBe(false)\n    expect(isAllowedPreviewBase('http://gate-preview.nandhamusic.pages.dev')).toBe(false)\n  })\n  it('stale version.json")
rep('scripts/wait-preview-assets.mjs', "import { parseAssetUrls, versionMatches }", "import { parseAssetUrls, versionMatches, isAllowedPreviewBase }")
rep('scripts/wait-preview-assets.mjs', "if (!base) {", "if (!isAllowedPreviewBase(base)) { console.error('preview url host not allowed'); process.exit(2) }\nif (!base) {")
rep('scripts/wait-preview-assets.mjs', "bad.push(`${r.status} ${u}`)", "bad.push(`${r.status} ${new URL(u).pathname.replace(/[^a-zA-Z0-9/_.-]/g, '')}`)")
os.remove('fix158.py'); print('done')
