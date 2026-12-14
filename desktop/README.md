# CykloComp pro Mac

Samostatná aplikace pro **macOS** (jde sestavit i pro Windows a Linux). Je to stejná
aplikace jako webová (`webapp/`), jen ve vlastním okně s ikonou v Docku. Hlavně se umí
**připojit k CykloCompu zapojenému USB kabelem do Macu**, a také přes Bluetooth.

![Mac aplikace – jízda](../docs/img/mac-jizda.jpg)

![Mac aplikace – mapa a plánování trasy](../docs/img/mac-mapa.jpg)

## Co umí

- **Připojení kabelem** (USB-C do ESP32-C3-Zero). Port najde sama (ESP32 má USB ID 0x303A)
  a příště se připojí hned po zapojení kabelu. Po vytažení kabelu, resetu nebo uspání
  CykloCompu se připojí znovu sama.
- **Bluetooth** – stejně jako appka v telefonu.
- **Jízda:** budík rychlosti jako na displeji, 9 hodnot, start / pauza / stop a vedle
  **živá mapa** s polohou, projetou stopou a naplánovanou trasou.
- **Mapa:** plánování trasy klikáním (BRouter – trekking/gravel, silnice, bezpečně,
  nejkratší), hledání míst, výškový profil, import GPX. **Odeslat** pošle trasu i okolní
  ulice do CykloCompu.
- **Historie:** jízdy se po připojení samy stáhnou z CykloCompu, mají detail s mapou
  a export GPX (Strava).
- **Profil, Nastavení** – téma displeje, jas, autopauza, dlaždice, odometr, simulace GPS…
- **Zapojení** – piny pro nepájivé pole s obrázkem a konektory CykloPCB.
- **Konzole** – jako Serial Monitor v Arduino IDE: výpis z CykloCompu a psaní příkazů.
- Témata Noc / Retro (Game Boy) / Den. Zkratky: ⌘1–⌘7 přepínají záložky, v mapě ⌘Z = zpět
  a Esc = hotovo.

## Jak ji dostat na Mac

### 1. Stáhnout hotovou aplikaci (doporučeno)

Aplikaci sestavuje GitHub na skutečném Macu po každé změně (workflow `Mac aplikace`).

1. Na GitHubu otevři repozitář → záložka **Actions** → vlevo **Mac aplikace** → nejnovější
   běh se zelenou fajfkou.
2. Dole v **Artifacts** stáhni **CykloComp-mac** (musíš být přihlášený na GitHubu).
3. Rozbal zip. Jsou v něm dva soubory, vyber podle Macu ( → *O tomto Macu*):
   - **Čip Apple M1 / M2 / M3 / M4** → `CykloComp-…-mac-arm64.dmg`
   - **Procesor Intel** → `CykloComp-…-mac-x64.dmg`
4. Otevři `.dmg` a přetáhni **CykloComp** do složky **Aplikace**.

**První spuštění:** aplikace není podepsaná placeným Apple certifikátem, takže macOS při
prvním otevření řekne, že ji nemůže ověřit. Udělej jednou:

- Klikni na **Hotovo** → otevři **Nastavení systému → Soukromí a zabezpečení** → dole
  u „CykloComp byla zablokována“ klikni na **Přesto otevřít** → potvrď heslem.
- Nebo v Terminálu: `xattr -dr com.apple.quarantine /Applications/CykloComp.app`

Pak už se spouští normálně. Na dotaz **„CykloComp chce používat Bluetooth“** klikni na Povolit.

### 2. Sestavit si ji sám

Potřebuješ [Node.js](https://nodejs.org) 20 nebo novější:

```bash
cd desktop
npm install
npm start            # spustí aplikaci rovnou ze zdrojáků (rychlé zkoušení)
npm run dist:mac     # → dist/CykloComp-1.0.1-mac-arm64.dmg a …-x64.dmg
```

### 3. Bez instalace – v Chrome

Webová appka v **Chrome nebo Edge** na Macu umí USB i Bluetooth taky. Safari ani Firefox
to neumí. Spusť ji lokálně (`cd webapp && python3 -m http.server 8000` → <http://localhost:8000>)
a v Chrome klikni v adresním řádku na ikonu **Instalovat** (monitor se šipkou) – appka se
objeví v Docku jako samostatná aplikace.

## Připojení kabelem – když to nejde

| Problém | Řešení |
|---|---|
| Aplikace nenajde CykloComp | Kabel musí být **datový** – čistě nabíjecí kabely nemají datové vodiče. Zapoj ho do USB-C na **ESP32-C3-Zero**, ne do nabíjecího modulu. |
| „Port je obsazený“ | Zavři **Serial Monitor** v Arduino IDE (nebo `screen`, `usb_console.py`). Port může mít otevřený jen jeden program. |
| Arduino IDE nemůže nahrát firmware (*port busy / could not open port*) | Port drží aplikace. **Před nahráním firmwaru dej v aplikaci Odpojit** (nebo ji zavři); po nahrání se znovu připojíš tlačítkem USB nebo jen vytažením a zastrčením kabelu. |
| Připojí se, ale nic nechodí | Ve firmwaru musí být **USB CDC On Boot: Enabled** (Arduino IDE → Tools). Zkontroluj v záložce **Konzole**. |
| Po restartu CykloCompu se odpojí | To je normální (ESP se restartuje) – aplikace se za pár sekund připojí znovu sama. Když jsi předtím dal Odpojit, stačí vytáhnout a zastrčit kabel nebo kliknout na USB. |
| „Část trasy se po USB ztratila“ | Aplikace trasu poslala dvakrát a pokaždé jí něco chybělo. Zkus to znovu, případně jiný kabel nebo port. Potvrzování přijaté trasy umí firmware **2.0.1** a novější – nahraj si ho. |
| Hub / redukce | Zkus zapojit přímo do Macu. |

## Jak to funguje uvnitř

- `main.js` – okno aplikace ([Electron](https://www.electronjs.org)). Webová část se načítá
  z `webapp/` přes vlastní protokol `app://` (offline, bez serveru). Řeší výběr USB portu
  (Web Serial) a Bluetooth zařízení (Web Bluetooth), menu a okno ve stylu macOS
  (semafory v postranním panelu).
- `preload.js` – webové části řekne, že běží jako aplikace na Macu.
- `scripts/adhoc-sign.js` – „ad-hoc“ podpis. Bez něj Mac s čipem Apple aplikaci vůbec
  nespustí. Na podpis není potřeba Apple Developer účet.
- `build/icon.svg` → `icon.png` – ikona aplikace.
- Komunikace s CykloCompem je stejný textový protokol jako přes Bluetooth (viz hlavní README):
  firmware posílá telemetrii (JSON 1× za sekundu), `STATUS:{…}` a odpovědi `BULK:{…}`.
