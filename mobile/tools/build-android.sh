#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
android_sdk=${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}
if [[ -z "$android_sdk" ]]; then
  echo 'Set ANDROID_SDK_ROOT to a Linux Android SDK with platform 35 and Build Tools 35.0.0.' >&2
  exit 1
fi

platform_jar="$android_sdk/platforms/android-35/android.jar"
build_tools="$android_sdk/build-tools/35.0.0"
if [[ ! -x "$build_tools/aapt2" ]]; then build_tools="$android_sdk/build-tools/android-15"; fi
if [[ ! -f "$platform_jar" || ! -x "$build_tools/aapt2" || ! -x "$build_tools/apksigner" ]]; then
  echo 'Android SDK Platform 35 or Build Tools 35.0.0 is missing.' >&2
  exit 1
fi

java_bin=${JAVA_HOME:+$JAVA_HOME/bin/}java
keytool_bin=${JAVA_HOME:+$JAVA_HOME/bin/}keytool
preview_key=${BCUT_ANDROID_KEYSTORE:-"$PWD/.beatcut-preview.keystore"}
version=$(node -p "require('./package.json').version")
output="$PWD/out/beatcut-mobile-${version}.apk"
android_src="$PWD/android/app/src/main"
temporary=$(mktemp -d)
trap 'rm -rf "$temporary"' EXIT

if ! grep -Fq "android:versionName=\"$version\"" "$android_src/AndroidManifest.xml"; then
  echo 'The Android manifest and mobile package have different versions.' >&2
  exit 1
fi

npm run build
mkdir -p "$temporary/classes" "$temporary/dex" "$temporary/assets/web" out
cp -R dist/. "$temporary/assets/web/"

sources=()
while IFS= read -r -d '' source; do sources+=("$source"); done < <(find "$android_src/java" -name '*.java' -print0)
"$java_bin" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -Xlint:-options -encoding UTF-8 \
  -classpath "$platform_jar" -d "$temporary/classes" "${sources[@]}"

classes=()
while IFS= read -r -d '' class; do classes+=("$class"); done < <(find "$temporary/classes" -name '*.class' -print0)
"$build_tools/d8" --release --min-api 23 --lib "$platform_jar" --output "$temporary/dex" "${classes[@]}"
"$build_tools/aapt2" compile --dir "$android_src/res" -o "$temporary/resources.zip"
"$build_tools/aapt2" link -I "$platform_jar" --manifest "$android_src/AndroidManifest.xml" \
  -A "$temporary/assets" -o "$temporary/unsigned.apk" "$temporary/resources.zip"
zip -q -j "$temporary/unsigned.apk" "$temporary/dex/"*.dex
"$build_tools/zipalign" -f 4 "$temporary/unsigned.apk" "$temporary/aligned.apk"

if [[ ! -f "$preview_key" ]]; then
  mkdir -p "$(dirname "$preview_key")"
  "$keytool_bin" -genkeypair -noprompt -keystore "$preview_key" -storetype PKCS12 \
    -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 \
    -dname 'CN=BeatCut Mobile Preview, O=BeatCut' -validity 10000
fi
"$build_tools/apksigner" sign --ks "$preview_key" --ks-key-alias androiddebugkey --ks-pass pass:android \
  --out "$output" "$temporary/aligned.apk"
"$build_tools/apksigner" verify --verbose "$output"
"$build_tools/zipalign" -c 4 "$output"
printf 'APK: %s\n' "$output"
