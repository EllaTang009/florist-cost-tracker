#!/bin/sh
# Florist Cost Tracker — container entrypoint.
# Kept as LF line endings (enforced by .gitattributes: *.sh text eol=lf).
set -e

# Apply pending Prisma migrations, then start the Next.js standalone server.
# The Prisma CLI is invoked directly through node so this works regardless of
# PATH or node_modules/.bin shims (the standalone bundle does not include them).
node node_modules/prisma/build/index.js migrate deploy

exec node server.js
