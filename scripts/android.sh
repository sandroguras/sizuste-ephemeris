#!/bin/sh
set -eu
: "${ANDROID_HOME:?}" "${ANDROID_SERIAL:?}"
case "$ANDROID_SERIAL" in emulator-*) ;; *) echo 'Use a disposable emulator' >&2; exit 1;; esac
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/build-tools/36.0.0:$PATH"
jar="$ANDROID_HOME/platforms/android-36/android.jar"
tmp=$(mktemp -d)
(
cd "$tmp"
cat > AndroidManifest.xml <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="org.sizuste.trials">
<uses-sdk android:minSdkVersion="28" android:targetSdkVersion="36"/>
<uses-permission android:name="android.permission.INTERNET"/>
<application android:usesCleartextTraffic="true">
<activity android:name=".Trial" android:exported="true"/>
</application></manifest>
XML
cat >Trial.java <<'JAVA'
package org.sizuste.trials;
public class Trial extends android.app.Activity {
 public void onCreate(android.os.Bundle b) {
  super.onCreate(b);
  android.net.Uri url=getIntent().getData();
  if(url==null || !"127.0.0.1".equals(url.getHost()) || !"http".equals(url.getScheme())) { finish(); return; }
  android.webkit.WebView view=new android.webkit.WebView(this);
  view.getSettings().setJavaScriptEnabled(true);
  view.getSettings().setAllowFileAccess(false);
  view.setWebViewClient(new android.webkit.WebViewClient());
  setContentView(view);
  view.loadUrl(url.toString());
 }
}
JAVA
javac --release 11 -cp "$jar" Trial.java
d8 --lib "$jar" --min-api 28 Trial.class
aapt package -f -M AndroidManifest.xml -I "$jar" -F trial.apk
aapt add trial.apk classes.dex
zipalign 4 trial.apk aligned.apk
keytool -genkeypair -alias trial -keyalg RSA -keystore trial.jks -storepass temporary -dname CN=Test -validity 1
apksigner sign --ks trial.jks --ks-pass pass:temporary aligned.apk
adb install aligned.apk
)
trap 'adb uninstall org.sizuste.trials' EXIT
SIZUSTE_BROWSER=android node scripts/ephemeris-lab/natal/browser.mjs
