#!/usr/bin/env bash
set -euo pipefail

project=$(cd "$(dirname "$0")" && pwd)
repo=$(dirname "$project")
bundle=$(mktemp -d)
trap 'rm -rf "$bundle"' EXIT
output=${1:?Usage: android-customer/build-apk.sh /absolute/path/to/goodday-market.apk}

mkdir "$bundle/storefront"
node "$project/bundle-storefront.js" "$bundle"
bash "$repo/android/build-apk.sh" "$output" "$project" "$bundle"
