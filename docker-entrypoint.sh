#!/bin/sh
# Hosts such as Render mount the data disk owned by root. Fix ownership, then run as the app user.
set -e
if [ "$(id -u)" = "0" ]; then
  mkdir -p "${DATA_DIR:-/data}"
  chown -R nextjs:nodejs "${DATA_DIR:-/data}"
  exec setpriv --reuid=nextjs --regid=nodejs --init-groups "$@"
fi
exec "$@"
