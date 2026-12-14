// npm run apk: sestavi instalacni APK pro Android (debug - jde rovnou nainstalovat do telefonu).
// Potrebuje Android SDK (nainstaluj Android Studio) a Javu 21.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const androidDir = path.join(appDir, 'android');
const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';

const res = spawnSync(gradlew, ['assembleDebug'], { cwd: androidDir, stdio: 'inherit', shell: process.platform === 'win32' });
if (res.status !== 0) {
  console.error('\n✗ Sestavení APK selhalo. Máš nainstalované Android Studio (Android SDK) a Javu 21?');
  console.error('  Jednodušší cesta: hotové APK stáhni z GitHubu (Actions → „Aplikace pro telefon“).');
  process.exit(res.status || 1);
}
const apk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (!existsSync(apk)) { console.error(`✗ Nenašel jsem ${apk}`); process.exit(1); }
const out = path.join(appDir, 'CykloComp.apk');
copyFileSync(apk, out);
console.log(`\n✓ Hotovo: ${out}\n  Pošli si ho do telefonu a nainstaluj (povol instalaci z neznámých zdrojů).`);
