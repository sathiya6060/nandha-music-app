import pathlib, re, os, json
NL = chr(10)
configs = {}
for cfg in ('playwright.config.js','playwright.cover.config.js','playwright.synthetic.config.js'):
    p = pathlib.Path(cfg)
    configs[cfg] = p.read_text() if p.exists() else ''
lines = []
lines.append('# E2E detailed report - file-wise, line-wise (20 Dec 2026, v1.2.58)')
lines.append('')
lines.append('Generated from code on branch fix/v1.2.58-cls-gates. Status = gate wiring in code;')
lines.append('run status is proven only by CI/deploy logs, not by this file.')
lines.append('')
total_tests = 0
for spec in sorted(pathlib.Path('e2e').glob('*.spec.js')):
    s = spec.read_text(); ls = s.splitlines()
    gate = "from './gate.js'" in s or 'from "./gate.js"' in s
    regs = [c for c, txt in configs.items() if spec.name in txt]
    tests = []
    for i, line in enumerate(ls, 1):
        m = re.search(r"test(?:\.describe)?\(\s*['\"`]([^'\"`]{3,120})", line)
        if m: tests.append((i, m.group(1).replace('|','/')))
    total_tests += len(tests)
    lines.append('## ' + str(spec) + ' - ' + str(len(ls)) + ' lines, ' + str(len(tests)) + ' tests')
    lines.append('')
    lines.append('- gate.js import: ' + ('YES' if gate else 'NO - MISS'))
    lines.append('- registered in: ' + (', '.join(regs) if regs else 'NO CONFIG - MISS'))
    lines.append('- status: ' + ('GATE' if gate and regs else 'MISS'))
    lines.append('')
    lines.append('| Line | Test |')
    lines.append('|---|---|')
    for i, title in tests:
        lines.append('| ' + str(spec) + ':' + str(i) + ' | ' + title + ' |')
    lines.append('')
lines.append('## Gate scripts')
lines.append('')
lines.append('| File | Lines | Wired in |')
lines.append('|---|---|---|')
wf = ''
for p in pathlib.Path('.github/workflows').glob('*.yml'):
    wf += p.read_text()
pkg = pathlib.Path('package.json').read_text()
for p in sorted(pathlib.Path('scripts').rglob('*')):
    if p.is_file() and p.suffix in ('.mjs','.js','.sh'):
        wired = []
        if p.name in wf: wired.append('workflow')
        if p.name in pkg: wired.append('package.json')
        lines.append('| ' + str(p) + ' | ' + str(len(p.read_text(errors='ignore').splitlines())) + ' | ' + (', '.join(wired) if wired else 'test/helper only') + ' |')
lines.append('')
lines.append('## Unit contract tests')
lines.append('')
lines.append('| File | Lines | Tests |')
lines.append('|---|---|---|')
for p in sorted(pathlib.Path('src').rglob('*.test.js')) + sorted(pathlib.Path('scripts').rglob('*.test.js')):
    s = p.read_text(errors='ignore')
    lines.append('| ' + str(p) + ' | ' + str(len(s.splitlines())) + ' | ' + str(len(re.findall(r"\b(it|test)\(", s))) + ' |')
lines.append('')
lines.append('Total E2E test declarations: ' + str(total_tests))
pathlib.Path('docs/6docs/09-E2E-Report.md').write_text(NL.join(lines) + NL)
inv = pathlib.Path('docs/feature-inventory-checklist.md'); s = inv.read_text()
if '09-E2E-Report' not in s:
    inv.write_text(s + NL + '| docs/6docs/09-E2E-Report.md | E2E file-wise line-wise report |' + NL)
os.remove(__file__)
print('report written, e2e tests', total_tests)
