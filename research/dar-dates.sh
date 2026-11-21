#!/bin/sh
# Lists the date each DAR file was added to the Splice repo's daml/dars folder.
# Usage: sh research/dar-dates.sh > research/dar-dates.txt
# Needs git and network access. Clones history only (no file contents), ~1 min.
set -e
dir=$(mktemp -d)
git clone -q --filter=blob:none --no-checkout https://github.com/canton-network/splice.git "$dir/splice"
git -C "$dir/splice" log --diff-filter=A --format='@%cs' --name-only -- daml/dars |
  awk '/^@/{d=substr($1,2);next} NF{print d, $0}'
rm -rf "$dir"
