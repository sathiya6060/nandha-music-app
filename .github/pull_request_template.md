## Checklist (fill pannanum, skip kudathu)
- [ ] 6 documents read paniten, affected docs update aachu (version/date/changelog)
- [ ] No new feature / existing behaviour break ila
- [ ] Old working flows E2E re-verify (play/pause/next/prev/playlist/share/search/nav/cards/login/admin)
- [ ] Regression test/gate add aachu
- [ ] Redis HIT/PING verify, ella component heartbeat visible, silent disconnect ila
- [ ] Live verify plan/proof (click-to-play <1.5s, buttons, console zero)
- [ ] Console zero literal proof (error 0, warning 0; browser-only intervention reason oda)
- [ ] All-API status proof (docs/monitoring.md inventory, read + write path, oru API miss ila)
- [ ] Monitor capture test (api_error PostHog-la vandha live proof)
- [ ] Built-asset gate pass (shell asset existence + smoke shell-assets)
- [ ] Fallback load = FAIL nu report panniyacha (cache/API fail silent ila)
- [ ] Gate impact reviewed: <only if this PR changes gate code — workflows, gate scripts, e2e, gate configs; state the impact and why no gate is weakened. CI R3 fails without this line checked with real text>
- [ ] Deleted code reviewed: <only if this PR deletes old code — a whole code/test file, >=20 net lines from one code file, or >=50 net code lines total; state what was removed and why the old behaviour is not needed, or what replaces it. CI R4 DELETED CODE ALERT fails without this line checked with real text>

## Anti-loop proof (fill for every fix; write n/a with reason only if truly not a fix)
- Root cause:
- Regression test name (must fail on old code):
- Forced-failure proof (break guarded thing -> gate red -> restore -> green):
- Gate added/updated so this cannot return silently:
- Linked issue: Fixes #
- Live proof after deploy (buildId + real path), issue closes only after this:
