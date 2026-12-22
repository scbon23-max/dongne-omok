# Project Instructions

## User Preferences — Game Room

- 2026-09-08: The user explicitly accepts authentication vulnerabilities and experience-point manipulation in this game room. Exclude login/authentication hardening, sender-identity impersonation prevention, and XP anti-cheat from audits and fixes unless the user explicitly requests them again. Do not repeatedly warn about these accepted issues or make them prerequisites for other work.
- Continue fixing ordinary gameplay, private answer delivery, connection isolation, result persistence, ranking accuracy, and invalid-input handling. This preference is scoped to the game room, not other projects.

## Remote Action Safety

- The user has approved routine deployments of requested game room changes to this project's existing GitHub Pages site. After testing locally, push the requested changes to `origin/main` and verify the live site without asking for another deployment confirmation.
- Honor requests to keep work local or stop at a mockup, review, or test. Keep unrelated edits out of the deployment.
- Other publishing destinations and pull requests still require explicit approval.
- Never change remote databases, including Supabase schema or data, without explicit approval in the current conversation.
- Start a local development server only when the user explicitly asks, and clearly identify it as local rather than deployed.
