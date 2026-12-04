#!/usr/bin/env bash
set -euo pipefail

project=$(cd "${2:-$(dirname "$0")}" && pwd)
sdk=${ANDROID_SDK_ROOT:-${ANDROID_HOME:?Set ANDROID_SDK_ROOT or ANDROID_HOME}}
tools="$sdk/build-tools/36.0.0"
platform="$sdk/platforms/android-36/android.jar"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

output=${1:?Usage: android/build-apk.sh /path/to/app.apk [project-directory] [asset-directory]}
assets=()
if [[ -n "${3:-}" ]]; then assets=(-A "$3"); fi
keystore=${GOODDAY_KEYSTORE:?Set GOODDAY_KEYSTORE to your Android signing keystore}
alias_name=${GOODDAY_KEY_ALIAS:?Set GOODDAY_KEY_ALIAS to your signing alias}
: "${GOODDAY_KEY_PASSWORD:?Export GOODDAY_KEY_PASSWORD for your keystore and key}"

mkdir -p "$work/classes" "$work/dex"
"$tools/aapt2" compile --dir "$project/res" -o "$work/resources.zip"
"$tools/aapt2" link -I "$platform" --manifest "$project/AndroidManifest.xml" \
  "${assets[@]}" -o "$work/unsigned.apk" "$work/resources.zip"
mapfile -d '' -t sources < <(find "$project/src" -name '*.java' -print0)
javac --release 8 -classpath "$platform" -d "$work/classes" "${sources[@]}"
jar --create --file "$work/classes.jar" -C "$work/classes" .
"$tools/d8" --release --min-api 26 --lib "$platform" --output "$work/dex" "$work/classes.jar"
(cd "$work/dex" && zip -q "$work/unsigned.apk" classes.dex)
"$tools/zipalign" -f 4 "$work/unsigned.apk" "$work/aligned.apk"
"$tools/apksigner" sign --ks "$keystore" --ks-key-alias "$alias_name" \
  --ks-pass env:GOODDAY_KEY_PASSWORD --key-pass env:GOODDAY_KEY_PASSWORD \
  --v4-signing-enabled false --out "$output" "$work/aligned.apk"
"$tools/apksigner" verify --verbose "$output"
