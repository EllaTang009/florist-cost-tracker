<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project conventions (this project, outside the Next.js-managed blocks)

- NEVER create or redirect files with PowerShell `>` / `Out-File` / `Set-Content` (they emit UTF-16 or GBK + CRLF on this machine). Write files as UTF-8 without BOM with LF line endings, via the file tools or a Node script (e.g. `fs.writeFileSync(path, content, "utf8")`).
- Keep dependency majors pinned: Next 16.5.x, Prisma 6.19.x, React 19.3.x. Do not upgrade.
