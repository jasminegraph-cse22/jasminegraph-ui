#!/bin/sh
# Run after installing Backend dependencies with npm ci --legacy-peer-deps.
set -eu
cd "$(dirname "$0")/../.."
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
export NODE_PATH="$PWD/Backend/node_modules"
"$NODE_PATH/.bin/tsc" -p unit/backend/tsconfig.cypher.json --outDir "$build"
"$NODE_PATH/.bin/jest" --config '{"transform":{}}' --rootDir "$build" --runInBand --silent
