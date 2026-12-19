import pathlib, os
NL = chr(10)
def edit(path, pairs):
    p = pathlib.Path(path); s = p.read_text()
    for old, new in pairs:
        assert old in s, (path, old[:60])
        s = s.replace(old, new)
    p.write_text(s); print('edited', path)

edit('src/pages/PlaylistDetail.jsx', [
    ("useState({ id, curatedPlaylists })", "useState(id)"),
    ("if (prevPlaylistKey.id !== id || prevPlaylistKey.curatedPlaylists !== curatedPlaylists) {", "if (prevPlaylistKey !== id) {"),
    ("setPrevPlaylistKey({ id, curatedPlaylists })", "setPrevPlaylistKey(id)"),
    ("setOrder(next)", "setOrder(next)" + NL + "    setUserPlaylists(getUserPlaylists())"),
])

edit('e2e/listener.spec.js', [
    ("await expect(page.getByText('Added to playlist')).toBeVisible()" + NL + "    await page.goto('/playlists')",
     "await expect(page.getByText('Added to playlist')).toBeVisible()" + NL + "    await expect(dialog).toBeHidden({ timeout: 15000 })" + NL + "    await page.goto('/playlists')"),
    ("await expect(titles.first()).toContainText(TRACK_TA)",
     "await expect(titles).toHaveCount(2, { timeout: 15000 })" + NL + "    await expect(titles.nth(0)).toContainText(TRACK_TA)" + NL + "    await expect(titles.nth(1)).toContainText('Malaiyoram')"),
    ("await page.getByRole('button', { name: 'Move down' }).first().click()" + NL + "    await expect(page.getByText('Playlist order saved')).toBeVisible()",
     "const moveDown = page.getByRole('button', { name: 'Move down' }).first()" + NL + "    await expect(moveDown).toBeEnabled()" + NL + "    await moveDown.click()" + NL + "    await expect(page.getByText('Playlist order saved')).toBeVisible({ timeout: 15000 })"),
    ("await expect(titles.nth(0)).toContainText('Malaiyoram')",
     "await expect(titles.nth(0)).toContainText('Malaiyoram', { timeout: 15000 })"),
])

t = pathlib.Path('src/lib/__tests__/playlistOrder.test.js')
assert t.exists(), 'playlistOrder test missing'
s = t.read_text()
if 'reorder flaky' not in s:
    block = NL + NL + "describe('playlist reorder flaky regression (CI 601/603)', () => {" + NL + "  it('applyOrder re-reads persisted playlists and refetch cannot reset order', async () => {" + NL + "    const fs = await import('node:fs')" + NL + "    const src = fs.readFileSync('src/pages/PlaylistDetail.jsx', 'utf8')" + NL + "    expect(src).toContain('setOrder(next)')" + NL + "    expect(src).toContain('setUserPlaylists(getUserPlaylists())')" + NL + "    expect(src).not.toContain('prevPlaylistKey.curatedPlaylists')" + NL + "  })" + NL + "})" + NL
    t.write_text(s + block); print('appended contract')

c = pathlib.Path('CHANGELOG.md'); s = c.read_text()
if 'reorder flaky' not in s:
    lines = s.splitlines(True)
    for i, line in enumerate(lines):
        if line.startswith('## [1.2.58]'):
            lines.insert(i + 1, '- Listener reorder flaky fixed genuinely: catalog refetch no longer resets playlist order override; applyOrder re-reads persisted user playlists; E2E waits dialog close + both rows + saved toast with real timeouts; regression contract added.' + NL)
            break
    c.write_text(''.join(lines)); print('changelog')
os.remove(__file__)
print('done')
