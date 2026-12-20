C = 'src/lib/__tests__/coverGateLayoutContract.test.js'
c = open(C).read()
add = '''  it('CI enforces CLS budget with delayed mock like preview (deploy #40)', () => {
    const cover = read('e2e/live-cover.spec.js')
    expect(cover).not.toContain('if (LIVE) expect(a.cls')
    expect(cover).toContain('toBeLessThanOrEqual(0.05)')
    expect(cover).toContain('320px')
    const mock = read('e2e/mock-backend.js')
    expect(mock).toContain('RESPONSE_DELAYS')
    expect(mock).toContain('siteSettings: 700')
    expect(mock).toContain('delayedFulfill')
  })
  it('async layout reserves exist (deploy #40)', () => {
    const css = read('src/styles/theme.css')
    expect(css).toContain('async-cls-reserve')
    expect(css).toContain('.topbar__actions{min-width:314px}')
    expect(css).toContain('.app-footer{min-height:124px}')
    expect(css).toContain('.page-head{min-height:212px}')
    expect(read('src/pages/Login.jsx')).toContain('siteSettings.isFetching')
  })
'''
if 'RESPONSE_DELAYS' not in c:
    c = c.rstrip()
    assert c.endswith('})')
    c = c[:-2] + add + '})\n'
    open(C, 'w').write(c)
print('contract appended', 'RESPONSE_DELAYS' in open(C).read())
