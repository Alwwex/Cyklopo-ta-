#!/usr/bin/env bash
# Test APK v Android emulatoru (CI workflow "Aplikace pro telefon").
#   bash mobile/scripts/ci-android-test.sh CykloComp.apk
set -euo pipefail
APK="$1"
PKG=cz.cyklocomp.app
HERE="$(cd "$(dirname "$0")" && pwd)"

adb wait-for-device
adb install -r "$APK"
adb logcat -c || true
adb shell am start -W -n "$PKG/.MainActivity"
sleep 8
adb exec-out screencap -p > cyklocomp-android-start.png

PID=""
for i in $(seq 1 30); do
  PID=$(adb shell pidof "$PKG" | tr -d '\r' || true)
  [ -n "$PID" ] && break
  sleep 1
done
echo "appka bezi, pid=$PID"
test -n "$PID"

SOCK=""
for i in $(seq 1 30); do
  SOCK=$(adb shell cat /proc/net/unix | tr -d '\r' | grep -o "webview_devtools_remote_$PID" | head -n1 || true)
  [ -n "$SOCK" ] && break
  sleep 1
done
echo "devtools: $SOCK"
test -n "$SOCK"
adb forward tcp:9222 "localabstract:$SOCK"

set +e
node "$HERE/ci-smoke.mjs" http://127.0.0.1:9222 2>&1 | tee android-test.log
RC=${PIPESTATUS[0]}
set -e
adb exec-out screencap -p > cyklocomp-android.png
adb logcat -d > logcat.txt || true
grep -E "FATAL EXCEPTION" -A8 logcat.txt && { echo "appka spadla"; RC=1; }
exit "$RC"
