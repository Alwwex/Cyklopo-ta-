# CykloComp – aplikace (npm): počítač přes USB, telefon přes Bluetooth

Jedna appka, dva způsoby použití:

| Kde | Jak se spustí | Spojení s CykloCompem |
|---|---|---|
| **Počítač** (Mac / Windows / Linux) | `npm start` → otevře se v Chrome na `localhost` | **USB kabel** (i Bluetooth) |
| **Android** | APK z GitHubu, nebo `npm run apk` | **Bluetooth** |
| **iPhone** | `npm run ios` → Xcode → Run | **Bluetooth** |

Vzhled i funkce (tachometr, mapa s trasami, historie jízd, odznaky, nastavení)
jsou všude stejné – appka sdílí kód s webovou verzí [`webapp/`](../webapp/README.md).
Na telefonu se místo prohlížečového Bluetooth používá nativní Bluetooth systému,
takže funguje i na **iPhonu**, kde webová verze Bluetooth neumí.

## Co potřebuješ

- **Node.js 24 nebo novější** – <https://nodejs.org> (verze „LTS“). Ověř: `node -v`
- na počítači **Google Chrome** nebo **Microsoft Edge** (Safari a Firefox USB neumí)

## 1. Na počítači přes USB (localhost)

```bash
cd mobile
npm install        # jen poprvé
npm start
```

V terminálu se objeví `🚲 CykloComp běží na http://localhost:5173` a otevře se Chrome.

1. Zapoj CykloComp USB-C kabelem do počítače.
2. V appce klikni na **USB kabel** a vyber zařízení (ESP32-C3 / USB JTAG).
3. Hotovo – appka si nastaví čas, stáhne jízdy a ukazuje rychlost živě.

Příště se už připojí sama, jakmile CykloComp zapojíš. Konec: `Ctrl+C` v terminálu.

- `npm start -- --no-open` – spustí server bez otevírání prohlížeče
- Úpravy v [`webapp/`](../webapp/) se projeví hned po uložení (stránka se obnoví).
- **Arduino IDE / sériový monitor musí být zavřený** – port může mít otevřený jen jeden program.
- Bez hardwaru: klikni na **Demo**.

## 2. Android

### a) Hotové APK z GitHubu (nejjednodušší)

1. GitHub → záložka **Actions** → **Aplikace pro telefon** → poslední zelený běh.
2. Dole v **Artifacts** stáhni **CykloComp-android** a rozbal → `CykloComp.apk`.
3. Pošli si APK do telefonu (kabel, Google Disk, e-mail) a otevři ho.
   Android se zeptá, jestli povolit instalaci z neznámých zdrojů → **Povolit**.
4. Při prvním připojení appka požádá o povolení **Zařízení v okolí** (Bluetooth) → **Povolit**.

### b) Sestavit APK sám

Potřebuješ [Android Studio](https://developer.android.com/studio) (obsahuje Android SDK a Javu 21).

```bash
cd mobile
npm install
npm run apk        # → mobile/CykloComp.apk
```

Nebo `npm run android` – otevře projekt v Android Studiu, zapoj telefon
(s povoleným *Laděním přes USB*) a klikni na ▶ **Run**.

## 3. iPhone

Potřebuješ **Mac s Xcode** (z App Store) a Apple ID.

```bash
cd mobile
npm install
npm run ios        # sestaví appku a otevře Xcode
```

V Xcode:

1. Vlevo klikni na **App** → záložka **Signing & Capabilities** → **Team**: vyber své Apple ID
   (*Add Account…*, stačí zdarma). Když hlásí obsazené *Bundle Identifier*,
   změň `cz.cyklocomp.app` na něco svého, např. `cz.tvojejmeno.cyklocomp`.
2. Nahoře vyber svůj **iPhone** (připojený kabelem) a klikni na ▶ **Run**.
3. Na iPhonu poprvé: *Nastavení → Obecné → VPN a správa zařízení* → důvěřovat vývojáři.
   Na iOS 16+ ještě zapnout *Nastavení → Soukromí a zabezpečení → Režim pro vývojáře*.

Simulátor iPhonu Bluetooth nemá – appka v něm poběží, ale připojit se dá jen *Demo*.
S bezplatným Apple ID appka na iPhonu vydrží 7 dní, pak ji z Xcode stačí znovu spustit.

## Příkazy

| Příkaz | Co dělá |
|---|---|
| `npm start` | vývojový server na `localhost:5173` + otevře Chrome (USB kabel) |
| `npm run build` | sestaví appku do `dist/` (webová část + nativní most pro telefon) |
| `npm run preview` | spustí sestavenou `dist/` na `localhost:4173` |
| `npm run sync` | build + zkopíruje appku do Android i iOS projektu |
| `npm run apk` | build + sestaví `CykloComp.apk` (Android SDK / Android Studio) |
| `npm run android` | build + otevře Android Studio |
| `npm run ios` | build + otevře Xcode |

## Jak je to uvnitř

- **Žádný duplicitní kód.** Vite servíruje přímo složku [`webapp/`](../webapp/) –
  stejný kód běží na GitHub Pages, v Mac aplikaci i tady.
- **Telefon = [Capacitor](https://capacitorjs.com).** `npm run build` zkopíruje `webapp/`
  do `dist/` a přidá `js/native.js` (sestavený z [`native/`](native/)):
  - [`native/bluetooth.js`](native/bluetooth.js) – most z Web Bluetooth API na nativní
    Bluetooth (`@capacitor-community/bluetooth-le`), takže `webapp/js/ble.js` funguje
    beze změny i na iPhonu;
  - [`native/index.js`](native/index.js) – ukládání GPX/JSON přes sdílení systému,
    nezhasínání displeje při jízdě, barva stavového řádku podle tématu.
- **Oprávnění:** Android `BLUETOOTH_SCAN` (bez polohy) + `BLUETOOTH_CONNECT`, na Androidu 11
  a starším poloha (systém ji pro Bluetooth vyžaduje); iPhone `NSBluetoothAlwaysUsageDescription`.
- `android/` a `ios/` jsou nativní projekty (generované `npx cap add`, upravené
  `AndroidManifest.xml` a `Info.plist`). Ikony a úvodní obrazovka jsou v [`assets/`](assets/)
  (přegenerování: `npx @capacitor/assets generate`).
- GitHub Actions ([`mobile-app.yml`](../.github/workflows/mobile-app.yml)) při každé změně
  sestaví APK, vyzkouší ho v Android emulátoru a sestaví i spustí iPhone verzi v simulátoru.
