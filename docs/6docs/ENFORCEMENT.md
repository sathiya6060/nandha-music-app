# Enforcement — ini varaama iruka rule (Sathiya, 16 Dec 2026)

Memory mattum ila, repo-la gate:
1. No new features. Existing app gap/bug/error ilaama 100% work dhaan main.
2. Oru oru change-kum 6 documents read + affected docs update (version/date/changelog).
3. Old working code break aga kudathu: regression E2E (play/pause/next/prev/playlist/share/search/nav/cards/login/admin) + live verify.
4. Ella component heartbeat visible: Pages/Supabase/Redis/Tigris/Edge/Auth/Sentry/PostHog/BetterStack. Silent disconnect = FAIL.
5. Redis HIT/PING gate: smoke/monitor + production-config refuse wrong token.
6. PR checklist fill pannanum (template). CI contract test indha file + checklist + redis gates iruka-nu verify pannum; remove panna CI fail.
Branch protection (user approval venum, settings change panala): require PR, require CI/SQL/Lighthouse/Sonar checks, require conversation resolution, block force-push main.


Architecture dhaan main (Sathiya, 16 Dec 2026): ella architecture component-um app-oda connect, ella flow-um irukanum, adha vachi dhaan development. Silent disconnect = FAIL, heartbeat visible. Rules: [DEVELOPMENT-RULES.md](DEVELOPMENT-RULES.md)
