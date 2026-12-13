# Zapojení na nepájivém poli (breadboard)

Zapojení pro tvoje současné díly: **ESP32-C3-Zero**, displej **ST7789 2,0″ bez pinu BLK**,
**GPS** (ATGM336H / NEO-6M), **3 tlačítka**, Li-Po **103450** a nabíječka **TP4056 USB-C**.
Ve firmwaru nech výchozí `#define BOARD_PROFILE BOARD_BREADBOARD`.

Stejný obrázek je i v aplikaci CykloComp v záložce **Zapojení**. Když najedeš myší na
řádek tabulky, zvýrazní se příslušný drátek.

![Zapojení na nepájivém poli](img/zapojeni-breadboard.png)

## Piny ESP32-C3-Zero v kostce

Modul je otočený **USB-C nahoru**, popisky pinů jsou na spodní straně modulu.

```
                       ┌──[USB-C]──┐
   TP4056 OUT+ ─|>|─  5V   ●       ●  GP21 ──► RX GPS
       (1N5819)      GND   ●       ●  GP20 ◄── TX GPS
                     3V3   ●       ●  GP19
       (baterie)     GP0   ●       ●  GP18
   displej RES ◄──   GP1   ●       ●  GP10 ──  tlačítko PAUZA
   displej DC  ◄──   GP2   ●       ●  GP9  ──  tlačítko START (= BOOT)
   displej CS  ◄──   GP3   ●       ●  GP8  ──  tlačítko MODE
   displej SCL ◄──   GP4   ●       ●  GP7
                     GP5   ●       ●  GP6  ──► displej SDA
                       └───────────┘
```

## Tabulka

### Displej ST7789 2,0″ (7 pinů, bez BLK)

| Displej | ESP32-C3-Zero | Poznámka |
|---|---|---|
| GND | **GND** | lišta − |
| VCC | **3V3** | lišta +, **ne 5 V** |
| SCL | **GP4** | SPI hodiny |
| SDA | **GP6** | SPI data (MOSI) |
| RES | **GP1** | reset displeje |
| DC | **GP2** | data / příkaz |
| CS | **GP3** | výběr čipu |

Bez pinu BLK svítí podsvícení pořád. Jas a vypínání umí až CykloPCB, nebo displej s BLK.

### GPS (ATGM336H / NEO-6M)

| GPS | ESP32-C3-Zero | Poznámka |
|---|---|---|
| VCC | **3V3** | lišta + |
| GND | **GND** | lišta − |
| TX | **GP20** | GPS posílá, ESP přijímá (RX) |
| RX | **GP21** | ESP posílá (TX), GPS přijímá |

TX a RX se **kříží**: TX z GPS jde na RX v ESP a naopak. Rychlost je 9600 Bd.

### Tlačítka (druhý vývod vždy na GND, rezistory netřeba – ESP má vnitřní pull-up)

| Tlačítko | ESP32-C3-Zero | Krátce / dlouze |
|---|---|---|
| MODE | **GP8** | další obrazovka / vypnout |
| START | **GP9** | start-stop jízdy / vynulovat trip |
| PAUZA | **GP10** | pauza nebo zpět / přepnout téma |

### Napájení

| Odkud | Kam | Poznámka |
|---|---|---|
| Li-Po + / − | TP4056 **B+ / B−** | baterie musí mít ochranu (PCM) |
| TP4056 **OUT+** | dioda **1N5819** → ESP **5V** | anoda k OUT+, proužek (katoda) k 5V |
| TP4056 **OUT−** | **GND** | lišta − |
| ESP **3V3 / GND** | lišta **+ / −** | napájí displej a GPS |

**Volitelně – měření baterie:** OUT+ → 100 kΩ → **GP0** → 100 kΩ → GND, plus 100 nF z GP0 na
GND. Ve firmwaru v profilu `BOARD_BREADBOARD` přepiš `#define BAT_ADC_PIN -1` na `0`.
Aplikace pak ukazuje procenta baterie a pozná nabíjení.

## Pozor na

- **Dioda 1N5819 je nutná.** Bez ní by po zapojení USB do ESP (nahrávání, aplikace na Macu)
  šlo 5 V přímo do baterie.
- **START = GP9 = tlačítko BOOT.** Když ho držíš při zapnutí, ESP se nespustí normálně a čeká
  na nahrání programu. Stačí pustit a stisknout reset (nebo vypnout a zapnout).
- **PAUZA = GP10** je zároveň datový pin barevné LED na modulu. Při stisku LED blikne, je to v pořádku.
- Všechny **GND** spoj dohromady (modrá lišta), displej a GPS napájej z **3V3**.
- Dupont kabely na nepájivém poli rády povolí. Když displej zůstane bílý nebo GPS mlčí,
  zkontroluj nejdřív je.

## Ověření s aplikací na Macu / PC

1. V Arduino IDE nahraj firmware s **USB CDC On Boot: Enabled** (jinak po USB nic nepřijde).
2. Zapoj ESP kabelem do Macu a v aplikaci CykloComp klikni na **USB kabel**.
3. Záložka **Konzole**: každou sekundu musí přijít řádek telemetrie a `STATUS:` po příkazu `INFO`.
   Bez GPS signálu napiš `SIM:1` – na displeji i v aplikaci se rozjede simulovaná jízda.
4. Tlačítka: MODE přepíná obrazovky na displeji, START začne jízdu (v aplikaci se objeví „ZÁZNAM“).
