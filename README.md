# Sestante

[![Licenza: GPL v3](https://img.shields.io/badge/licenza-GPLv3-blue.svg)](LICENSE)
![Node 24 o più recente](https://img.shields.io/badge/node-24-339933?logo=node.js&logoColor=white)
![three.js](https://img.shields.io/badge/three.js-r188-black?logo=three.js)
![WebGL2](https://img.shields.io/badge/WebGL-2-990000?logo=webgl&logoColor=white)
![Test](https://img.shields.io/badge/test-200-success)

Scegli un riquadro di Terra. Sestante ne legge la ripresa satellitare, la ricostruisce in 3D e ti ci fa camminare dentro in prima persona, con la borsa di strumenti di un ricercatore sul campo e un registro che si scrive da solo.

Non è un visore di mappe: è un banco di lavoro. Ogni altezza dichiara da dove viene, ogni volume ha il suo intervallo d'errore, e dove uno strumento non può rispondere lo dice.

> **In English.** Sestante turns any box of satellite imagery into a walkable 3D world and a field research bench: dated shots, building heights from parallax and shadows across several captures with no laser involved, heights checked against NASA's GEDI laser, national LiDAR, least-cost ancient routes, volume measurement, photo geolocation from the skyline, and hypothesis files with exportable reports. It runs locally on Node and three.js, works without API keys, and states the error of what it measures. The interface and documentation are in Italian.

![Il Colosseo ricostruito dalla sua ripresa e dalla mappa, visto dal drone](docs/screenshots/colosseo.jpg)

## Indice

- [Schermate](#schermate)
- [Requisiti](#requisiti)
- [Installazione](#installazione)
- [Avvio a richiesta sul proprio PC](#avvio-a-richiesta-sul-proprio-pc)
- [Servizio di sistema su Debian](#servizio-di-sistema-su-debian)
- [Chiavi personali](#chiavi-personali)
- [Il percorso](#il-percorso)
- [La ricerca sul campo](#la-ricerca-sul-campo)
- [Comandi sul campo](#comandi-sul-campo)
- [Come si ricostruisce il mondo](#come-si-ricostruisce-il-mondo)
- [Collaudi su valori noti](#collaudi-su-valori-noti)
- [Struttura e sviluppo](#struttura)
- [Limiti noti](#limiti-noti)
- [Fonti e licenze](#fonti-e-licenze)

## Schermate

| | |
| --- | --- |
| ![Il campo](docs/screenshots/campo.jpg) **Il campo.** Il quadrante: bussola col sole e la luna, mappa che gira con lo sguardo, scheda dell'oggetto inquadrato con la fonte della sua altezza. | ![In strada](docs/screenshots/strada.jpg) **In strada.** Parigi verso sera: corsie e strisce sulla carreggiata, alberi, foschia verso il sole. |
| ![Strumenti in mano](docs/screenshots/strumenti.jpg) **Strumenti in mano.** Lione: la bussola avvicinata agli occhi con Z. Il quadrante è quello antiorario del geologo, e la punta rossa legge l'azimut magnetico. | ![Misure nel mondo](docs/screenshots/misure.jpg) **Misure nel mondo.** Il telemetro: il punto fissato, il lato fino al mirino, la quota dell'edificio col colore della sua fonte. |
| ![Tetti](docs/screenshots/tetti.jpg) **Dal drone.** Lione: tetti col colore della ripresa, finestre in rilievo, tegole vicino all'occhio. | ![Notte](docs/screenshots/notte.jpg) **Di notte.** Parigi: lampioni, finestre accese, stelle e luna alla loro posizione. |
| ![Atlante](docs/screenshots/atlante.jpg) **Atlante.** Un luogo, un punto in qualunque formato o un link di mappa diventano il riquadro. | ![Studio](docs/screenshots/studio.jpg) **Studio.** La lastra con i metadati veri dello scatto e tutte le riprese distinte di quel punto. |
| ![Alter-ego](docs/screenshots/alterego.jpg) **Alter-ego.** Lione: due copie del tuo corpo in misure reali, come metro per la scala di ciò che hai davanti. | ![Volumetro](docs/screenshots/volumetro.jpg) **Volumetro.** La piramide di Cheope: 2,42 milioni di m³ con il loro intervallo, contro 2,45 geometrici. |
| ![LiDAR](docs/screenshots/lidar.jpg) **LiDAR nazionale.** Stonehenge nel rilievo locale: il fossato e i tumuli che sulla foto si vedono appena. | ![Vie antiche](docs/screenshots/vie.jpg) **Vie antiche.** Il Gran San Bernardo: due vie di minor fatica e il corridoio delle alternative. |
| ![Indagine](docs/screenshots/indagine.jpg) **Indagine.** "Cosa c'è di strano qui?": luoghi da visitare da indizi indipendenti, con le fonti saltate. | ![Fascicolo](docs/screenshots/fascicolo.jpg) **Fascicolo.** Prove a favore, contro e neutre di un'ipotesi, con rapporto esportabile. |
| ![Viaggio nel tempo](docs/screenshots/viaggio.jpg) **Viaggio nel tempo.** Un cursore fra gli scatti dal 2011 al 2025, con la camera in orbita, esportabile in video. | ![Laser](docs/screenshots/laser.jpg) **Laser GEDI.** Quanto sbaglia ogni fonte di altezza, misurato da un laser sulla Stazione Spaziale. |
| ![Ombre e parallasse](docs/screenshots/parallasse.jpg) **Ombre e parallasse.** Lione dal drone: le altezze di prima, quelle trovate confrontando le riprese, quelle del laser. | ![La scheda](docs/screenshots/parallasse-scheda.jpg) **Da dove viene la misura.** Parigi: ogni ripresa con la sua inclinazione, il suo sole e il suo parere sulla scala. Due sono cucite, e hanno una riga per parte. |
| ![Archivio](docs/screenshots/archivio.jpg) **Archivio.** Ogni indagine, con i suoi studi, ricerca nel testo, cestino ed esportazione. | ![Banco di prova](docs/screenshots/banco.jpg) **Banco di prova.** Zurigo: ombre, chiome e altezze lette dalla ripresa, confrontate col LiDAR nazionale fonte per fonte. |

Immagini di sfondo nelle schermate: Esri, Maxar, Earthstar Geographics e la comunità degli utenti GIS, tramite Esri World Imagery e Wayback. Dati degli edifici © OpenStreetMap contributors. Rilievo laser di Stonehenge: Environment Agency, Open Government Licence.

## Requisiti

- **Node 24** o più recente. Il server usa `node:sqlite` e il TypeScript nativo di Node, senza passaggi di compilazione. Test e server girano sia su Node 24 sia su Node 26; il collaudo completo nel motore è stato fatto su Node 26.
- **Un browser con WebGL2** e l'accelerazione grafica attiva: Firefox o Chromium. La grafica gira tutta nel browser, quindi il server non ha bisogno di una GPU.
- **La rete**, per tessere e dati. Ciò che è già stato visto resta in cache.
- Circa 800 MB per il progetto con le sue dipendenze, o 500 senza le librerie CUDA (vedi [Installazione](#installazione)), più la cache, che cresce con i luoghi visitati.

Sviluppato e provato su Debian 13 con una RTX 3060, in Chromium con Vulkan e in Firefox ESR 153. In Firefox, col motore WebGPU, sono stati provati la camminata, gli strumenti in mano, le misure nel mondo e le fotografie; non ogni pannello.

## Installazione

```bash
git clone https://github.com/Indr1d-C0ld/Sestante.git
cd Sestante
npm ci
npm run build
npm start
```

Poi apri http://localhost:4173. Su Linux a 64 bit `npm ci` scarica da NuGet anche 285 MB di librerie CUDA per `onnxruntime-node`, che Sestante non usa: la rete di segmentazione gira su WebGPU o sul processore. Per evitarle:

```bash
ONNXRUNTIME_NODE_INSTALL=skip npm ci
```

L'installazione da zero, con la cache di npm vuota e senza quelle librerie, è stata provata il 23 dicembre 2026 su Node 26: 97 pacchetti, poi test, build e avvio con entrambi i motori. Quella prova non registrò se il motore WebGPU disegnasse davvero con WebGPU: nello stesso Chromium senza finestra, ricontrollato poche ore dopo, la tela WebGPU restava vuota e il motore ripiegava su WebGL2, quindi va considerata fatta così. Con WebGPU vero, in Firefox ESR 153, sono state aperte a parte la 2.6.2, a Manchester e a Lione, e la 2.7.0, a Utrecht, Amsterdam e Tolosa: lì le riprese sono state anche allineate a terra dai pulsanti. La 2.8.0 è stata aperta a Tolosa e a Lione, dove ha proposto da sola l'allineamento.

Senza chiavi funziona già tutto ciò che usa fonti libere: la sezione [Chiavi personali](#chiavi-personali) dice cosa si aggiunge con quelle gratuite.

| Comando | Cosa fa |
| --- | --- |
| `npm start` | Server di produzione sulla porta 4173, con la build in `dist/` |
| `npm run dev` | Sviluppo con Vite e ricarica a caldo (usa anche la porta successiva) |
| `npm test` | I 229 test, su scene sintetiche di cui si conosce la verità |
| `npm run typecheck` | Controllo dei tipi |

Variabili d'ambiente: `PORT` per la porta, `SESTANTE_DATA` per la cartella dei dati (predefinita `data/` nel progetto). Il server ascolta solo su `127.0.0.1`.

### Motore WebGPU

Il campo ha due motori. La scelta predefinita è **Automatico**: il motore WebGPU dove il browser offre WebGPU su una scheda grafica vera, il motore WebGL2 altrove. Si cambia in **Regola → Motore grafico → Renderer**, e vale dal prossimo ingresso nel campo; per una sola visita basta aggiungere `&motore=webgpu` o `&motore=webgl2` all'indirizzo. Chi sceglie WebGPU in un browser che non lo offre ottiene lo stesso motore disegnato tramite WebGL2, e la scheda del motore dice quale dei due sta lavorando e perché. La scelta automatica invece, dove WebGPU manca, è solo in software o non riesce a mostrare ciò che disegna, usa direttamente il motore WebGL2, che è la strada più provata. Chi aveva già salvato le impostazioni prima di questa versione ha salvato anche WebGL2, e lo tiene finché non sceglie altro.

- **Firefox:** WebGPU è spento per impostazione predefinita. Si accende in `about:config` con `dom.webgpu.enabled` a `true`; così Firefox ESR 153 su Linux disegna il motore sulla scheda grafica (provato su una RTX 3060 col driver NVIDIA). Un limite: Firefox può tenere occupata la memoria dei mondi già chiusi. Nelle prove, con WebGPU acceso, dopo due o tre mondi aperti di fila nella stessa scheda capitava che non ne restasse abbastanza, anche con la scheda grafica quasi libera. Dalla 2.8.0 Sestante restituisce ciò che può quando lasci la pagina, e se la memoria manca lo dice e offre di riaprire con il motore WebGL2; per liberarla del tutto si riavvia Firefox.
- **Chromium:** va avviato con `--enable-unsafe-webgpu --enable-features=Vulkan,WebGPU`.

**Due modi di restare al buio**, trovati provando gli strumenti:

- **La tela vuota.** Chromium 156 su Linux con una scheda NVIDIA a volte disegna giusto in memoria e mostra una tela vuota, senza alcun errore: succede anche con una pagina di prova che colora un quadrato. Prima di aprire il campo, Sestante ora dipinge una piccola tela e la rilegge. Se è vuota passa a WebGL2, e in **Regola** scrive il perché.
- **La scheda tolta.** Quando la memoria della scheda finisce, il browser toglie il dispositivo alla pagina e il mondo diventa nero. Ora compare un avviso con il pulsante per riaprire il campo. Una spedizione su Lione occupa circa 440 MB di memoria video, e cambiare strumento non la fa crescere.

**Cosa disegna.** Il motore WebGPU è quello su cui si concentra la grafica:

- **Cielo.** Diffusione atmosferica fisica, nuvole volumetriche fra 1.500 e 2.900 m, stelle, luna e chiarore notturno. Lo stesso cielo illumina la scena e si riflette in vetri, acqua e pozzanghere.
- **Facciate in rilievo.** Finestre incassate nel muro con spallette, davanzali, telai e stanze dietro il vetro, persiane, ringhiere, portoni, negozi al piano terra, cornici marcapiano; poi facciate continue in vetro, capannoni grecati e pietra ad archi profondi. Il rilievo è calcolato nello shader, senza triangoli in più. Ogni lato di un edificio contiene un numero intero di campate.
- **Suolo e strade.** Dieci fondi da vicino, scelti dai dati di OpenStreetMap: asfalto, lastre, terra, prato, cubetti di pietra, ciottoli, cemento, ghiaia, masselli, legno (vedi [Pavimentazioni](#pavimentazioni)); corsie, strisce pedonali e marciapiedi entro circa 110 m.
- **Vegetazione.** Chiome fatte di rami con foglie che ondeggiano, e chiome lontane con la stessa sagoma di quelle vicine.
- **Luce e immagine.** Ombre a cascata, occlusione ambientale (GTAO), foschia che si scalda verso il sole, raggi di luce, antialiasing temporale, nitidezza, bagliore, adattamento dell'occhio. In **Regola** si scelgono la curva tonale (AgX, ACES, neutra) e la resa: naturale, vivida, cinema o analitica.
- **Tempo e ricerca.** Pioggia, pozzanghere, neve, ombre delle nuvole; colori della provenienza, foto proiettata, allagamento, falso colore.

**Cosa è inventato.** Dal satellite una facciata non si vede. Finestre, persiane, balconi, negozi, portoni, tegole, disegno delle chiome e grana del suolo sono invenzioni plausibili, uguali a ogni visita ma non osservate. Lo sono anche corsie, strisce e marciapiedi, a meno che i tag di OSM non li dichiarino. Restano fuori dalle misure, e la vista della provenienza (nel laboratorio) copre facciate e tegole con il colore della fonte dell'altezza. Il tipo di fondo stradale viene invece dalla mappa, dove lo dice: il disegno delle pietre resta inventato. Lastre e marciapiedi presunti compaiono solo dove la densità di edifici è quella di un abitato.

**Errori trovati rifacendo la grafica**, corretti in entrambi i motori dove riguardavano entrambi:

- I triangoli di tutti i muri erano orientati al contrario: la facciata vicina veniva scartata e si vedeva l'interno di quella opposta. Ora un test controlla l'orientamento di muri e tetti.
- Il primo fotogramma poteva avere una durata negativa: all'ingresso compariva un lampo e l'orologio tornava indietro.
- Erba e foglie viste da dietro erano illuminate da sotto.
- Una spiaggia disabitata riceveva lastre e asfalto, perché il suo grigio sembrava pavimentato.
- Dalla versione 2.5.0 il motore WebGPU era il predefinito, ma non aveva antialiasing, stelle, luna e luce dei lampioni a terra, e ignorava curva tonale, saturazione, vignettatura e grana. La documentazione non lo diceva. Dalla 2.6.0 ci sono.

**Differenze che restano dal motore WebGL2.** Quel motore conserva le facciate piatte e non ha corsie, tegole, raggi e rese. Nel motore WebGPU le gocce di pioggia cadono tutte alla stessa velocità, mentre nell'altro ognuna ha la sua: in TSL ogni fattore per goccia le spingeva fuori dalla scatola, e la causa non è stata trovata.

**Prestazioni.** Tempo medio per aggiornare e disegnare un fotogramma, su una RTX 3060 a 1920×1080, con la qualità Bilanciata e senza risoluzione dinamica. Fra parentesi, la prova più veloce e la più lenta:

| Luogo | Motore WebGPU | Motore WebGL2 | Coppie di prove |
| --- | --- | --- | --- |
| Lione, 701 edifici | 7,6 ms (6,8–8,6) | 3,7 ms (3,6–4,1) | 8 |
| Parigi, 728 edifici | 7,7 ms (7,2–8,5) | 3,2 ms (2,9–3,5) | 8 |
| Roma, 291 edifici | 8,1 ms (7,1–9,4) | 3,3 ms (2,9–3,9) | 4 |

Il motore WebGPU costa da 2 a 2,5 volte l'altro, che disegna molto meno. Entrambi stanno sotto i 16,7 ms che servono per 60 fotogrammi al secondo; se il fotogramma si allunga, la risoluzione dinamica lo accorcia.

La misura è del 24 dicembre 2026. I motori lavorano a turno sulla stessa vista, 400 fotogrammi di fila ciascuno, e il tempo totale si divide per il loro numero. Valgono solo le coppie in cui il processore è rimasto occupato al massimo al 55%: a Roma sono quattro invece di otto, perché la macchina serviva anche ad altro. Il numero non comprende i pannelli né la consegna dell'immagine alla finestra, che non è stata misurata.

Due serie precedenti sono state scartate. Tenevano la tela visibile in un Chromium senza finestra, che ricopia ogni immagine dalla scheda grafica al processore: col motore WebGL2 circa un fotogramma su otto durava 11 ms in più, mentre l'altro non pagava nulla, perché lì la sua tela resta vuota. Con la tela nascosta quei fotogrammi lenti spariscono. Prima ancora, i valori pubblicati per Roma (12,4 ms contro 7,7) erano stati presi mentre la macchina compilava altro.

Le voci più care del motore WebGPU sono l'occlusione ambientale (circa 2,4 ms prima di dimezzarne i campioni) e le nuvole (0,8 ms). Queste due sono letture a macchina carica, quindi limiti superiori: sotto carico pieno la scena di Roma è arrivata a 60 ms.

Per contenere il costo, la cascata d'ombra vicina si ridisegna a ogni fotogramma, la seconda ogni due e la terza ogni quattro; gli edifici sono un unico blocco; nuvole, raggi e bagliore non vengono eseguiti quando la loro impostazione è a zero.

### Segmentazione con rete neurale, facoltativa

Sestante può far leggere la ripresa anche a FLAIR-INC, una rete dell'IGN francese che distingue edifici, asfalto, terra, acqua, conifere, latifoglie, arbusti ed erba. Senza, tutto funziona con le regole proprie. Servono due cose:

1. `onnxruntime-node`, che `npm ci` installa come dipendenza facoltativa (circa 570 MB, 285 dei quali di librerie CUDA che qui non servono). Usa la scheda grafica tramite WebGPU, se c'è, altrimenti il processore: circa 1 s per ripresa su una RTX 3060, 5 s sul processore.
2. Il modello in `data/models/flair-rgb15.onnx` (98 MB): `npm run modello` lo scarica dalla release [modello-flair-rgb15-v1](https://github.com/Indr1d-C0ld/Sestante/releases/tag/modello-flair-rgb15-v1) e ne verifica l'impronta. È il file dell'IGN convertito da PyTorch a ONNX, con i pesi invariati. Chi preferisce convertirlo da sé trova i comandi in [tools/flair-to-onnx.py](tools/flair-to-onnx.py): servono Python e PyTorch per il solo processore (circa 1 GB, fuori dal progetto), e il file dell'IGN viene aperto in modo che legga solo numeri, senza eseguire codice.

```bash
npm run modello
```

`GET /api/landcover/status` dice se il modello è pronto e, se no, perché. La prima nota di ogni indagine dice se la rete è stata usata.

## Avvio a richiesta sul proprio PC

Per chi usa Sestante ogni tanto, su un computer con scrivania Linux e `systemd`: il servizio resta spento, si accende da un collegamento e si spegne dalla pagina. Non serve `sudo`. Dopo `npm ci && npm run build`:

```bash
bash deploy/a-richiesta/installa.sh
```

- **Accendere.** L'icona **Sestante** sulla scrivania o nel menu avvia il servizio, aspetta che risponda e apre il browser. Se è già acceso, apre solo la pagina.
- **Spegnere.** Il pulsante **Spegni Sestante** sta in fondo alla colonna dell'Atlante e, sul campo, in fondo a **Impostazioni**. Chiede conferma, avvisa se ci sono scarichi in corso, salva l'indagine aperta e chiude il server. Chiudere la sola scheda non lo spegne.
- **Quanto occupa.** Il server da solo circa 110 MB di memoria, 170 dopo aver aperto un luogo, e nessun processore quando non lavora. Il peso vero sta nella scheda del browser, e finisce chiudendola.
- **Aggiornare.** `git pull && npm ci && npm run build`, a servizio spento. L'installazione si ripete solo se si sposta la cartella, o per cambiare porta: `bash deploy/a-richiesta/installa.sh 8080`.

Il pulsante compare solo con questa installazione (`SESTANTE_A_RICHIESTA=1`), e la richiesta di spegnimento è accettata solo dalla pagina di Sestante su `localhost`. Provato su Debian 13 con Xfce. Per toglierlo:

```bash
systemctl --user stop sestante; rm ~/.config/systemd/user/sestante.service ~/.local/share/applications/sestante.desktop "$(xdg-user-dir DESKTOP)/Sestante.desktop"
```

## Servizio di sistema su Debian

Queste istruzioni installano Sestante come servizio `systemd` con un utente dedicato: codice in `/opt/sestante`, dati in `/var/lib/sestante`, chiavi in `/etc/sestante`. L'unità è in [`deploy/sestante.service`](deploy/sestante.service).

**Attenzione: Sestante non ha autenticazione.** Chiunque raggiunga la porta può leggere, modificare e cestinare le indagini. Per questo ascolta solo su `127.0.0.1`: non esporla in rete così com'è, e leggi [Accesso da un altro computer](#accesso-da-un-altro-computer).

### 1. Node

Il pacchetto `nodejs` di Debian è in genere troppo vecchio (controlla con `apt-cache policy nodejs`). Il pacchetto ufficiale si installa così in `/usr/local`, dove l'unità si aspetta di trovarlo:

```bash
sudo apt install git curl xz-utils ca-certificates
```

```bash
NODE_TAR=$(curl -fsSL https://nodejs.org/dist/latest-v26.x/ | grep -o 'node-v26[0-9.]*-linux-x64.tar.xz' | head -1)
```

```bash
curl -fsSLO "https://nodejs.org/dist/latest-v26.x/$NODE_TAR"
```

```bash
sudo tar -xJf "$NODE_TAR" -C /usr/local --strip-components=1 --exclude=CHANGELOG.md --exclude=LICENSE --exclude=README.md
```

```bash
node --version
```

Su ARM a 64 bit sostituisci `linux-x64` con `linux-arm64`.

### 2. Utente e codice

L'utente del servizio non ha shell né permessi sul codice: il codice appartiene a te e lui lo legge soltanto.

```bash
sudo useradd --system --home-dir /var/lib/sestante --shell /usr/sbin/nologin sestante
```

```bash
sudo install -d -o "$USER" -g "$USER" /opt/sestante
```

```bash
git clone https://github.com/Indr1d-C0ld/Sestante.git /opt/sestante
```

```bash
cd /opt/sestante && npm ci && npm run build && npm prune --omit=dev
```

### 3. Chiavi, facoltative

Il file è leggibile solo da root e dal servizio. Lascia vuote le chiavi che non hai.

```bash
sudo install -d -m 750 -o root -g sestante /etc/sestante
```

```bash
sudo install -m 640 -o root -g sestante /opt/sestante/.env.example /etc/sestante/sestante.env
```

```bash
sudoedit /etc/sestante/sestante.env
```

### 4. Il servizio

```bash
sudo install -m 644 /opt/sestante/deploy/sestante.service /etc/systemd/system/sestante.service
```

```bash
sudo systemctl daemon-reload
```

```bash
sudo systemctl enable --now sestante
```

Per controllare che risponda e leggere i messaggi:

```bash
systemctl status sestante
```

```bash
curl -sI http://127.0.0.1:4173 | head -1
```

```bash
journalctl -u sestante -f
```

La cartella `/var/lib/sestante` la crea `systemd` al primo avvio, con il proprietario giusto.

### Cambiare la porta o le opzioni

```bash
sudo systemctl edit sestante
```

Nel file che si apre:

```ini
[Service]
Environment=PORT=8080
```

Poi `sudo systemctl restart sestante`. L'unità è irrigidita: `ProtectSystem=strict`, `ProtectHome`, nessuna capability, scrittura solo nella cartella di stato. `MemoryDenyWriteExecute` resta spento perché il JIT di Node e WebAssembly ne hanno bisogno. Per misurarne l'esposizione: `systemd-analyze security sestante`.

### Aggiornare

```bash
cd /opt/sestante && git pull && npm ci && npm run build && npm prune --omit=dev
```

```bash
sudo systemctl restart sestante
```

### Accesso da un altro computer

La strada più semplice e sicura è un tunnel SSH, lanciato dal computer con il browser. Poi apri http://localhost:4173 come se fosse locale:

```bash
ssh -N -L 4173:127.0.0.1:4173 utente@server
```

Per un accesso stabile serve un proxy inverso con HTTPS e password. Questo esempio per nginx è solo un punto di partenza, e non è stato provato con Sestante:

```nginx
server {
    listen 443 ssl;
    server_name sestante.esempio.it;
    ssl_certificate     /etc/letsencrypt/live/sestante.esempio.it/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/sestante.esempio.it/privkey.pem;

    auth_basic           "Sestante";
    auth_basic_user_file /etc/nginx/sestante.htpasswd;

    # Fotografie e pacchetti delle indagini passano da qui, e alcuni dati impiegano minuti.
    client_max_body_size 500m;
    proxy_read_timeout   600s;

    location / {
        proxy_pass http://127.0.0.1:4173;
        proxy_set_header Host $host;
    }
}
```

Le chiavi restano comunque sul server, ma ogni visitatore autenticato le usa e consuma le tue quote.

### Salvataggi e disinstallazione

In `/var/lib/sestante` conta `expeditions/`, con indagini, foto e video, e `cestino/`, dove finisce ciò che cestini dall'Archivio finché non lo svuoti a mano. La cartella `cache/` si può cancellare a servizio fermo e si ricostruisce da sola, ma dati come i ritagli GEDI richiedono minuti per tornare.

```bash
sudo tar -czf sestante-indagini.tar.gz -C /var/lib/sestante expeditions cestino
```

Per togliere il servizio, lasciando i dati:

```bash
sudo systemctl disable --now sestante
```

```bash
sudo rm /etc/systemd/system/sestante.service
```

## Chiavi personali

Sestante funziona anche senza chiavi. Con queste, tutte gratuite, ha qualcosa in più. Copia [`.env.example`](.env.example) in `.env` nella cartella del progetto, oppure in `/etc/sestante/sestante.env` col servizio di sistema:

```ini
COPERNICUS_CLIENT_ID=...       # Sentinel-1 e 2 su misura, serie NDVI, firma spettrale
COPERNICUS_CLIENT_SECRET=...
NASA_FIRMS_MAP_KEY=...         # fuochi attivi e archivio dal 2000
OPENWEATHER_API_KEY=...        # seconda stazione, aria, previsioni, carte meteo
NASA_EARTHDATA_TOKEN=...       # laser GEDI e rilievo NASADEM: scade dopo 60 giorni
```

Le legge solo il server: non arrivano mai al browser, non finiscono nei salvataggi e vengono cancellate dai messaggi di errore. Lo stato di ciascuna è in Laboratorio → Servizi.

## Il percorso

1. **Atlante.** Cerca un luogo, scrivi un punto o incolla un link di una mappa, carica un KML di Google Earth. Trascina il riquadro. Rotella, doppio clic e tasti + e − agiscono sulla mappa anche sopra al riquadro, e quando il riquadro riempie la vista il trascinamento muove la mappa. Un punto diventa il centro esatto della ripresa, segnato anche nello Studio e sul campo con un picchetto. Vengono riconosciuti da soli: gradi decimali anche con la virgola, gradi e primi, gradi primi e secondi in ogni grafia, emisferi N S E O W anche prima dei numeri, formato compatto `415324N 0122932E`, UTM, MGRS, Plus Code, Geohash, Maidenhead, GeoJSON, WKT, KML, `geo:` e i link di Google Maps, OpenStreetMap, Bing, Apple Maps, Yandex, HERE e Wikipedia. La scheda dice che formato ha letto e quanto è preciso il dato: `41.89, 12.49` vale ±557 m. Il limite reale resta la ripresa: la sua accuratezza è nei metadati, e il satellite riprende di sbieco, quindi la cima di un edificio alto appare spostata rispetto alla sua base.
2. **Studio.** Zoom e pan sulla lastra, ritaglio, metadati veri dello scatto (data, sensore, risoluzione, accuratezza), tutte le riprese distinte di quel punto, confronto a tenda, alternato o per differenze, filtri da fotointerprete.
3. **Campo.** Cammini. Il tempo è reale 1:1 e il meteo è quello attuale di default; tutto si cambia dalle impostazioni.

## La ricerca sul campo

**Strumenti in mano.** Ogni strumento è un modello tenuto da una mano vera nelle misure e nella presa, con guanti senza dita, unghie, tendini e il polsino della camicia; ha il suo quadrante o il suo display: bussola, altimetro, barometro, orologio e astrolabio hanno lancette vere, gli altri uno schermo con gli stessi numeri della scheda. **Z** lo porta agli occhi per leggerlo, e la scheda allora si toglie di mezzo; binocolo, monocolo, sestante e fotocamera restano all'occhio. Lo strumento segue lo sguardo con un po' di ritardo, oscilla col passo e di notte si legge da solo.

**Come sono fatti il corpo e gli oggetti.** Nessun modello è scaricato: tutto nasce dal codice.

![Otto strumenti tenuti in mano, ripresi nel gioco](docs/screenshots/mani.jpg)

- **Corpo, mani e abiti sono scolpiti.** Ossa, polpastrelli, stoffa e cuoio sono descritti come volumi continui che si fondono fra loro (campi di distanza), poi coperti da una pelle di triangoli con pieghe, cuciture e ombre delle fessure già dipinte. Uno scheletro di undici ossa piega camicia, pantaloni e spallacci quando cammini, corri, salti o ti accovacci.
- **La testa ha le misure di una testa.** Mento-sommità, larghezza e lunghezza del cranio, zigomi e distanza fra le pupille sono quelli di un adulto medio, e un test li controlla al millimetro. Palpebre, narici, labbra e orecchie sono scolpite a parte, con un passo di un millimetro e mezzo. I capelli sono circa 760 ciocche pettinate una per una, sempre le stesse a ogni visita; sopracciglia e ciglia sono fatte allo stesso modo.
- **Gli abiti cadono dove tirano.** Le pieghe partono da ascelle, gomiti, vita, cavallo e ginocchia. Gli spallacci passano sulla spalla, scendono sul petto e tornano allo zaino con una fettuccia; in tasca c'è la borraccia, sull'altro lato la corda, al collo un fazzoletto.
- **Ogni presa ha la sua mano.** Sono ventiquattro: attorno a un apparecchio, sul bordo di un tablet, chiusa su un'asta, sopra la canna di un binocolo, sull'impugnatura del sestante. Sui quadranti il pollice corre lungo la ghiera, per non coprire la cifra da leggere; sugli apparecchi si stacca dal tasto e lo preme.
- **Gli strumenti sono torniti e fresati.** Casse smussate, ghiere zigrinate, viti, guarnizioni, lenti trattate, cordini, cinturino cucito. Le grane di pelle, cuoio, stoffa, gomma, legno e metallo spazzolato sono calcolate, con un passo in metri.
- **Il calcolo sta fuori dal gioco.** Una mano richiede uno o due secondi di processore e un corpo sei o sette, divisi fra più thread mentre ti guardi attorno. La prima volta che prendi uno strumento può comparire con un istante di ritardo. Cambiare spalle o corporatura scolpisce un corpo nuovo quando lasci il cursore; colori e statura cambiano subito.

**Misure nel mondo.** Il punto mirato si vede appoggiato alla superficie. Dell'edificio in vista compaiono il contorno a terra e la quota, nel colore della fonte della sua altezza: blu se mappata o misurata, arancio se letta dalla ripresa, verde se presunta. Telemetro, rotella, stazione e sezione lasciano i punti fissati con la lunghezza di ogni lato e tratteggiano quello fino al mirino; **Canc** toglie l'ultimo. Con l'alter-ego la quota porta una tacca ogni tua altezza. Fotografie e pose lunghe escono senza mano, mirino e quote; i punti che hai fissato restano, perché fanno parte del rilievo. In **Regola** si spengono sia lo strumento in mano sia le misure.

**Il telemetro fra due punti.** Dopo la prima misura dà anche distanza, dislivello e pendenza dal punto fissato a quello mirato. Rifacendolo è venuto fuori un errore: il dislivello partiva da un occhio sempre a 1,68 m. Era sbagliato con un'altra statura, da accovacciati (circa 0,7 m) e dal drone (1,68 m). Ora parte dall'altezza vera dell'occhio. Le misure registrate da quelle posizioni prima della correzione vanno rifatte.

**Il corpo.** Visto da fuori (X) piega ginocchia e gomiti, si accovaccia per gradi e assorbe l'atterraggio. Le gambe andavano alla metà della cadenza vera: ora ogni appoggio coincide col rumore del passo e con la lunghezza del passo dichiarata.

**Strati della Terra (G).** Immagini Sentinel-2 per data, in colore vero e negli indici NDVI, NDWI, NBR e BSI, radar Sentinel-1, mosaici Landsat dal 1983 al 2000, luci notturne. Tutto si stende sul suolo e sulla carta. Ci sono anche la fenologia del riquadro, le anomalie della vegetazione per cercare segni nelle colture, i fuochi NASA FIRMS, due stazioni meteo a confronto, l'aria, le previsioni e le carte storiche georiferite con punti di controllo, che riportano l'errore in metri.

**Fonti del luogo (P).** Foto Panoramax e Wikimedia Commons scattate nel riquadro, dalla più vicina, e voci di Wikipedia. Puoi metterti dove fu presa una foto, sovrapporla alla vista o proiettarla sul mondo.

**Laboratorio (R).**

| Scheda | Cosa fa |
| --- | --- |
| Ombre e parallasse | Altezze di tutti gli edifici confrontando da quattro a dieci riprese satellitari, senza laser: quanto si spostano i tetti da una all'altra dà le proporzioni, le ombre danno i metri. Trova anche l'inclinazione di ogni ripresa, le foto pubblicate due volte, quelle cucite da più fotografie e le date sbagliate. Vedi [Ombre e parallasse](#ombre-e-parallasse) |
| Riprese allineate a terra | La mappa resta ferma e ogni ripresa si legge dove il suo suolo combacia con lei; i tetti leggono la foto più in là, secondo l'inclinazione. Se la ripresa è cucita da più fotografie, ognuna ha il suo posto, la sua data e la sua inclinazione. Dal confronto fra le riprese, che parte da solo la prima volta che apri un luogo, o dal laser dove c'è. Vedi [Il suolo al suo posto](#il-suolo-al-suo-posto) |
| Riprese | Legge tutti gli scatti insieme: altezze da più soli con margine d'errore, edifici datati fra due riprese, disaccordi fra mappa e ombre |
| Laser | Impronte GEDI sul riquadro, ritagliate da NASA: misura quanto sbaglia ogni fonte di altezza e può fissare quelle non mappate |
| Rilievo | Differenza fra NASADEM (2000) e Copernicus (circa 2011–2015): cosa è cresciuto o scomparso a grana di 30 m |
| Indagine | "Cosa c'è di strano qui?": luoghi da visitare da indizi indipendenti |
| Studi | Inquadrature salvate con ora, meteo, scatto e strato |
| Vie antiche | Percorsi di minor fatica, corridoi, visibilità fra siti |
| Foto | Dove è stata scattata una foto, dall'orizzonte e dalle ombre |
| LiDAR | Rilievi laser nazionali aperti: suolo, tracce, altezze, e il banco di prova che dà un voto alla ricostruzione |
| Volumi | Cubatura del riquadro per fonte, strutture più voluminose, masse tracciate sul terreno, verifica degli intervalli col laser |
| Ipotesi | Banco delle ombre: disegna un volume, calcola la sua ombra in ogni ripresa e la confronta con il terreno intorno |
| Sezione | Profilo di suolo e costruito lungo un tracciato |
| Visibilità | Che cosa si vede da qui, con rilievo, edifici, curvatura e rifrazione |
| Cielo | Solstizi, equinozi e lunistizi in ogni epoca, con l'orizzonte reale, e confronto con l'asse di un edificio |
| Acqua | Una lastra d'acqua a una quota scelta, con area e volume |
| Origine | Colora il mondo secondo la provenienza delle altezze: mappata, letta dalle ombre, presunta |
| Esporta | Modello GLB per Blender e altri motori, GeoJSON per QGIS, DXF per il CAD, CSV |
| Servizi | Stato delle chiavi e cosa c'è negli archivi NASA sul riquadro |

**Quanto ci si può fidare delle altezze.** GEDI è un laser sulla Stazione Spaziale e non guarda né foto né mappe, quindi è un controllo indipendente. A Prati, a Roma, in un riquadro di 1,2 km con 755 impronte, di cui 248 di buona qualità:

| Fonte dell'altezza | Impronte | Errore medio | Errore tipico |
| --- | --- | --- | --- |
| Ombre di più riprese | 42 | −0,7 m | 2,9 m |
| Ombra di una sola ripresa (lettura precedente) | 21 | −2,6 m | 5,0 m |
| Piani scritti nella mappa × 3,2 m, prima che vi si aggiungessero tetto e basamento | 10 | −4,5 m | 5,2 m |

I gruppi di edifici non sono identici e il campione è piccolo: sono ordini di grandezza, non una statistica. Questi numeri vengono dalla lettura precedente del laser, la cima meno il terreno del mondo, che in città stava più bassa del vero (vedi sotto) e non sono stati rimisurati.

**Il laser e il suolo delle città.** Confrontato col rilievo aereo in sette riquadri, il terreno di Sestante sotto gli edifici sta sopra la strada: 12 m a Lione, 10 m a Parigi, 5 m a Zurigo e ad Anversa. Il modello del terreno nelle città è in parte una superficie, e gli isolati lo sollevano. La cima vista da GEDI era giusta, entro 1-2,5 m da quella del rilievo, ma riportata a quel suolo dava edifici troppo bassi: 5,7 m in meno su 62 edifici. Ora l'altezza di un edificio è quella relativa del laser stesso (rh98, il ritorno più alto sopra il suolo che il laser vede nel disco): 1,6 m in meno, con un errore tipico di 3,3 m.

**La quota del terreno.** Rispetto ai rilievi laser, nelle undici città di prova la forma del terreno è buona: sotto gli isolati sta quanto sotto le strade, entro mezzo metro, e l'errore di forma tipico è di 1-1,7 m. A essere sbagliato è il livello di tutto il riquadro: 12,5 m a Lione, 8 a Parigi, 7 a Rotterdam, 5 ad Amsterdam, Zurigo e Anversa, zero a Londra e Manchester. La scena non lo mostra, perché tutto si sposta insieme; lo mostrano le quote che si leggono, cioè altimetro, sezioni, picchetti e allagamento. GEDI dà le quote sull'ellissoide, e per confrontarle con la mappa serve il geoide, cioè quanto il livello del mare sta sopra l'ellissoide. Il server scarica una volta il modello EGM96 della NGA (2,7 MB, di pubblico dominio, servito dal progetto PROJ) e lo usa come riferimento. Prima si usava la quota SRTM allegata alle impronte, che era sbagliata di 0,6-7 m. Il suolo visto dal laser, su tutte le impronte buone fuori dalle chiome, dice allora di quanto il terreno sta sopra quello vero:

| Luogo | Impronte | Stima dal laser | Contro il rilievo aereo |
| --- | --- | --- | --- |
| Parigi | 76 | 8,3 m | 8,2 m |
| Londra | 101 | −0,5 m, nel rumore | 0,0 m |
| Zurigo | 44 | 4,3 m | 5,2 m |
| Anversa, centro | 55 | 7,1 m | 5,3 m |
| Anversa, sud-est | 81 | 4,4 m | 3,3 m |
| Lione, Presqu'île | 29 | 12,7 m | 12,5 m |
| Lione, riva sinistra | 39 | 4,7 m | 5,5 m |

Ad Anversa il rilievo è riferito al livello belga (TAW), che sta circa 2 m sotto quello medio del mare: rispetto al geoide la stima torna. Nel pannello Laser il pulsante **Correggi le quote del terreno e ricarica** abbassa il terreno di quanto stimato, se lo scarto supera sia 1 m sia la dispersione delle impronte. La correzione è salvata nella spedizione e applicata al caricamento, prima di costruire il mondo, quindi edifici, alberi e acqua poggiano sulle quote nuove. Il terreno lontano scende della stessa misura fino a 2 km e sempre meno fino a 6. A Lione la differenza fra terreno e suolo del rilievo, sulle strade, passa da 12,8 a 0,1 m. Col terreno del rilievo laser la correzione non serve e non si applica.

**Oltre i 51,6°: ICESat-2.** GEDI non arriva più a nord di 51,6° di latitudine, quindi non copre Amsterdam, Rotterdam e Manchester. ICESat-2, l'altro laser della NASA, è su un'orbita polare e copre tutto il globo: il suo prodotto ATL08 dà la quota del suolo ogni 100 m lungo la traccia, e Harmony lo ritaglia sul riquadro come fa con GEDI. Nel pannello Laser c'è la sezione **Il suolo di ICESat-2**. Su un riquadro di 600 m le tracce sono poche, da 20 a 38 tratti, e a Lione non ce n'è nessuna. Il suolo che vedono sta però entro 0,6 m da quello del rilievo aereo. Si tengono i tratti con almeno 10 fotoni sul suolo e un'incertezza sotto i 5 m. Il filtro della missione per nuvole e neve è stato provato e scartato: a Rotterdam toglieva tutti i tratti, che invece stavano entro 0,1 m dal rilievo.

| Luogo | Tratti buoni | Stima | Contro il rilievo aereo |
| --- | --- | --- | --- |
| Amsterdam | 27 | 4,9 m | 5,1 m |
| Rotterdam | 20 | 6,6 m | 7,5 m |
| Parigi | 10 | 8,1 m | 8,2 m |
| Londra | 27 | 0,4 m, nel rumore | 0,0 m |
| Manchester, centro | 18 | 0,1 m, nel rumore | −0,1 m |
| Manchester, sud | 37 | 0,4 m, nel rumore | 0,0 m |

Ad Amsterdam, dopo la correzione, la differenza fra terreno e rilievo sulle strade passa da 5,1 a 0,2 m.

**La taratura del riquadro.** Le impronte che cadono su un edificio solo sono poche, da 4 a 22 per riquadro, ma quelle su area costruita sono da 25 a 96. Su ciascuna il laser vede la cosa più alta del disco, e la si confronta con l'edificio più alto che il mondo vi mette. Il rapporto mediano dice se le altezze stimate del riquadro sono basse o alte: si avvicina a 1 quando i dischi sono pochi, si fa fonte per fonte dove una fonte ha dischi suoi, e sotto il 5% non cambia nulla, perché è il rumore della misura. Il pulsante **Usa il laser per le altezze non mappate** applica prima questa correzione a tutte le altezze stimate, poi fissa quelle degli edifici colpiti; le altezze scritte sulla mappa restano. Contro il rilievo aereo, sugli edifici con altezza stimata che il laser non ha colpito:

| Luogo | Fattore | Prima: tendenza, errore tipico | Dopo |
| --- | --- | --- | --- |
| Parigi | 0,97, non applicato | −0,2, 1,9 m | uguale |
| Londra | 1,01, non applicato | +0,4, 2,5 m | uguale |
| Zurigo | 1,07 | −1,1, 2,4 m | +0,4, 2,1 m |
| Anversa, centro | 1,38 | −4,9, 5,3 m | +0,6, 5,4 m |
| Anversa, sud-est | 1,18 | −3,4, 4,3 m | −1,5, 3,3 m |
| Lione, Presqu'île | 1,24 | −5,8, 6,1 m | −0,2, 2,6 m |
| Lione, riva sinistra | 1,02, non applicato | −0,4, 4,2 m | uguale |
| Tutti, 4.300 edifici | | −2,3, 3,9 m | −0,2, 3,1 m |

Ad Anversa centro sparisce la tendenza ma l'errore tipico cresce di poco: lì le fonti sbagliano in misura diversa (le stime per tipo edilizio di 10 m, quelle per quartiere di 2), e un fattore solo non le segue tutte. Con le altezze corrette, i tetti a falde smettono di peggiorare le cose: a Lione la superficie dei tetti passa da 6,57 a 4,91 m dal rilievo, e le mansarde della mappa battono il tetto piatto (3,94 contro 4,59 m); a Zurigo da 2,78 a 2,38 m, col tetto presunto ora meglio del piatto (2,28 contro 3,31). I pesi sono stati scelti su questi stessi riquadri: è una misura in campione. GEDI non copre oltre 51,6° di latitudine, quindi né Amsterdam, né Rotterdam, né Manchester. Il laser ha i suoi limiti: il disco è di 25 m, e la cima può venire da un vicino. Sul solo riquadro del Colosseo le impronte buone su edifici sono appena 10. Ogni riquadro calcola la propria tabella nel Laboratorio. Anche gli edifici possono cambiare fra la data del laser e quella della lastra.

**Gli alberi.** L'altezza letta per ogni singola chioma, con o senza ombra, risulta quasi slegata da quella del laser: correlazione fra −0,06 e +0,09 nei tre luoghi provati. Una foto dall'alto non basta. Il laser però dice quanto sono alti gli alberi di una zona, quindi la correzione porta ogni gruppo alla quota misurata e lascia a ciascun albero solo una variazione ridotta, che è aspetto e non misura. Viene scelta e verificata per ogni riquadro lasciando fuori intere orbite, e si propone solo se l'errore scende almeno del 10%:

| Luogo | Impronte | Letti dalla lastra | Con la correzione |
| --- | --- | --- | --- |
| Prati, quartiere denso | 58 | errore tipico 9,4 m, medio −5,2 m | 5,9 m, −0,1 m |
| Colosseo, area mista | 27 | 7,0 m, +3,6 m | 5,3 m, −0,8 m |
| Villa Borghese, parco | 184 | 4,8 m, −0,7 m | 3,9 m, −0,1 m |

Un fattore unico valido per ogni luogo è stato provato e scartato: peggiora su due luoghi su tre. Le altezze scritte sulla mappa non vengono toccate, e la scheda dell'albero mostra anche il valore letto dalla lastra.

**I volumi.** Il Volumetro nella borsa misura ciò che inquadri, e anche la scheda di ogni edificio (E) riporta il volume. Sono volumi esterni, sempre con un intervallo pensato per valere circa 8 volte su 10:

| Oggetto | Come | Limite |
| --- | --- | --- |
| Edificio | Pianta meno cortili, per altezza, più la forma del tetto. L'errore d'altezza è quello misurato col laser sul riquadro, o a Prati | Niente interni né interrati |
| Struttura a più parti | Ogni colonna conta solo la parte più alta, così le sovrapposizioni non pesano due volte | Come sopra |
| Massa sul terreno | F traccia il contorno. Copernicus meno il suolo ricostruito dal bordo, controllato su NASADEM | Celle da 30 m; conta tetti e chiome; il sepolto non si vede; il radar non segue le pareti ripide: Cheope risulta 0,7–1,5 milioni di m³ invece di 2,4, e il volumetro avvisa quando i modelli non concordano |
| Chioma | Forma presunta | Solo ordine di grandezza |

Collaudo su oggetti con un valore noto: Cheope da pianta e altezza 2,42 milioni di m³ (2,33–2,51) contro 2,45 geometrici, Monte Testaccio dal rilievo 458 600 m³ (225 700–523 600) contro circa 580 000 pubblicati, quindi sotto il vero e fuori dall'intervallo. Le altezze cadono dentro l'intervallo per 48 impronte laser su 54 (Prati 32 su 34, Borghese 10 su 11, Colosseo 6 su 9); a Prati il controllo è in parte circolare, perché gli errori vengono dalle stesse impronte.

**L'indagine.** Il Laboratorio, nella scheda Indagine, chiede "Cosa c'è di strano qui?": unisce scatti che cambiano, edifici comparsi, ombre senza edificio, disaccordi col laser, rilievo cambiato, vegetazione anomala e tracce nel LiDAR. Ne esce un elenco di luoghi da visitare, segnati nel mondo e sulla carta, con le fonti usate e quelle saltate. L'ordine dice da dove cominciare, non che lì ci sia qualcosa.

**Il fascicolo.** Ogni ipotesi raccoglie dagli strumenti le prove a favore, contro e neutre, più quelle aggiunte a mano. Il conto non diventa una probabilità, e il rapporto HTML autonomo riporta anche ciò che non si è potuto provare.

**Le vie antiche.** Dati due siti, calcola il percorso di minor fatica sul rilievo, a piedi con la funzione di Tobler o con un carico, con i fiumi da guadare o invalicabili. Mostra il corridoio delle alternative quasi equivalenti e chi vede chi fra i siti. Al collaudo sul Gran San Bernardo la via supera la cresta a 58 m dal valico a piedi e a 29 m col carro. Il rilievo è quello di oggi, e il risultato è un'ipotesi.

**Il viaggio nel tempo.** Dalla cronologia degli scatti, un cursore continuo fra le date, con la camera in orbita, ferma o attraverso gli studi salvati. Si esporta come video con data e scala. Solo il suolo viene dagli scatti.

**LiDAR nazionali.** Dove esistono e sono aperti: suolo ombreggiato, rilievo locale, altezze degli edifici e terreno del mondo a circa un metro.

| Rilievo | Paese | Risoluzione | Superficie con edifici |
| --- | --- | --- | --- |
| AHN | Paesi Bassi | 0,5 m | Sì |
| IGN LiDAR HD | Francia, dove già volato | 1 m | Sì |
| Environment Agency | Inghilterra | 1 m | Sì |
| swissALTI3D e swissSURFACE3D | Svizzera | 0,5 m | Sì |
| DHM Vlaanderen II | Fiandre | 1 m | Sì |
| DGM1 NRW | Renania Settentrionale-Vestfalia | 1 m | No |
| NMT GUGiK | Polonia | 1 m | No |
| USGS 3DEP | Stati Uniti | Fino a 1 m | No |

In Italia il portale nazionale permette di scaricare solo il modello a 20 m: l'1 m si può soltanto guardare.

**Dove è questa foto.** Carichi una foto con il profilo del paesaggio: la linea del cielo si legge da sola, si corregge a mano e si confronta da ogni punto dell'area con il rilievo, per obiettivi diversi. Le ombre di un oggetto verticale danno il Sole, e da lì l'ora o le date possibili. È una pista: su foto reali di Zermatt il punto migliore è caduto da 0,5 a 2,7 km dal vero, con esito sempre "ambiguo".

**L'alter-ego.** Un corpo con altezza, spalle e corporatura vere, che fissa occhi e falcata. L'altezza dichiarata va dalla suola degli scarponi alla sommità del cranio: il cappello ne sporge di quasi quattro centimetri. Volto, capelli, abiti e zaino sono inventati e servono solo a dare la scala; i colori di pelle, capelli, camicia e pantaloni si scelgono in **Regola**. Lo guardi da fuori con X, e lo strumento Alter-ego confronta tutto con te e ne lascia copie accanto agli oggetti.

**L'archivio.** Dalla pagina iniziale ritrovi ogni indagine con miniatura, ricerca nel testo, stato e cestino, e la esporti come pacchetto con le foto dentro. Una ripresa si salva dallo Studio senza scendere. Il tasto K salva uno studio: posizione, sguardo, ora, meteo, scatto e strato. Tutti tornano con un clic.

**Strumenti nuovi nella borsa.** Alter-ego, Volumetro, laser spaziale GEDI, stazione topografica con errore di chiusura, ipotesi di volume, sezione, spettroradiometro (sette bande reali di Sentinel-2), campionatore d'aria, allarme termico, astrolabio. La fotocamera aggiunge la **lunga posa** (bordi risolti e penombre vere) e lo **studio della luce**, un tracciamento di cammini su una copia semplificata del luogo: rimbalzi e ombre sono calcolati, ma facciate, erba e nuvole non ci sono.

## Comandi sul campo

| Tasto | Azione |
| --- | --- |
| WASD, Maiusc, Spazio, C | Cammina, corri, salta, accovacciati |
| Clic o F | Usa lo strumento in mano: la lettura va nel registro |
| Z | Porta lo strumento agli occhi per leggerlo, e lo riabbassa |
| Canc o Backspace | Toglie l'ultimo punto fissato dallo strumento in mano |
| Clic destro o Q | Ripone lo strumento e chiude la scheda; col drone in volo lo fa atterrare |
| Tab | Libera il cursore per i pulsanti senza fermarti: continui a camminare |
| E | Apre e chiude la scheda dell'oggetto inquadrato. V la annota. Allontanandoti si chiude da sola |
| 1–9 o rotella | Strumenti rapidi; lo stesso tasto li ripone. B apre tutta la borsa |
| J, M, T, O | Registro, carta, cronologia degli scatti, impostazioni |
| G, P, R | Strati della Terra, fonti del luogo, laboratorio |
| L, H, N | Torcia, nascondi il quadrante, vista nadirale del drone |
| X, K | Guardati da fuori, salva uno studio |
| Rotella | Ingrandimento di binocolo, monocolo e obiettivo |
| Esc | Chiude il pannello e torna a camminare; altrimenti mette in pausa |

## Come si ricostruisce il mondo

Ogni numero dichiara la sua fonte. La scheda di un edificio dice se l'altezza è mappata, dedotta dai piani, letta dall'ombra o solo tipica.

| Cosa | Da dove |
| --- | --- |
| Colore del suolo e dei tetti | La lastra stessa, con le ombre incise rimosse per lasciar posto a quelle vere. Dove gli edifici noti devono gettare ombra con quel sole, basta che il suolo sia scuro rispetto a quello al sole: così si riconoscono anche le ombre più larghe dei loro dintorni |
| Grana del suolo da vicino | Entro 70 m. Su strade, marciapiedi, sentieri e piazze il tipo di fondo viene da OpenStreetMap, o dalle vie vicine dove la mappa tace (vedi [Pavimentazioni](#pavimentazioni)); altrove la classe viene dalla lastra: lastre sul suolo duro, terra, fondo erboso. Il disegno di pietre e fughe è sempre inventato. Sotto i piedi il colore della lastra è ammorbidito, perché un pixel di 30 cm a un metro di distanza è una macchia. Il cursore "Dettaglio ravvicinato del suolo" a zero restituisce la lastra nuda |
| Facciate, tegole, corsie, marciapiedi | Inventati o presunti, e dichiarati tali. Il genere di facciata segue il tipo di edificio della mappa (vedi [Chiese, torri e monumenti](#chiese-torri-e-monumenti)), corsie e strisce il tipo di strada; aperture, negozi e balconi sono scelti in modo stabile per ogni edificio, senza guardare se lì c'è davvero un negozio. Vedi [Motore WebGPU](#motore-webgpu) |
| Oltre il riquadro | Una ripresa più larga e gli edifici di OpenStreetMap fino a 2,5 km dal centro, poi un mosaico grossolano di 24 km (vedi [La città attorno](#la-città-attorno)) |
| Rilievo | Terrarium (SRTM e altri), Copernicus GLO-30 o NASADEM, a scelta nelle impostazioni; lisciato di più dove è costruito, perché entrambi misurano anche i tetti |
| Edifici | OSM: sagome, cortili, parti, forme del tetto, materiali. Co-registrati sulla lastra |
| Sole dello scatto | Direzione delle ombre attorno agli edifici più data di acquisizione: ne esce l'istante dello scatto. Se almeno dieci edifici di altezza nota indicano un sole lontano più di 24° da quello della data, la data è messa in dubbio e vale il sole letto dagli edifici |
| Vegetazione e ombre su lastre con dominante | Il verde in eccesso di strade e tetti mappati è la dominante della lastra e viene tolto prima di classificare. Sull'asfalto mappato decide la sua soglia, se sole e ombra formano due popolazioni; altrimenti la lastra è segnalata come "a ombre deboli" |
| Altezze mancanti | Lunghezza dell'ombra × tangente del sole, tarata sugli edifici di altezza nota. Un'ombra fermata dal palazzo di fronte dà solo un'altezza minima, al massimo di 18 m, indicata come tale nella scheda dell'edificio e usata solo dove mancano vicini di altezza nota. Senza ombra leggibile decidono i vicini, secondo la pianta dell'edificio, quanto è addossato e se sta in un cortile (vedi [Edifici non misurati](#edifici-non-misurati)). Con tutte le riprese lette: mediana pesata fra più date, con margine d'errore. Con almeno quattro riprese satellitari, il confronto fra loro misura quasi tutti i tetti insieme (vedi [Ombre e parallasse](#ombre-e-parallasse)). Un'altezza scritta sulla mappa non viene mai sovrascritta; solo nelle chiese col contorno unico il laser può assegnarla alla torre e misurare la navata |
| Alberi, quali tenere | Una chioma sotto i 2 m di raggio è tenuta solo se la rete FLAIR vi vede un albero o se la mappa ne mette uno. Il rilievo laser ha mostrato che più della metà degli alberi letti dalla ripresa stava su prati, siepi od ombre, e due su tre di quelli piccoli: togliendoli gli alberi calano del 18–55% secondo il riquadro, la copertura delle chiome vere cambia di non più di tre punti, e la quota di alberi su qualcosa più alto di 3 m sale (Amsterdam dal 46 al 67%, Parigi dal 44 al 49%, Londra dal 49 al 52%, Zurigo dal 34 al 43%). Il banco di prova riporta questa quota |
| Alberi, altezza | Dove c'è un rilievo laser, il pulsante **Edifici e alberi dal laser** dà a ogni albero il punto più alto che il laser vede sotto la parte interna della sua chioma, lontano dagli edifici. Un albero letto dalla ripresa dove il laser non vede nulla sopra i 3 m viene tolto; gli alberi della mappa restano. Su sei riquadri ne sono stati tolti da 0 a 417, e l'altezza mediana è passata per esempio da 7,7 a 10,8 m a Zurigo. Senza rilievo l'altezza viene dalla carta mondiale delle chiome (vedi [Alberi](#alberi)); quella letta dalla ripresa, che ha correlazione da 0 a 0,4 col laser, resta scritta nella scheda per confronto. Il rilievo ha una data sua: un albero piantato o tagliato dopo non torna |
| Suolo sotto le chiome | Dall'alto si vede solo la chioma. Dove ora sta un albero 3D, il suolo sotto è ricostruito dai dintorni come le ombre tolte: prato, vialetto o asfalto, secondo ciò che lo circonda. La prima nota dell'indagine dice quanti metri quadrati sono ricostruiti; è un'ipotesi, non un'osservazione |
| Alberi | Chiome individuate sulla lastra e controllate sulla carta delle chiome, che dà anche l'altezza; colore dal pixel; alberi OSM con specie dove esistono. Con la rete FLAIR installata, le sue chiome si aggiungono a quelle delle regole, che vengono tolte dove la rete vede edifici o acqua e, sulle riprese in foglia, asfalto |
| Edifici non mappati | Tetto compatto con la propria ombra, solo se nessun edificio mappato spiega quell'ombra |
| Acqua | Poligoni OSM, isole escluse, più le aree grandi, lisce, piatte sul DEM e bluastre |
| Passato | Ogni scatto Wayback rilegge suolo, tetti, alberi e corpi dedotti. Dopo aver letto le riprese, gli edifici risultati assenti in quello scatto spariscono |

## Collaudi su valori noti

Ogni strumento è stato provato dove la risposta esiste già. I test automatici usano scene sintetiche di cui si conosce la verità; questi collaudi usano il mondo vero, e i risultati brutti restano scritti.

| Strumento | Caso | Risultato |
| --- | --- | --- |
| Altezze dalle ombre, più date | GEDI a Prati, Roma | Errore tipico 2,9 m, tendenza −0,7 m, su 42 impronte |
| Altezze dai piani OSM | GEDI a Prati, poi LiDAR a Parigi, Londra e Zurigo | A Prati 5,2 m, tendenza −4,5 m, su 10 impronte. Con tetto e basamento aggiunti: 3,5 m, tendenza −2,3 m, su 838 edifici di quattro città non usate per ricavare la correzione |
| Altezza di una singola chioma | GEDI, tre zone di Roma | Correlazione circa zero: una foto dall'alto non la dà. Corretta per gruppi: da 9,4 a 5,9 m a Prati, su orbite escluse |
| Altezza degli alberi dalla carta delle chiome | LiDAR in dodici città non usate per scegliere la regola | Errore tipico da 4,0 a 2,8 m; uno su dieci sbaglia ancora di oltre 7 m |
| Intervallo delle altezze | GEDI, tre zone di Roma | 48 impronte su 54 dentro l'intervallo |
| Altezze stimate, tarate col laser GEDI | LiDAR in sette riquadri di Parigi, Londra, Zurigo, Anversa e Lione | Errore tipico da 3,9 a 3,1 m, tendenza da −2,3 a −0,2 m, su 4.300 edifici; pesi scelti sugli stessi riquadri |
| Livello del terreno da ICESat-2 e geoide EGM96 | LiDAR in sei riquadri | Entro 0,9 m in tutti; il suolo di ICESat-2 entro 0,6 m da quello del rilievo |
| Livello del terreno da GEDI e geoide EGM96 | LiDAR in sette riquadri | Entro 1 m in cinque, 1,1 e 1,8 m ad Anversa dove il rilievo usa il livello belga; a Lione da 12,8 a 0,1 m sulle strade dopo la correzione |
| Altezza di un edificio letta da GEDI | LiDAR, 62 edifici in sette riquadri | Con rh98 tendenza −1,6 m, errore tipico 3,3 m; la lettura precedente, riportata al terreno del mondo, −5,7 m |
| Volume da pianta e altezza | Piramide di Cheope | 2,42 milioni di m³ (2,33–2,51) contro 2,45 geometrici |
| Massa dal rilievo | Monte Testaccio | 458 600 m³ (225 700–523 600) contro circa 580 000 pubblicati: sotto il vero e fuori dall'intervallo |
| Massa dal rilievo | Piramide di Cheope | Da 0,73 a 1,53 milioni di m³ contro 2,45: il radar non segue le pareti ripide, e lo strumento avvisa |
| Vie di minor fatica | Gran San Bernardo | La via supera la cresta a 58 m dal valico a piedi, a 29 m col carro. Gli estremi sono stati scelti ai due lati della cresta |
| Posizioni nei LiDAR | Cervino, Domtoren, Torre Eiffel, Salisbury, Berna, Bruges, Rysy, Langenberg | Vetta o torre entro circa 25 m dal riferimento. USGS 3DEP non verificato: il servizio era giù |
| Altezze dal LiDAR | Domtoren di Utrecht, guglia di Salisbury | 106,8 m su 112,3 e 100,3 m su 123: le guglie sottili risultano basse |
| Foto da localizzare | Foto simulate | Ritrovate con la direzione e l'obiettivo giusti |
| Foto da localizzare | Foto reali di Zermatt | Il punto migliore cade da 0,5 a 2,7 km dal vero in un'area di 3 km, oltre 7 km in due foto su tre su 20 km. Esito sempre "ambiguo": è una pista, non una localizzazione |
| Foto da localizzare | Interno del Colosseo | "Ambiguo" o "impossibile", come deve |

Le altre chiavi di lettura sono nel codice: `tests/` contiene le scene sintetiche, e ogni scheda del Laboratorio mostra su quante misure si regge ciò che dice.

### Pavimentazioni

OpenStreetMap scrive, su molte vie, di che cosa è fatto il fondo (`surface`). Il motore WebGPU ora lo disegna: cubetti a Roma, masselli a spina di pesce ad Amsterdam, ghiaia nei viali di un parco. Vale per carreggiate, marciapiedi, percorsi pedonali e piazze, e le pietre seguono la direzione della via.

![Tre fondi letti dalla mappa](docs/screenshots/pavimentazioni.jpg)

*Da sinistra: cubetti di pietra in una piazza di Roma, masselli ad Amsterdam, ciottoli in una via di Roma. Il tipo di fondo è scritto sulla mappa; la forma e la posizione di ogni pietra sono inventate.*

Guardando una strada da vicino, la scheda accanto al mirino dice il fondo e da dove viene: **scritto sulla mappa**, **dedotto dalle vie vicine**, **il più comune qui intorno**, **presunto dal tipo di via**. Anche il suono dei passi lo segue.

Dove la mappa tace si guarda, nell'ordine: un altro tratto con lo stesso nome, le vie che si toccano, il fondo più comune del riquadro (solo se scritto su almeno dieci vie, e su più di metà di quelle). La regola è stata provata nascondendo a turno il fondo di ogni via che lo dichiara, in 14.243 vie di riquadri europei:

| | Vie | La regola risponde | Giusta quando risponde | Un fondo fisso, sulle stesse vie |
| --- | --- | --- | --- | --- |
| Carreggiate | 4.116 | 4.059 | 90,2% | 74,7% (sempre asfalto) |
| Marciapiedi e percorsi | 10.127 | 9.665 | 77,3% | 30,6% (sempre lastre) |

La colonna centrale conta le risposte date da nome e vie vicine. Dove anche quelle tacciono, il fondo più comune del riquadro indovina poco più di una volta su due sui percorsi (247 su 462), e sulle carreggiate non fa meglio dell'asfalto (38 contro 35 su 57). Fra le vie che non dichiarano nulla, nome e vicine rispondono per 1.080 carreggiate su 2.052 e per 2.190 percorsi su 5.759: per le altre resta il fondo del riquadro, o quello tipico.

Il costo non si distingue dal rumore della misura: a 1920 × 1080, in due città, 23,4 e 19,2 ms per fotogramma prima, al massimo 23,3 e 19,9 dopo, su una macchina occupata anche da altri lavori.

Cosa resta fuori:
- **Il motore WebGL2** continua a scegliere fra asfalto, lastre, terra e prato secondo la lastra: le strade disegnate dalla mappa esistono solo nel motore WebGPU. La scheda accanto al mirino e i passi funzionano in entrambi.
- **«paved» senza altro**, metallo e gomma non dicono un disegno: valgono come se la mappa tacesse.
- **Il colore resta quello della ripresa.** Fanno eccezione le piazze pavimentate sotto le chiome o dove la lastra è verde: lì il suolo prende il tono della pietra, perché la foto mostra le foglie.

### Alberi

Una foto dall'alto mostra le chiome ma non quanto sono alte, e d'inverno non mostra nemmeno quelle spoglie. Dal 2026 esiste una [carta mondiale delle altezze delle chiome](https://registry.opendata.aws/dataforgood-fb-forestsv2/) a circa un metro per cella, fatta da Meta e dal World Resources Institute con una rete neurale su immagini del 2016–2020. All'apertura di un'indagine il programma ne legge solo le caselle del riquadro (6–16 secondi la prima volta, poi restano in cache) e la usa per tre cose:

1. **Altezza.** Ogni albero senza un'altezza scritta sulla mappa prende 4,8 m più 0,65 volte il valore più alto della carta sotto la sua chioma. La carta letta così com'è sbaglia: alza i bassi e abbassa gli alti. Dove non vede nulla, un albero della mappa riceve 6,5 m, la misura tipica di quelli che le sfuggono.
2. **Alberi falsi.** Una chioma letta dalla ripresa cade se la carta lì non vede niente sopra i 3 m. Gli alberi della mappa restano sempre.
3. **Alberi mancanti.** Dove la carta vede una chioma e la ripresa no, l'albero si aggiunge, ma solo se la ripresa è stata scattata da novembre a marzo (da maggio a settembre a sud dell'equatore): è allora che gli alberi spogli sfuggono. Mai su edifici o acqua.

La scheda dell'albero dice da dove vengono presenza e altezza, e conserva il valore letto dalla ripresa. L'opzione **Alberi dalla carta delle chiome**, nelle impostazioni, la spegne. Dove c'è un rilievo laser, il laser vale di più.

Formula e soglie sono state scelte su tredici città e poi giudicate col laser su dodici città mai guardate prima (Tolosa, Bordeaux, Strasburgo, Lilla, Grenoble, Utrecht, L'Aia, Gand, Birmingham, Sheffield, Ginevra, Basilea):

| Riquadro | Ripresa | Errore tipico, prima → dopo | Nove alberi su dieci entro | Copertura delle chiome vere | Alberi letti che stanno su qualcosa di alto |
| --- | --- | --- | --- | --- | --- |
| Tolosa | maggio 2025 | 3,4 → 2,5 m | 9,7 → 6,8 m | 58 → 59% | 45 → 85% |
| Bordeaux | settembre 2025 | 4,0 → 2,4 m | 10,5 → 6,8 m | 48 → 50% | 60 → 81% |
| Strasburgo | marzo 2026 | 4,4 → 3,6 m | 12,0 → 9,2 m | 34 → 37% | 41 → 41% |
| Lilla | maggio 2025 | 5,0 → 2,8 m | 11,1 → 6,2 m | 47 → 52% | 60 → 75% |
| Grenoble | giugno 2025 | 4,7 → 2,9 m | 10,8 → 8,1 m | 46 → 50% | 61 → 79% |
| Utrecht | gennaio 2025 | 3,5 → 2,5 m | 8,5 → 5,7 m | 26 → 42% | 73 → 84% |
| L'Aia | gennaio 2025 | 3,1 → 2,7 m | 6,2 → 6,3 m | 19 → 22% | 59 → 57% |
| Gand | novembre 2025 | 3,8 → 2,6 m | 10,7 → 5,8 m | 9 → 14% | 23 → 39% |
| Birmingham | maggio 2025 | 4,7 → 3,0 m | 11,0 → 6,9 m | 27 → 27% | 54 → 56% |
| Sheffield | agosto 2025 | 3,6 → 2,1 m | 9,1 → 5,1 m | 21 → 23% | 46 → 62% |
| Ginevra | giugno 2023 | 4,2 → 3,4 m | 11,1 → 9,6 m | 39 → 39% | 84 → 91% |
| Basilea | aprile 2024 | 3,4 → 3,4 m | 9,2 → 8,3 m | 58 → 58% | 85 → 88% |
| **Media** | | **4,0 → 2,8 m** | **10,0 → 7,1 m** | **36 → 39%** | **57 → 70%** |

L'errore è quello degli alberi veri senza altezza sulla mappa; la copertura è la parte in comune fra le chiome del programma e ciò che il laser vede sopra i 3 m lontano dagli edifici. La correlazione fra altezza letta e vera sale da 0,28 a 0,49.

Cosa non va, o non ha funzionato:
- **Gli alberi aggiunti sono spesso discutibili.** Il laser ne conferma l'86% a Utrecht, il 54% all'Aia, il 39% a Gand e il 35% a Strasburgo. La copertura migliora comunque in tutte e quattro.
- **In primavera non si aggiunge più.** La prima versione completava anche le riprese di aprile e ottobre. A Basilea, il 30 aprile, gli alberi erano già in foglia: di 525 aggiunti metà era falsa e la copertura scendeva dal 58 al 53%.
- **Ad Amsterdam le altezze peggiorano**, da 2,5 a 3,6 m. È l'unica fra le tredici città usate per scegliere la regola.
- **Salvare con la rete FLAIR gli alberi che la carta smentisce** non conviene: anche dove la rete ne vede uno, quelli veri sono solo il 37–49%.
- **Qualche albero vero si perde**: la quota di chiome vere ritrovate scende di pochi punti dove non si aggiunge nulla, per esempio dal 69 al 63% a Bordeaux.

### Tetti

Secondo il rilievo laser, sette edifici su dieci hanno un tetto con più di 1,5 m fra il colmo e la quota mediana: falde, mansarde, abbaini, parapetti. La mappa lo dice di rado, e nemmeno sempre bene: il 46% dei tetti segnati "piani" ha un dislivello. Prima, quasi ogni edificio era una scatola piatta all'altezza del colmo, quindi tutto il tetto stava alla quota del suo punto più alto. Ora:

- **la forma scritta nella mappa vale sempre**; mansarde e simili salgono ripide per 2,5 m e sono quasi piane in cima;
- **dove la mappa tace**, un edificio fra 8 m d'altezza e 1.000 m² di pianta riceve un tetto a padiglione presunto, alto un quarto della sua larghezza (fra 1,4 m e il 45% dell'altezza). È lo stesso tetto che già si dava alle tegole color terracotta;
- **sulle piante complesse il tetto sta sullo scheletro dei lati.** Ogni lato della pianta avanza verso l'interno alla stessa velocità; dove i lati si incontrano tracciano displuvi, compluvi e colmi, e ogni lato resta con la sua falda piana. Su una L, una T o attorno a una corte il tetto è fatto di piani, come quelli veri. Le mansarde salgono per 2,5 m dai lati e sono piane in cima. L'algoritmo è scritto nel progetto (`src/core/skeleton.ts`), segue il fronte evento per evento e controlla il risultato: le falde devono coprire l'area della pianta, altrimenti l'edificio tiene il tetto di prima, piatto se era presunto. Su circa 4.000 edifici di cinque città non è mai fallito, e costa da 50 a 110 ms per riquadro. Prima, un tetto che saliva con la distanza dal bordo più vicino era stato provato: era vicino al rilievo, ma si increspava come un telo, perché i suoi triangoli non seguivano displuvi e colmi;
- **la pendenza resta sotto i 39 gradi sulle piante complesse**, se la mappa non dà l'altezza del tetto: la larghezza presunta dall'area, su una L o attorno a una corte, è molto più grande di quella delle ali, e le falde venivano a 60 gradi;
- **la scheda dell'edificio dice da dove viene la forma:** mappa, colore della ripresa, dimensioni, oppure nessuna.

**Dove c'è un rilievo laser**, il pulsante **Edifici e alberi dal laser**, nella scheda LiDAR, dà agli edifici anche il tetto rilevato. La gronda è alla quota mediana del tetto; sopra, il tetto segue il rilievo, ricostruito come una superficie di triangoli su punti ogni 1,5 m dentro il sedime e lungo i suoi bordi. Vale per i tetti coerenti, con il colmo entro 5 m dalla mediana e la mediana almeno al 60% del colmo, e per quelli più ripidi ma continui, come una navata: a Parigi 329 edifici su 479. Altri 130 si dividono in parti, e i restanti stanno piani alla loro quota mediana, come spiegato più sotto. I limiti hanno due ragioni:
- **gronda bassa.** Con la gronda al 15° percentile i muri scendevano fino a cortili non mappati e corpi bassi dentro il sedime, e i tetti pendevano come tende;
- **sedimi misti.** Un sedime che contiene un corpo basso e uno alto, o una gru, diventava una roccia.

La scheda dell'edificio dice "come rilevata", oppure "troppo irregolare per una forma sola: disegnata piana, alla quota mediana del rilievo laser". I tetti rilevati non entrano nella misura qui sotto, perché confrontarli col rilievo da cui vengono non direbbe nulla.

I primi tetti rilevati, visti dal drone, sembravano rocce. Disegnati in rilievo ombreggiato senza la foto, mostravano la causa: i punti stavano su una griglia allineata a nord e a est, mentre colmi e rotture delle mansarde corrono lungo le facciate, e ogni colmo obliquo diventava un dente di sega. Ora la griglia segue la direzione principale dei lati del sedime (la media delle direzioni dei lati, pesata sulla lunghezza, a meno di un angolo retto), e il rilievo passa prima per una mediana su 3 × 3 celle che toglie camini, sfiati e rumore senza spostare falde e colmi. Su una zona di Parigi la distanza media dal rilievo resta 2,25 m e le piccole curvature calano di un quarto; a Lione da 2,61 a 2,62 m. Sono state provate anche una media su 5 × 5, che arrotondava i tetti come cuscini, e la ricostruzione per falde piane, regioni con la stessa pendenza sostituite dal loro piano, che non faceva meglio della mediana. La screziatura che resta è la foto: le ombre dei camini sono quelle che il satellite ha visto.

**I sedimi misti si dividono nelle parti che il laser vede.** Per la mappa un isolato con un fronte di sei piani, una bottega di un piano sul retro e un cortile è spesso un solo edificio; per il laser sono tre cose. Dentro un sedime il cui tetto non è coerente, o che contiene almeno 12 m² molto più bassi della gronda, le celle vicine stanno nella stessa parte quando la superficie fra l'una e l'altra cambia di 1,6 m al massimo, come lungo una falda, e in parti diverse dove salta, come a un muro. Le parti più piccole di 12 m², e quelle che stanno per più di tre quarti lungo il bordo, si uniscono alla vicina con cui confinano di più, così un camino o il muro del vicino non diventano un'ala. Le parti più basse di 2,5 m sono corti e passaggi e restano aperte. Ogni parte diventa un corpo con il proprio contorno, che sulle facciate è quello della mappa e solo fra una parte e l'altra viene dal rilievo, la propria altezza e il tetto rilevato se è coerente; altrimenti ha un tetto piatto alla sua quota mediana. Il colore resta quello dell'edificio, e la scheda dice che è una parte vista dal laser. Un sedime che darebbe una parte sola resta com'è, salvo che il laser vi veda una corte di almeno 12 m²: allora la corte si apre.

Il confronto qui sotto non è una validazione: le parti vengono dal rilievo stesso. Dice quanto il corpo ricostruito si avvicina a ciò che il laser ha visto, cella per cella su tutto il sedime e corti comprese, rispetto a un blocco unico al colmo o alla quota mediana (mediana fra i sedimi, in metri; riquadri di 600 m, dicembre 2026):

| Luogo | Sedimi divisi | Parti | Blocco al colmo | Blocco alla mediana | Parti |
| --- | --- | --- | --- | --- | --- |
| Amsterdam | 12 | 22 | 5,6 | 4,3 | 1,4 |
| Anversa | 172 | 419 | 5,5 | 3,5 | 1,3 |
| Bristol | 59 | 161 | 5,8 | 3,5 | 1,7 |
| Leeds | 71 | 276 | 7,5 | 3,9 | 1,6 |
| Lione | 79 | 213 | 5,6 | 3,6 | 1,3 |
| Londra | 106 | 227 | 5,7 | 4,0 | 1,7 |
| Manchester | 47 | 131 | 7,5 | 4,9 | 2,0 |
| Marsiglia | 109 | 239 | 6,3 | 4,1 | 1,2 |
| Nantes | 87 | 202 | 5,6 | 3,5 | 1,3 |
| Parigi | 130 | 368 | 5,6 | 3,6 | 1,3 |
| Rennes | 91 | 257 | 5,8 | 3,7 | 1,4 |
| Rotterdam | 74 | 163 | 7,2 | 5,0 | 0,8 |
| Zurigo | 36 | 78 | 5,2 | 3,5 | 1,2 |

**Il rilievo segue la mappa.** Quando la ripresa è inclinata e non è allineata a terra, il programma sposta gli edifici di qualche metro perché combacino con i tetti della foto. Fino alla 2.6.0 il laser si leggeva nel punto spostato: ogni sagoma prendeva una fetta di strada o di vicino. Nascevano così tetti sbilenchi, lame sottili, torrette, ed edifici interi spezzati in parti che non esistono. Dalla 2.6.1 il rilievo si sposta insieme alla mappa.

![Lione: scarto fra i tetti disegnati e il laser, prima e dopo](docs/screenshots/laser-posto.jpg)

*Lione, dall'alto. Colore: quanto il tetto disegnato si scosta dal laser. I bordi rossi e blu lungo i muri erano la lettura di lato. Il rosso che resta è in gran parte di corti che la mappa non segna e di edifici dal tetto irregolare, che in questa figura sono ancora un blocco all'altezza del colmo: la correzione è più sotto.*

La prova non dà per buona la mappa: si fa scorrere il rilievo sotto le sagome e si cerca dove le riempie meglio. In dieci città il punto migliore sta fra 0,2 e 1,9 m dalla posizione corretta, e fra 1,5 e 5,1 m da quella di prima. Il metro o due che restano sono scarti fra la mappa e il rilievo: da dove vengono, e quando si correggono, è spiegato [più sotto](#il-rilievo-inglese-e-la-mappa-fuori-posto).

| Luogo | Spostamento | Tetto disegnato contro il laser, prima | Dopo | Edifici sotto i 150 m², prima | Dopo | Sedimi divisi, prima | Dopo |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Bristol | 4,6 m | 2,10 m | 1,15 m | 2,04 m | 0,91 m | 47 | 32 |
| Lione | 3,2 m | 1,89 m | 1,13 m | 3,43 m | 1,33 m | 67 | 30 |
| Marsiglia | 2,7 m | 1,51 m | 0,98 m | 1,67 m | 1,00 m | 165 | 48 |
| Manchester | 2,4 m | 2,17 m | 1,75 m | 2,62 m | 1,68 m | 28 | 20 |
| Rotterdam | 2,1 m | 1,98 m | 1,35 m | 1,72 m | 0,86 m | 30 | 26 |
| Nantes | 2,1 m | 1,49 m | 1,17 m | 1,49 m | 1,09 m | 55 | 32 |
| Parigi | 1,8 m | 1,77 m | 1,39 m | 1,77 m | 1,14 m | 74 | 53 |
| Leeds | 1,8 m | 2,01 m | 1,42 m | 2,47 m | 1,23 m | 56 | 45 |
| Londra | 1,3 m | 2,08 m | 1,87 m | 1,94 m | 1,64 m | 57 | 66 |
| Rennes | 1,3 m | 1,46 m | 1,17 m | 1,36 m | 1,05 m | 56 | 39 |
| Amsterdam, Anversa, Zurigo | nessuno | 1,29, 1,39, 0,76 m | uguale | 1,12, 1,35, 0,67 m | uguale | 2, 81, 9 | uguale |

La tabella isola l'effetto dello spostamento, senza la correzione del paragrafo seguente. Lo scarto è la mediana, fra gli edifici, della distanza media fra tetto e laser. L'altezza del singolo edificio cambia poco nel caso tipico, da 0,1 a 0,4 m al colmo, ma molto nei casi peggiori: a Lione, sotto i 150 m² di pianta, la quota mediana del tetto cambia di oltre 5 m in un edificio su dieci. Le spedizioni salvate con le altezze del laser si correggono da sole alla riapertura, perché il rilievo viene riapplicato.

Cosa resta com'era con lo spostamento:
- **Gli alberi** si leggono dove li mostra la foto. Una chioma è più bassa di un tetto, quindi l'inclinazione la sposta di meno, e di quanto non si sa. Provando a spostarli, a Lione andava peggio e a Parigi appena meglio. Un albero accanto a un muro, però, non prende più l'altezza del muro.
- **Le tracce nel suolo nudo** (rilievo ombreggiato, rilievo locale, indagine) e il terreno del mondo restano alle coordinate vere: il suolo della foto è spostato di una quantità diversa dai tetti, che si conosce solo allineando la ripresa.
- **Il laser GEDI** ha impronte larghe 25 m, con una posizione incerta di una decina: tre metri non le cambiano.
- **Le misure contro il laser pubblicate qui prima di dicembre 2026** leggevano di lato dove la mappa era spostata. Rifatte in sette città, nei gruppi di almeno quaranta edifici lo scarto tipico delle altezze stimate cambia al massimo di 0,9 m, in meglio o in peggio, e la tendenza fino a 1,5 m; la sovrapposizione delle ombre di un decimo di punto. Quella delle chiome sale di 9 punti a Lione e cambia al massimo di 4 altrove, perché ora gli edifici si escludono sia dove sono sia dove la foto li mostra.

**Il muro del vicino non è il tetto.** Fra mappa e rilievo può restare un metro o due. In una casa bassa fra due palazzi basta perché lungo il bordo del sedime cada il muro accanto: poche celle altissime, che bastavano a fissare il colmo. In tredici città 1.111 edifici, in gran parte piccoli, restavano un blocco all'altezza del punto più alto, spesso quello del vicino: nelle otto città più colpite, da 5 a 9 m troppo in alto nel caso tipico. Ora, quando il tetto non torna:
- **si rilegge lontano dal bordo**, con le sole celle ad almeno 1,5 m dal contorno, o nella metà interna se l'edificio è stretto. Circa tre volte su quattro il tetto diventa coerente e si disegna come rilevato;
- **una striscia lungo il bordo non è un'ala:** nella divisione in parti si unisce a quella con cui confina;
- **un tetto ripido ma continuo si disegna**, se non più del 5% dei suoi passi supera 1,6 m per metro, cioè se dentro non ci sono muri;
- **un tetto che nessuna forma spiega sta piano alla sua quota mediana**, non a quella del suo angolo più alto. Una cupola o una guglia scritta nella mappa tiene la sua forma;
- **se dentro il sedime ci sono solo i muri dei vicini**, il laser lì non ha visto l'edificio: resta l'altezza di prima, con la sua fonte. Sono poche decine in tutto.

![Lione: un corpo basso fra due palazzi, prima e dopo](docs/screenshots/laser-muro.jpg)

*Lione, dal drone. Il corpo basso in primo piano, contornato in azzurro, stava a 14,6 m sotto un tetto a padiglione che non esiste; un altro spuntava dietro il palazzo ocra.*

| Luogo | Blocchi senza tetto rilevato, prima | Ora | Scarto medio dal laser, prima | Ora | Un edificio su dieci supera, prima | Ora |
| --- | --- | --- | --- | --- | --- | --- |
| Amsterdam | 9 | 6 | 1,96 m | 1,73 m | 4,33 m | 3,56 m |
| Anversa | 69 | 29 | 1,76 m | 1,66 m | 3,10 m | 2,89 m |
| Bristol | 45 | 20 | 1,92 m | 1,62 m | 4,23 m | 3,40 m |
| Leeds | 21 | 11 | 2,12 m | 2,00 m | 4,06 m | 3,78 m |
| Lione | 111 | 59 | 2,48 m | 1,86 m | 7,48 m | 4,11 m |
| Londra | 41 | 23 | 2,37 m | 2,20 m | 4,39 m | 3,99 m |
| Manchester | 37 | 11 | 2,66 m | 2,28 m | 6,31 m | 4,79 m |
| Marsiglia | 459 | 214 | 2,29 m | 1,49 m | 6,40 m | 3,40 m |
| Nantes | 130 | 80 | 1,80 m | 1,51 m | 3,88 m | 3,00 m |
| Parigi | 51 | 26 | 2,20 m | 1,89 m | 4,98 m | 3,57 m |
| Rennes | 80 | 17 | 1,82 m | 1,51 m | 3,89 m | 2,84 m |
| Rotterdam | 25 | 5 | 2,57 m | 1,99 m | 5,67 m | 4,99 m |
| Zurigo | 33 | 11 | 1,43 m | 1,07 m | 3,34 m | 2,15 m |

Anche questa non è una validazione: il confronto è con lo stesso rilievo, su tutto il sedime, strisce del vicino comprese. Su circa 8.500 edifici, 827 si avvicinano al laser di oltre mezzo metro, misurando lontano dai bordi, e 20 se ne allontanano. I due casi peggiori, a Lione, sono ripostigli di 10 e 14 m² larghi due metri: lì una fila di celle è del vicino e l'altra no, e dal rilievo quasi mai si capisce quale. Nelle tredici città gli edifici larghi fino a 3 m sono 728; in 425 cadono dentro muri di altezze diverse, in 21 le celle del vicino si riconoscono perché continuano nel suo tetto, e solo 6 di questi sono sbagliati di oltre 3 m. Non c'è una regola apposta. Dei 512 edifici ancora senza tetto rilevato, 323 sono troppo piccoli per averne uno, meno di 12 celle, e prendono solo l'altezza; 189 sono piani alla mediana.

**I corpi bassi sotto un tetto regolare.** Un sedime con un fronte di dodici metri e una bottega di quattro sul retro può avere, nell'insieme, un tetto che passa per coerente: la bottega saliva alla gronda del palazzo, e una corte che la mappa non segna veniva coperta. Dalla 2.6.2 il sedime si divide anche quando contiene almeno 12 m², lontano dai bordi, sotto i 2,5 m oppure più bassi della gronda di oltre 3 m e di due quinti. I sedimi divisi passano da 473 a 1.073. Le corti vere sono poche: quasi tutto quello che si alzava per errore erano corpi bassi.

![Parigi e Londra: corti e corpi bassi, prima e dopo](docs/screenshots/laser-corpi.jpg)

*Dal drone. Sopra, Parigi: un isolato, contornato in azzurro, con una corte che la mappa non segna. Sotto, Londra: il corpo di mattoni col tetto chiaro, al centro, stava alla quota dei palazzi attorno.*

Le facciate delle parti ora corrono sul contorno della mappa. Prima seguivano i bordi delle celle di un metro e nel caso tipico stavano 20 cm fuori posto, a gradini lungo i lati obliqui.

| Luogo | Scarto medio dal laser, 2.6.1 | Ora | Un edificio su dieci supera, 2.6.1 | Ora | Più vicini di oltre 0,5 m | Più lontani |
| --- | --- | --- | --- | --- | --- | --- |
| Amsterdam | 1,73 m | 1,24 m | 3,56 m | 2,51 m | 9 | 0 |
| Anversa | 1,66 m | 1,51 m | 2,89 m | 2,53 m | 94 | 7 |
| Bristol | 1,61 m | 1,53 m | 3,38 m | 3,14 m | 28 | 17 |
| Leeds | 1,96 m | 1,58 m | 3,59 m | 2,83 m | 50 | 2 |
| Lione | 1,86 m | 1,69 m | 4,11 m | 3,66 m | 56 | 3 |
| Londra | 2,12 m | 1,62 m | 3,85 m | 2,88 m | 166 | 5 |
| Manchester | 2,19 m | 1,86 m | 4,78 m | 3,33 m | 47 | 4 |
| Marsiglia | 1,49 m | 1,39 m | 3,40 m | 3,02 m | 71 | 8 |
| Nantes | 1,51 m | 1,37 m | 3,00 m | 2,48 m | 57 | 2 |
| Parigi | 1,89 m | 1,56 m | 3,57 m | 2,70 m | 71 | 3 |
| Rennes | 1,51 m | 1,39 m | 2,84 m | 2,39 m | 50 | 3 |
| Rotterdam | 1,99 m | 1,29 m | 4,99 m | 3,18 m | 49 | 3 |
| Zurigo | 1,07 m | 0,94 m | 2,15 m | 1,64 m | 22 | 0 |

Anche qui il confronto è con lo stesso rilievo e non è una validazione. Per le città inglesi la colonna 2.6.1 è giudicata col rilievo rimesso al suo posto (paragrafo seguente), quindi non coincide con la tabella sopra. Su circa 8.500 edifici 770 si avvicinano al laser di oltre mezzo metro, misurando lontano dai bordi, e 57 se ne allontanano. Fra i peggiori, quelli guardati uno per uno sono quasi tutti sedimi dove il corpo alto è una striscia lungo il bordo: per il programma è il muro del vicino, e a volte potrebbe non esserlo. Con una soglia più permissiva i casi peggiorati calano di poco (ad Anversa da 7 a 3, a Lione da 3 a 0) e le strisce false aumentano (a Leeds da 38 a 55).

#### Il rilievo inglese e la mappa fuori posto

**Le coordinate britanniche.** Il rilievo inglese è pubblicato nella griglia nazionale britannica. Il programma ci arrivava con la formula consueta a sette parametri, che sbaglia di qualche metro e quasi allo stesso modo su tutta una città: 1,8 m a Londra, 1,7 m a Leeds e a Manchester, 0,3 m a Bristol. Il laser si leggeva quindi di lato. Dalla 2.6.2 usa OSTN15, la tabella con cui Ordnance Survey definisce la griglia: ne scarica solo i nodi attorno al riquadro, circa 260 kB. L'esempio ufficiale di Caister torna entro 2 mm; con la formula mancava di 3,4 m. Se la tabella non si raggiunge il programma usa la formula, lo scrive nel registro del server e non conserva quella griglia. Le misure inglesi pubblicate qui prima di questa correzione, comprese le tabelle precedenti salvo quella dei sedimi divisi, leggevano il rilievo con quello spostamento e non sono state rifatte.

**Quando è la mappa a stare fuori posto.** In qualche città tutte le sagome stanno un metro abbondante di lato rispetto al rilievo, nello stesso verso. Il programma lo misura sui muri liberi, quelli senza un altro edificio davanti: un muro è al suo posto se il rilievo salta di almeno 2,5 m fra un metro dentro e un metro fuori. Cerca lo spostamento che rimette a posto più muri e lo accetta solo se:
- supera mezzo metro;
- due metà degli edifici, misurate separatamente, danno lo stesso valore entro 0,7 m;
- ciascuna metà migliora di almeno 3 punti i muri dell'altra.

| Luogo | Spostamento della mappa | Muri al loro posto, prima | Dopo |
| --- | --- | --- | --- |
| Manchester | 1,4 m | 60% | 71% |
| Leeds | 1,3 m | 54% | 62% |
| Bristol | 1,1 m | 56% | 62% |
| Le altre dieci | nessuno | — | — |

Il laser si legge allora nel punto spostato, gli edifici restano dove li mette la mappa, e il rapporto lo dichiara. Un controllo che non usa i muri liberi va nello stesso verso: la dispersione delle quote dentro le sagome scende da 2,14 a 1,95 m a Manchester, da 1,72 a 1,57 a Bristol e da 2,21 a 2,14 a Leeds, e spostando dalla parte opposta sale ovunque. A Bristol il guadagno è il più incerto: lì sta la quota più alta di edifici peggiorati, 17 contro 28. Gli alberi non si spostano, perché si leggono dalla foto e non dalla mappa.

#### Cosa resta, e il banco di prova dei tetti

Quello che resta fra i tetti disegnati e il laser viene dai bordi, dove facciate e cornicioni cadono di qua o di là, e dai tetti che nessuna forma spiega. Un albero in un cortile può diventare una parte: 31 parti su 2.756 cadono per più del 10% sotto le chiome lette dalla ripresa, una per più di metà. Il rilievo ha una data sua: un corpo costruito o demolito dopo non torna.

Il banco di prova misura la distanza media fra la superficie dei tetti e il rilievo, cella per cella, e la confronta con tetti piatti alla stessa altezza. La colonna "prima" è il modello con i tetti a falde solo sulle piante quasi rettangolari; "ora" li mette anche sulle altre, sullo scheletro dei lati. A Parigi quasi tutti i tetti vengono ormai dal laser e restano fuori dalla misura:

| Luogo | Tetti piatti | Modello, prima | Modello, ora | Presunti, prima | Presunti ora: piatti, modello |
| --- | --- | --- | --- | --- | --- |
| Amsterdam | 2,69 m | 1,84 m | 1,66 m | 1,57 (329 edifici) | 2,66, 1,64 (425) |
| Parigi | 3,11 m | 2,77 m | 2,84 m | 1,54 (1) | 3,11, 2,84 (2) |
| Londra | 4,37 m | 4,06 m | 3,88 m | 3,64 (296) | 4,35, 3,83 (530) |
| Zurigo | 2,65 m | 2,77 m | 2,78 m | 2,58 (205) | 2,52, 2,74 (322) |
| Rotterdam | 3,55 m | 3,13 m | 3,05 m | 3,88 (83) | 4,78, 4,27 (118) |
| Anversa, centro | 5,06 m | 5,05 m | 4,99 m | 4,92 (318) | 4,94, 4,69 (535) |
| Anversa, sud-est | 4,30 m | 4,32 m | 4,30 m | 4,26 (586) | 4,37, 4,33 (895) |
| Lione, Presqu'île | 5,58 m | 6,03 m | 6,57 m | 6,93 (103) | 6,28, 6,82 (231) |
| Lione, riva sinistra | 5,07 m | 5,36 m | 5,17 m | 6,97 (87) | 7,89, 6,92 (162) |
| Manchester, centro | 4,72 m | 4,68 m | 4,59 m | 4,40 (111) | 4,52, 4,10 (154) |
| Manchester, sud | 3,86 m | 3,72 m | 3,52 m | 5,59 (70) | 6,16, 5,14 (88) |

Con lo scheletro il modello si avvicina al rilievo in otto riquadri su undici, ed è pari a Zurigo. Il tetto presunto batte quello piatto in nove su undici. Peggiora a Lione, Presqu'île, e resta peggiore del piatto a Zurigo: lì le altezze sono già sottostimate (a Lione di 5,8 m, vedi le altezze dai piani), e un tetto a falde abbassa la superficie media e allarga l'errore. Va corretta l'altezza, non la forma. Lo stesso vale per le mansarde scritte nella mappa di Lione, che prima si disegnavano piane e ora hanno la loro forma: da 4,75 a 4,96 m, contro 4,36 di un tetto piatto.

### Chiese, torri e monumenti

![La torre del Duomo di Utrecht prima e dopo, e la Buurkerk col tetto rilevato dal laser](docs/screenshots/monumenti.jpg)

*Utrecht. In alto la torre del Duomo prima e dopo: gli stessi dati di OpenStreetMap, letti male e letti bene. In basso la Buurkerk dopo **Edifici e alberi dal laser**: torre e guglia vengono dal rilievo.*

Prima di disegnarli sono stati contati. In 37 centri europei, su 123 edifici di culto OpenStreetMap indica il tipo preciso nell'80% dei casi, l'altezza nel 23%, volumi separati nel 20%, la forma del tetto nel 15%, il materiale del tetto nel 9% e quello dei muri nell'8%.

- **Muri.** Chiese e campanili hanno corsi di pietra o di mattoni, secondo la mappa, e alte finestre ad arco acuto; torri da difesa, porte e castelli muri di pietra senza aperture. Le finestre sono inventate, come tutte le altre. Prima ogni edificio con sedici piani o più diventava di vetro, torri medievali comprese: ora no, se la mappa ne dice il materiale o che è una torre.
- **Corpi sovrapposti.** La mappa dà alla base della torre di Utrecht l'altezza di tutta la torre, 112 m, e disegnata così copriva l'ottagono, la cuspide e la croce che stanno sopra. Ora una parte finisce dove comincia ciò che regge, se quello arriva alla stessa cima e copre almeno un quinto della pianta. La scheda riporta entrambe le altezze.
- **Navate.** Quando la mappa disegna a parte solo il campanile, la chiesa resta: prima spariva, e rimaneva la torre sola.
- **Altezza presunta.** Senza altezza né piani, il corpo di una chiesa si presume dalla pianta: 18,5 m per 1.000 m², con la superficie elevata a 0,3, e un tetto a falde. Nove chiese su dieci stanno fra 0,57 e 1,45 volte quel valore: è una presunzione, e la scheda la dichiara come le altre. Un'ombra sotto la metà o sopra 1,6 volte non è del corpo e non conta: la Pieterskerk di Utrecht risultava alta 4 m, il laser ne dà 15.
- **Tetti delle guglie.** Cuspidi e cupole ripide prendono colore e materiale dalla mappa, se li dice: dall'alto la ripresa ne vede pochi pixel, stirati lungo i fianchi.
- **Torri dal laser.** Applicando il rilievo, ciò che si alza ben sopra la navata diventa un corpo a sé, con la sua cima. Prima la pendenza di una guglia passava per una serie di muri, e la torre si perdeva nella navata.
- **Un'altezza sola per navata e torre.** Quando la mappa disegna la chiesa con un solo contorno e una sola altezza, il laser dice di quale corpo è: quello che le somiglia di più, entro un quarto. Se è la navata, la chiesa resta com'è e si aggiunge il campanile. Se è la torre, la chiesa si divide secondo il rilievo: la cattedrale di Angers, 75 m sulla mappa, era un blocco alto quanto le sue guglie, e la navata ne misura 37. Se non somiglia a nessuno dei due, non cambia nulla. Non conta come campanile una torre che la mappa disegna già a parte, né il palazzo accanto che sporge nel contorno.

  ![La cattedrale di Angers prima e dopo](docs/screenshots/angers.jpg)

  *Angers prima e dopo aver applicato il rilievo. Fino alla 2.9.1 la cattedrale restava il blocco di sinistra anche dopo. Con il rilievo la distanza fra superficie disegnata e laser passa da 34,4 a 2,8 m. Nei 39 centri di prova la regola cambia due chiese: questa e una a Nizza, che ritrova il campanile.*

Misurato su 136 chiese e torri in 37 centri, contro lo stesso rilievo aereo (mediane):

| | Prima | Ora |
| --- | --- | --- |
| Distanza fra superficie disegnata e laser, senza applicare il rilievo | 5,1 m | 4,2 m |
| La stessa, dopo aver applicato il rilievo | 2,8 m | 2,8 m |
| Metri mancanti in cima alle torri (71 edifici), rilievo applicato | 5,5 m | 1,4 m |
| Torri con la cima entro 3 m, rilievo applicato | 22 | 43 |

Senza rilievo 52 edifici si avvicinano di oltre mezzo metro e 14 se ne allontanano. La legge delle altezze è provata lasciando fuori ogni volta la città da giudicare; il riconoscimento delle torri è stato messo a punto su 23 centri e verificato su altri 14, dove i metri mancanti passano da 8,1 a 1,8. Con il rilievo applicato il confronto è col rilievo stesso: dice quanto bene è disegnato, non quanto è vero.

**Quello che non fa.** Dove né la mappa né il laser mostrano una torre, non ne viene aggiunta una. Metà delle chiese ne ha, ma da 1,6 a 3 volte più alta del corpo e a ovest solo in due casi su tre: sarebbe spesso sbagliata, e sembrerebbe misurata. Le parti di chiesa che la mappa disegna una per una, ciascuna con la sua altezza, restano come sono.

Le altre tabelle sui tetti e quelle di ombre e parallasse sono precedenti a questa modifica, che nei loro riquadri tocca solo poche chiese, e non sono state rifatte.

### Inclinazione della ripresa

Un satellite guarda quasi sempre un po' di sbieco: ciò che sta in piedi compare spostato nella foto, tanto più quanto è alto. Le ortofoto aeree sono raddrizzate. Proiettando sulla foto i bordi del rilievo laser, ognuno alla sua altezza, l'inclinazione si misura:

| Luogo | Ripresa | Inclinazione | Bordi che combaciano, rispetto a nessuna |
| --- | --- | --- | --- |
| Parigi | WorldView-2, precisione dichiarata 8,5 m | 9,7° verso est (97°) | +3% |
| Londra | WorldView-3, precisione dichiarata 8,5 m | 15,6° verso nord-nord-est (15°) | +9% |
| Zurigo | ortofoto swisstopo, 0,1 m | 2,6°, rumore | +1% |
| Amsterdam | ortofoto Beeldmateriaal, 0,15 m | 4,9°, rumore | +2% |

La scheda **Inclinazione** del Laboratorio la misura così dove esiste un rilievo con edifici e chiome (pochi secondi). Misura insieme anche di quanto il suolo della foto è spostato: vedi [Il suolo al suo posto](#il-suolo-al-suo-posto). Altrove la si regola a mano: si spostano due cursori finché i contorni dei tetti, disegnati sulla foto alla quota della gronda, combaciano con i tetti veri. Il valore si salva con l'indagine, dichiara se viene dal rilievo o dalla mano, e vale solo per la ripresa su cui è stato fissato. Con l'inclinazione i tetti leggono la foto nel punto in cui il satellite li ha visti, invece della strada o della facciata accanto: un tetto di 20 m a Londra si sposta di quasi 6 m.

Cosa non ha funzionato, perché non venga ritentato alla cieca:
- **Stime automatiche su una ripresa sola.** Sono state provate sui bordi dei tetti in cinque varianti e sbagliavano di circa 3 m a 20 m d'altezza, poco meglio che ignorare l'inclinazione. Quando gli edifici sono alti più o meno uguale, uno spostamento della mappa e un'inclinazione producono lo stesso effetto. Nemmeno la simmetria delle strade separa le due cose sulle riprese satellitari, perché ombre e facciate inclinate coprono un lato della via. Confrontando più riprese invece si trova: vedi [Ombre e parallasse](#ombre-e-parallasse).
- **Colore delle facciate dalla foto.** Una facciata di sei piani occupa 4–8 pixel, e con gli errori residui la lettura finiva su tetti e strade. Sulla ripresa di Londra, che ha una dominante verde, i mattoni diventavano grigio-verdi. Le facciate restano disegnate.

### Ombre e parallasse

Ogni satellite guarda da un lato diverso. Fra due riprese dello stesso posto ogni tetto si sposta quindi in proporzione alla sua altezza, e il suolo aperto resta fermo. La scheda **Ombre e parallasse** del Laboratorio usa questo spostamento per misurare tutti gli edifici insieme, senza laser e senza conoscere altezze in partenza.

![Lione dal drone: altezze di prima, da ombre e parallasse, dal laser](docs/screenshots/parallasse.jpg)

*Lo stesso isolato di Lione. A sinistra le altezze di prima (piani della mappa, ombra di una ripresa, stime), al centro quelle trovate confrontando dieci riprese, a destra quelle del rilievo IGN, mai mostrato al metodo.*

**Come funziona.**

1. **Coppie.** Ogni tetto e ogni pezzo di suolo aperto viene cercato in un'altra ripresa: ne esce quanto si è spostato.
2. **Geometria.** Spostamento e inclinazione di ogni ripresa e altezza relativa di ogni tetto si risolvono insieme. Il suolo, che è a quota zero, fissa l'origine.
3. **Altezza di ogni tetto.** Si provano 65 altezze: a quella giusta tutte le riprese mostrano lo stesso tetto nello stesso punto. Se il massimo non è netto, l'edificio resta com'era.
4. **Appoggio sulla mappa.** Uno spostamento e un'inclinazione comuni a tutte le riprese si trovano dai contorni delle sagome, che devono cadere sui bordi in tutte le foto insieme. Su una foto sola non si riusciva.
5. **Metri.** La scena si illumina col sole di ogni data, e il suolo passa dal buio alla luce dove finiscono le ombre. È una sola incognita per centinaia di edifici, e ogni ripresa dà una risposta indipendente. Le riprese votano, e ognuna conta per gradi: di più se il bordo dell'ombra è netto e se la sua risposta è vicina alle altre. Dove almeno venti edifici hanno i piani sulla mappa, contano anche quelli: la scala è la media fra ombre e piani, e l'altezza di ognuno di quegli edifici è la media fra le riprese e i suoi piani. Se le due non vanno d'accordo, il margine si allarga.

**Quanto sbaglia.** Riquadri di 600 m nel centro di undici città, giudicati dal laser (altezza mediana del tetto). Parigi, Lione, Anversa e Londra sono servite a costruire il metodo; le altre sette sono state scelte prima di vedere un solo risultato. La scala è quella che usa il programma, tarata su otto città.

Numeri rifatti il 26 dicembre 2026 con la 2.9.4. **Quelli pubblicati prima erano sbagliati dove la mappa è spostata:** il laser veniva letto sotto edifici disegnati fuori posto, a Perpignan di 10 m, a Nîmes di 9, a Tolosa di 7. Il programma tiene conto dello spostamento quando applica il laser; mancava negli script che giudicano queste altezze. Dove lo spostamento è grande l'errore vero è quasi sempre più basso di quello pubblicato.

| Centro di | Foto | Tetti netti | Correlazione | Scala trovata / vera | Errore tipico | 80% entro | Tutti alti uguali | Piani | Giudizio del metodo |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Parigi, Bastiglia | 9 | 97% | 0,93 | 1,08 | 1,9 m | 3,9 m | 3,7 m | 1,9 m | affidabile |
| Lione, Presqu'île | 10 | 98% | 0,85 | 1,04 | 1,3 m | 2,2 m | 1,7 m | 5,5 m | affidabile |
| Anversa | 6 | 91% | 0,86 | 1,07 | 1,9 m | 3,5 m | 2,3 m | — | affidabile |
| Londra | 6 | 93% | 0,88 | 1,03 | 1,5 m | 2,9 m | 3,0 m | 1,8 m | affidabile |
| Nizza | 10 | 92% | 0,93 | 0,96 | 1,0 m | 1,8 m | 2,6 m | — | affidabile |
| Rennes | 8 | 97% | 0,76 | 0,96 | 1,8 m | 3,7 m | 2,7 m | 3,7 m | affidabile |
| Montpellier | 10 | 98% | 0,80 | — | — | — | 1,4 m | 2,4 m | rifiutata |
| Nantes | 10 | 96% | 0,83 | 0,92 | 1,8 m | 3,5 m | 2,4 m | 3,4 m | affidabile |
| Marsiglia | 9 | 92% | 0,71 | — | — | — | 2,2 m | 2,5 m | rifiutata |
| Bristol | 7 | 82% | 0,85 | 0,99 | 2,7 m | 4,8 m | 4,2 m | 2,4 m | affidabile |
| Leeds | 6 | 47% | 0,62 | — | — | — | 2,8 m | 2,8 m | rifiutata |

L'errore tipico è quello sotto cui sta metà degli edifici. "Tutti alti uguali" è l'errore di chi desse a ogni edificio l'altezza mediana vera, che nessuno conosce in partenza: dove gli edifici si somigliano è difficile da battere. "Piani" è l'errore di piani × 3,2 m, più 1,2 m di tetto, sugli edifici che li hanno sulla mappa: a Bristol restano migliori, a Parigi vanno alla pari, a Lione, Londra, Rennes e Nantes sono peggiori. Dove il metodo si dichiara affidabile l'errore tipico va da 1,0 a 2,7 m, la scala sbaglia del 5% e il margine scritto sulla scheda dell'edificio (almeno 2 m più il 12% dell'altezza) contiene in media l'86% delle altezze vere.

**In città mai usate per tarare la scala.** Le stesse regole, con la scala così come sta nel programma, in altri dodici centri. In sette il metodo si dichiara affidabile: l'errore tipico va da 1,1 a 2,1 m, la scala sbaglia del 4% e il margine contiene in media l'88% delle altezze vere.

| Centro di | Foto | Tetti netti | Correlazione | Scala trovata / vera | Errore tipico | 80% entro | Tutti alti uguali | Piani |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Tolosa | 9 | 98% | 0,90 | 1,07 | 1,4 m | 2,6 m | 2,0 m | 2,4 m |
| Bordeaux | 10 | 95% | 0,86 | 0,98 | 1,6 m | 3,2 m | 2,2 m | 3,0 m |
| Strasburgo | 9 | 99% | 0,86 | 0,97 | 1,4 m | 2,7 m | 2,8 m | 2,9 m |
| Lilla | 8 | 93% | 0,80 | 1,04 | 1,6 m | 3,3 m | 2,5 m | 2,5 m |
| Grenoble | 9 | 93% | 0,91 | 1,00 | 1,1 m | 2,6 m | 3,1 m | 4,2 m |
| Gand | 5 | 92% | 0,87 | 1,08 | 1,5 m | 3,2 m | 2,4 m | 2,2 m |
| Sheffield | 6 | 87% | 0,84 | 0,99 | 2,1 m | 4,1 m | 3,1 m | 3,3 m |

Negli altri cinque (Amsterdam, Basilea, Birmingham, Ginevra, Manchester) le altezze sono rifiutate.

**Cosa è cambiato rispetto ai numeri pubblicati prima.** In quasi tutte le città le riprese a confronto sono di più, perché gli elenchi delle date ora sono completi. Inoltre foto ed edifici sono quelli letti dal programma, mentre prima erano preparati a parte: a Londra e a Leeds, dove le riprese sono sei come prima, la differenza viene da lì. I giudizi si spostano in due direzioni:
- **Londra e Bristol** erano rifiutate e ora passano, con 1,5 e 2,7 m;
- **Marsiglia** era rifiutata, con gli elenchi completi passava sbagliando di 3,4 m, e ora è di nuovo rifiutata da un controllo in più, spiegato qui sotto;
- **Montpellier** andava bene con otto riprese e con dieci è rifiutata, perché le ombre non concordano più.

**Nel programma vero**, sugli edifici che cambiano altezza e misurando dal suolo al colmo: a Lione l'errore tipico passa da 6,3 a 1,3 m (384 edifici), a Parigi da 1,6 a 2,3 m (287). A Parigi quindi **peggiora**: i piani della mappa erano già buoni, e senza un laser il programma non può accorgersene. Un pulsante rimette le altezze di prima.

**Conviene applicarle?** Quasi sempre, dove il metodo si dichiara affidabile. In ventiquattro centri l'errore tipico è stato misurato prima e dopo, sugli stessi edifici: **scende in ventuno**, in media da 2,8 a 1,9 m. Lione, Parigi, Londra e Nizza non sono nel conto, perché lì le altezze di partenza non erano stime: nelle prime tre era già stato applicato il laser, e a Nizza sono così precise che devono venire da un rilievo.

| Centro di | Prima | Dopo | | Centro di | Prima | Dopo |
| --- | --- | --- | --- | --- | --- | --- |
| Sheffield | 5,4 m | 2,1 m | | Rennes | 2,6 m | 1,8 m |
| Tolone | 4,4 m | 3,0 m | | Reims | 2,5 m | 1,4 m |
| Gand | 4,0 m | 1,5 m | | Strasburgo | 2,4 m | 1,4 m |
| Anversa | 3,8 m | 1,9 m | | Grenoble | 2,4 m | 1,1 m |
| Lovanio | 3,7 m | 2,1 m | | Saint-Étienne | 2,4 m | 2,1 m |
| Bruges | 3,2 m | 1,4 m | | Rouen | 2,4 m | 1,4 m |
| Mulhouse | 3,1 m | 2,1 m | | Caen | 2,3 m | 1,4 m |
| Lilla | 3,0 m | 1,6 m | | Clermont-Ferrand | 2,3 m | 2,0 m |
| Le Havre | 2,9 m | 2,7 m | | Besançon | 2,1 m | 1,7 m |
| Bristol | 2,8 m | 2,7 m | | Tolosa | 1,8 m | 1,4 m |
| Bordeaux | 2,7 m | 1,6 m | | Nantes | 1,6 m | **1,8 m** |
| Perpignan | 1,8 m | **2,6 m** | | Brest | 1,5 m | **1,5 m** |

Tolone, che più avanti risulta fra le sbagliate perché fa peggio di edifici tutti uguali, migliora comunque: quell'altezza unica, nella realtà, non la conosce nessuno. Le altezze di prima arrivano al colmo e quelle nuove a metà tetto; togliendo a quelle di prima 1,2 o 2 m, per confrontarle alla pari, i centri che migliorano restano ventuno, ma peggiora Clermont-Ferrand al posto di Nantes.

**Quando si rifiuta.** Il metodo giudica sé stesso senza il laser, e in otto di queste ventitré città non lascia applicare le altezze (il suolo può andare al suo posto lo stesso):
- **meno dell'80% di tetti netti** (Leeds, Manchester, Basilea): edifici a gradoni, o riprese prese tutte dallo stesso lato. Con quattro riprese di Parigi quasi parallele i tetti netti erano il 39% e l'errore 10 m;
- **riprese che non concordano sulle ombre** (Amsterdam, Birmingham, Ginevra). I piani da soli non bastano a dare i metri;
- **ombre e piani che si contraddicono** (Marsiglia e Montpellier). Se le fotografie che concordano sulle ombre sono poche, o concordano solo in parte, e i piani della mappa danno una scala lontana più di un quinto, uno dei due sbaglia e non si può dire quale. A Marsiglia le ombre danno un edificio mediano di 15 m, i piani di 20; a Montpellier 13 e 16.

**Quanto vale questo controllo.** È nato da una città sola. Fra gli elenchi completi e il ricalcolo di diciassette città con gruppi di riprese scelti a caso, su 67 risultati accettati ne ferma cinque: i tre di Marsiglia (errore da 3,1 a 3,4 m) e due che erano buoni, uno di Parigi e uno di Lione. Con la regola già fissata sono state poi misurate dodici città nuove. Sette erano già rifiutate. Le altre cinque passano:

| Centro di | Foto | Errore tipico (2.9.4) | Tutti alti uguali |
| --- | --- | --- | --- |
| Bruges | 4 | 1,4 m | 1,9 m |
| Reims | 7 | 1,4 m | 2,7 m |
| Saint-Étienne | 6 | 2,1 m | 2,6 m |
| Lovanio | 5 | 2,1 m | 2,7 m |
| Tolone | 9 | 3,0 m | 2,7 m |

In quattro è giusto così. **Tolone invece sbaglia e il programma non se ne accorge:** lì pochi edifici hanno i piani sulla mappa, e manca il termine di confronto.

**Riprese stirate.** A Tolone l'errore non sta solo nella scala: con quella giusta, prima di questa correzione, sarebbero rimasti 3,1 m. Segue invece la posizione: da un lato del riquadro gli edifici risultavano troppo alti, dal lato opposto troppo bassi. La pendenza del terreno non lo spiega (correlazione 0,15). La spiegazione più probabile è che le riprese siano un po' stirate l'una rispetto all'altra: lungo l'inclinazione, uno stiramento somiglia a tetti che crescono da un lato all'altro. I tetti da soli non possono distinguerlo, le strade sì. Con almeno cinque riprese il programma misura quanto si spostano strade e cortili in riquadri di 150 m, lasciando fuori ciò che gli edifici inclinati possono coprire, e toglie dalle altezze l'inclinazione trovata. Ne toglie solo la parte sicura, cioè quella che resta escludendo una ripresa alla volta.

Errore tipico contro il laser, prima e dopo, nelle città dove cambia di almeno 5 cm:

| Centro di | Prima | Dopo | | Centro di | Prima | Dopo |
| --- | --- | --- | --- | --- | --- | --- |
| Tolone | 3,38 m | 2,90 m | | Lovanio | 2,13 m | 2,04 m |
| Bordeaux | 2,05 m | 1,68 m | | Rennes | 1,86 m | 1,79 m |
| Nantes | 2,07 m | 1,76 m | | Anversa | 1,78 m | **1,85 m** |
| Lilla | 1,77 m | 1,66 m | | Lione | 1,31 m | **1,37 m** |
| Reims | 1,60 m | 1,50 m | | Nizza | 1,00 m | **1,33 m** |
| Parigi | 1,99 m | 1,90 m | | | | |

Sulle venti città accettate prima e dopo la media passa da 1,82 a 1,76 m: poco. **Tre peggiorano, e Nizza più delle altre.** Nella 2.9.3 anche Montpellier, che era rifiutata, veniva accettata con un errore di 3,0 m; dalla 2.9.4 è di nuovo rifiutata, come spiega il paragrafo che segue. Il laser non entra nel calcolo, serve solo a giudicarlo. Una prima versione, che usava pezzi di suolo di 30 m, peggiorava la media: è stata scartata. Il calcolo dura circa un quinto in più.

**Un voto per gradi.** Fino alla 2.9.3 una ripresa contava per intero o non contava affatto, e le distanze dall'ombra finivano in caselle fisse. Bastava così moltiplicare tutte le altezze per 1,03, che non dovrebbe cambiare nulla, per ribaltare un giudizio: succedeva in 7 centri su 16 mai visti. Ora le caselle si provano in quattro posizioni insieme, e ogni ripresa pesa quanto è netto il bordo della sua ombra e quanto concorda con le altre.

La regola è stata bloccata prima di scaricare i dati e provata su sedici centri francesi nuovi, più 44 gruppi di riprese scelti a caso. "Sbagliata" vuol dire peggio che dare a tutti gli edifici la stessa altezza mediana vera.

| Centri nuovi e loro gruppi, 60 casi | 2.9.3 | 2.9.4 |
| --- | --- | --- |
| Giudizi che si ribaltano spostando le altezze dell'1,5 o del 3% | 10 | 2 |
| Accettazioni buone | 10 | 16 |
| Accettazioni sbagliate | 2 | 2 |

| Centro accettato dalla 2.9.4 | Errore tipico | Tutti alti uguali | Con la 2.9.3 |
| --- | --- | --- | --- |
| Rouen | 1,4 m | 2,3 m | rifiutato |
| Brest | 1,5 m | 2,6 m | rifiutato |
| Besançon | 1,7 m | 2,1 m | 1,7 m |
| Caen | 1,4 m | 3,7 m | rifiutato |
| Le Havre | 2,7 m | 5,6 m | 2,8 m |
| Mulhouse | 2,1 m | 2,5 m | rifiutato |
| Clermont-Ferrand | **2,0 m** | 1,8 m | 2,1 m |
| Perpignan | **2,6 m** | 1,5 m | 2,4 m |

**Due centri accettati su otto, gli ultimi, sono sbagliati**: in una città nuova il giudizio "affidabile" va preso con prudenza. La condizione fissata in partenza era di non avere più accettazioni sbagliate di prima, ed è rispettata. Fino al 26 dicembre 2026 qui c'era scritto il contrario, con tre centri sbagliati e Perpignan a 3,5 m: a Mulhouse e a Perpignan la mappa è spostata di 6 e di 10 m, e il confronto col laser non ne teneva conto.

Gli altri otto centri (Aix-en-Provence, Amiens, Le Mans, Limoges, Metz, Orléans, Poitiers, Tours) sono rifiutati. Tutti hanno lo stesso rilievo, quello francese: altrove può andare diversamente.

Nelle venti città già misurate e accettate prima e dopo la media resta quasi uguale, da 1,76 a 1,73 m: migliorano di più Nizza (da 1,33 a 1,00) e Bristol (da 2,93 a 2,72), peggiorano di 6 o 7 cm Tolosa, Nantes e Tolone. Il calcolo dura circa un quinto in più.

**Perché Perpignan sbaglia.** Le proporzioni fra gli edifici sono buone: con la scala giusta l'errore sarebbe di 0,9 m. Sono le ombre a dare una misura troppo alta: un edificio mediano di 19,4 m, contro i 15,3 dei piani e i 14,7 del laser. **Non c'è un difetto unico.** Le ombre sono state rilette partendo dalla superficie vera del laser e togliendo un'informazione alla volta, fino a ciò che sa il programma. I valori sono la misura delle ombre divisa per quella vera, prima della taratura:

| Passaggio | Perpignan | Altre città | Eccesso |
| --- | --- | --- | --- |
| Superficie completa del laser | 1,10 | 0,96 (27 città) | +14% |
| Tolto ciò che manca sulla mappa | × 1,10 | × 1,03 (12 città) | +7% |
| Tetti ridotti a blocchi | × 0,92 | × 0,90 (12 città) | +2% |

Sono errori come quelli delle altre città, che qui vanno nello stesso verso e si sommano. Le ombre danno così il 32% di troppo; i piani della mappa, quasi giusti, lo dimezzano, e resta il 17%. **Il primo eccesso, il più grande, non ha una spiegazione.** È distribuito su tutto il riquadro, e anche Tolosa e Clermont-Ferrand leggono 1,11 e 1,13.

Cosa è stato escluso:
- **gli alberi**, che qui erano indicati come causa probabile: lasciando fuori il suolo vicino a loro la misura sale ancora, da 19,4 a 20,2 m. Usare la carta delle chiome porta l'errore da 2,6 a 2,4 m, ma lo fa anche se la si sposta apposta di 150 m;
- **la pendenza del terreno** (1,11 invece di 1,10), **le foto appoggiate male** e **le strade strette**;
- **gli edifici mancanti sulla mappa**, l'1,8% dell'area costruita, e **i fronti strada più alti del resto dell'edificio**, che spiegano circa il 2%.

**Il limite è la lettura delle ombre.** Anche conoscendo la superficie vera, da una città all'altra la misura varia di circa l'8%. Inoltre la fine dell'ombra appare 2–3 m troppo lontana, e col sole alto dell'estate, quando le ombre sono corte, pesa di più. Sottrarre quella distanza non aiuta: con le altezze trovate dal programma le città si disperdono di più. Una correzione fatta su misura per Perpignan si adatterebbe a un caso solo, quindi non c'è.

**Foto doppie e date sbagliate.** L'archivio pubblica a volte la stessa fotografia con due date. Ad Anversa quella del 28 giugno 2018 è la stessa del 15 settembre 2016, a Nizza quella del 10 agosto 2018 è la stessa del 27 agosto 2015. Le ombre dicono quale data è vera: ad Anversa, col sole di fine giugno, gli edifici dovrebbero essere alti 1,8 volte tanto. La scheda lo segnala.

**L'inclinazione senza rilievo.** Lo stesso calcolo dà l'inclinazione assoluta di ogni ripresa. Nella città sintetica dei test torna entro 0,08 metri per metro. Insieme trova di quanto il suolo della foto è spostato rispetto alla mappa: è quello che serve per rimetterlo al suo posto.

Cosa è stato provato e scartato, o sbagliato (i metri di questo elenco sono quelli letti al momento della prova, prima di correggere il confronto col laser):
- **Riconoscere Montpellier da un segnale solo.** Rifiutare dove un secondo gruppo di riprese dà un'altra misura quasi con la stessa forza fermava anche Bordeaux e Parigi. Rifiutare ogni volta che ombre e piani sono lontani fermava Parigi e Lione, dove lo sono di più che a Montpellier e le altezze sono buone.
- **Le quattro posizioni delle caselle senza il voto per gradi.** Dimezzavano i giudizi ballerini, ma Rennes, che è buona, finiva rifiutata per una ripresa sola.
- **La prima taratura delle ombre era illusoria.** Su Parigi, Lione e Anversa bastava dividere per 0,92, e la scala tornava entro il 3%. Nelle città mai viste la scala veniva bassa dell'11–22%. Ora il fattore è 0,83, misurato su otto città, con un errore di circa il 10% che la scheda dichiara. Rifatto il conto sulle venti città accettate, con il laser letto al posto giusto, viene ancora 0,83, e quello dei piani 0,85 invece di 0,84.
- **Perché le ombre danno una misura bassa.** In una città sintetica fatta di blocchi il fattore è 1,01: la geometria è giusta. Mettendo la superficie vera del laser al posto dei blocchi, in sei città sale a 0,90–0,99. L'ombra la gettano gronde e ali basse, non il centro del tetto, e il resto si perde negli errori delle singole altezze.
- **Tre spiegazioni smentite:** i cortili (usando solo il suolo lungo le strade non cambia nulla), gli edifici non misurati, i punti che più edifici possono ombreggiare.
- **"Ombre e piani sbagliano sempre per difetto, quindi vale la maggiore."** Sembrava vero su quattro città. Su otto la media delle due regge meglio.
- **Sostituire i piani della mappa con le riprese.** A Parigi l'errore saliva da 1,6 a 3,0 m, contro i 2,3 di adesso. Le due letture sbagliano per ragioni diverse, quindi ora valgono insieme: a Montpellier, sugli edifici coi piani, si passa da 1,5 a 0,7 m.
- **Appoggiare ogni altezza a quelle dei vicini** migliora fino a mezzo metro le città difficili e poco o nulla le altre: non vale la complicazione.
- **Foto doppie riconosciute dalla somiglianza generale.** Due passaggi diversi su Lione, quasi dallo stesso punto, venivano scambiati per la stessa foto. Ora il confronto è per tessere e senza spostamenti: le foto uguali danno almeno 0,99, le diverse al massimo 0,85.
- **Le altezze con tre riprese** (Manchester): l'errore era di 7–8 m, e restano rifiutate. Per rimettere a posto il suolo invece tre bastano (vedi [Il suolo al suo posto](#il-suolo-al-suo-posto)). Le ortofoto aeree non servono, perché sono mosaici di molti sguardi, ognuno inclinato a modo suo.

### Edifici non misurati

In un centro storico metà degli edifici non ha altezza sulla mappa né un'ombra leggibile, e il confronto fra riprese non legge i tetti sotto i 90 m². Prima prendevano la mediana dei vicini, o un valore tipico del loro genere: così un annesso di 40 m² in un cortile diventava alto come il palazzo davanti.

Ora il programma guarda due cose che la mappa dà sempre: **la pianta** e **quanto contorno è addossato ad altri edifici**. Sotto i 50 m², un corpo isolato arriva di solito a un terzo dell'altezza dei vicini; una casa stretta fra altre due arriva alla stessa. L'altezza dell'isolato viene dai vicini noti entro 180 m, e i più vicini pesano di più. Il risultato è a metà strada fra questa stima e quella di prima.

La regola lavora due volte: all'apertura del luogo, con le altezze della mappa e delle ombre, e dopo **Usa queste altezze**, quando i vicini sono stati misurati. Nel secondo caso si annulla insieme alle altezze.

Dalla versione 2.10.0. Misurato col laser nel programma vero, sugli edifici stimati (media fra i centri dell'errore tipico; le altezze di prima arrivano al colmo, quindi sono contate anche togliendo 1,2 e 2 m):

| | Centri | Edifici | Prima | Ora | Centri che migliorano | Errori oltre 8 m |
| --- | --- | --- | --- | --- | --- | --- |
| All'apertura | 39 | 20.764 | 3,8 / 3,5 / 3,4 m | 3,0 m | 34 / 32 / 32 | dal 16 all'11% |
| Dopo il confronto, i non misurati | 24 | 7.340 | 4,8 / 4,3 / 4,2 m | 3,6 m | 22 / 20 / 23 | dal 22 al 14% |

- **La prima versione è stata scartata.** Usava solo i vicini. Sugli undici centri di messa a punto guadagnava il 19%, su altri tredici appena il 4%, e a Tolone, Caen e Le Havre peggiorava. La via di mezzo è stata scelta di nuovo sugli undici e provata su quindici mai guardati per questo: lì guadagna il 10%. I tredici sono quindi un secondo sguardo, non una prova cieca.
- **Una delle condizioni fissate in anticipo non è rispettata.** Nessun centro doveva perdere più di 0,5 m sulla migliore delle tre letture di prima, e all'apertura due lo fanno: Amiens da 4,6 a 5,7 m e Le Havre da 4,7 a 5,4. Ginevra, da 3,6 a 4,1, è al limite. Nella prova al banco, sui quindici centri nuovi, un'altezza unica per tutti faceva quasi uguale (2,47 contro 2,54 m), mentre altrove faceva peggio.
- **Il minimo dato dalle ombre fermate non conta più, dove ci sono vicini noti.** Nei 1.314 edifici in cui decideva, l'errore era di 3,5 m e senza è di 2,7. La scheda lo mostra ancora.
- **Restano stime.** Brest e Grenoble, che con la 2.10.0 sbagliavano di 5,5 e 9,2 m perché i corpi di cortile sono addossati ai palazzi, scendono a 4,4 e 3,8 con la regola dei cortili, qui sotto. Edifici di culto e parti di edificio seguono le loro regole.

**I cortili.** Dalla versione 2.10.1 si guardano anche le strade. Un edificio stimato sta in un cortile se nessun punto del suo contorno, guardando dritto in fuori fino a 15 m, incontra una via pubblica prima di un altro edificio, e se almeno il 40% del contorno è chiuso da edifici. Sentieri, scale e vialetti contano come vie solo se hanno un nome. A questi edifici si dà il 60% dell'altezza stimata, sia all'apertura sia dopo **Usa queste altezze**. La scheda dell'edificio lo dice.

La regola è stata scelta su 39 centri già noti e poi giudicata su **24 centri nuovi**, con sei condizioni scritte prima di scaricarli. **Ne rispetta cinque su sei, ed è stata adottata lo stesso:**

| 24 centri nuovi, 15.848 edifici stimati | 2.10.0 | Con i cortili | Condizione |
| --- | --- | --- | --- |
| Errore tipico, media fra i centri | 2,48 m | 2,41 m | **non rispettata**: −3%, serviva −5% |
| Centri che migliorano e che peggiorano | | 16 e 6 | rispettata |
| Peggioramento massimo di un centro | | 0,21 m | rispettata (0,5 m) |
| Errori oltre 8 m | 5,3% | 4,3% | rispettata |
| Errore nei soli cortili | 3,83 m | 3,00 m | rispettata |

Sull'intero centro il guadagno è piccolo, perché i cortili sono circa un edificio stimato su dieci. Lì aiuta molto a Lorient (da 8,5 a 4,2 m), a Pau (da 6,3 a 2,6) e a Courtrai (da 7,3 a 3,1). **In otto centri invece i cortili peggiorano**, soprattutto a Lucerna (da 4,3 a 8,0 m) e ad Annecy (da 2,9 a 5,0), dove dietro le case ci sono edifici alti quanto quelli davanti. L'uso dopo il confronto fra riprese è stato provato solo sui centri già noti, e quindi non alla cieca.

### La città attorno

![Lucerna dal drone, con la città attorno spenta e accesa](docs/screenshots/citta-attorno.jpg)

Dalla versione 2.11.0 il riquadro non finisce più in una pianura dipinta. Attorno, in un quadrato di 5 km, ci sono una ripresa più nitida di quella dell'orizzonte e gli edifici di OpenStreetMap, con gli stessi muri e tetti di quelli vicini. Arrivano da soli dopo l'apertura, mentre si cammina già, e si spengono in **Impostazioni → Città attorno**. Vale per i riquadri larghi fino a circa 3,8 km.

- **È uno sfondo.** Non entra in misure, collisioni, statistiche, esportazioni e fotografie a tracciamento di raggi, e chi cammina si ferma ancora al bordo. Non getta ombre.
- **Nitidezza.** Entro 350 m dal bordo la ripresa è quasi quella del riquadro (livello 18, circa 0,4 m per pixel; 17 per i riquadri più grandi), più in là è di livello 16.
- **Altezze.** Quelle della mappa dove ci sono, altrimenti una via di mezzo fra il tipo di edificio e i vicini noti, come per gli [edifici non misurati](#edifici-non-misurati). Contro il laser, in sei zone per città, l'errore tipico delle stimate è di 1,5 m a Norwich, 2,5 a Lorient, 2,7 a Pau e 3,0 a Lucerna (5.186 edifici).
- **Semplificazioni.** Tetti a falde solo sulle piante rettangolari. Mancano gli edifici sotto i 30 m², che diventano 55 oltre il chilometro e 80 oltre 1,7 km.
- **Raccordi.** I modelli del terreno di zone diverse non coincidono: sul bordo quello esterno prende la quota di quello interno, e torna alla sua entro 700 m. Lo stesso fra la fascia nitida e quella larga.
- **Costo.** A Norwich, la più fitta fra quelle provate (16.348 edifici attorno), circa un decimo dei fotogrammi al secondo, misurato su una macchina occupata da altri lavori: è un ordine di grandezza. Sulla scheda grafica occupa circa 115 MB in più. Provata in Chromium e in Firefox, con WebGPU e WebGL2. La prima volta gli edifici si chiedono a Overpass, poi restano nella cache. Se Overpass non risponde, resta la sola ripresa.

Con questa modifica è stato corretto anche un difetto dell'orizzonte: oltre i 9 km circa la foschia non si applicava, e i rilievi lontani apparivano come strisce scure sospese.

### Il suolo al suo posto

Su una foto inclinata un edificio occupa due posti: i muri poggiano dove sono, il tetto compare più in là. Senza altre informazioni il programma sposta la mappa finché le sagome cadono sui bordi più netti, che sono quelli dei tetti. Così i tetti prendono il colore giusto, ma strade, prati, alberi e piedi dei muri finiscono fuori posto.

![Nizza, 22 ottobre 2021: la mappa sui tetti e la mappa a terra](docs/screenshots/suolo.jpg)

*Nizza, WorldView-3, 22 ottobre 2021, inclinata di 31°. A sinistra la mappa appoggiata ai tetti taglia le facciate a metà. A destra il rosso segue il piede dei muri e l'azzurro i tetti.*

Quando lo scarto a terra è noto, il pulsante **Allinea le riprese a terra e ricarica** lo toglie:
- **La mappa resta ferma** e ogni ripresa si legge spostata del suo scarto, in tutto il programma: suolo, viaggio nel tempo, confronto fra date, minimappa, esportazioni.
- **I tetti leggono la foto più in là**, secondo la loro altezza e l'inclinazione di quella ripresa. Nel viaggio nel tempo l'inclinazione cambia insieme alla foto.
- **Alberi e corpi non mappati tornano al loro piede.** Una chioma si vede spostata di circa due terzi dell'altezza dell'albero per l'inclinazione.
- **Il suolo che un edificio inclinato copre è ricostruito** dai dintorni al sole, come già succede sotto le ombre: lì il satellite ha visto una facciata, non la strada. È una ricostruzione, e la prima nota dell'indagine ne scrive i metri quadrati. Si toglie con l'opzione *Togli le ombre dalla foto*.
- **Quello che hai segnato segue la foto**, e torna dov'era se togli l'allineamento. Il punto scelto resta alla sua coordinata.

Lo scarto viene da due strade: dal confronto fra le riprese (scheda **Ombre e parallasse**), che le allinea tutte in una volta, o dal laser (scheda **Inclinazione**), che allinea quella aperta. Il laser vale solo se due metà del riquadro, misurate separatamente, concordano entro 2 m.

**Lo cerca da solo.** La prima volta che apri un luogo il programma confronta le riprese in sottofondo, mentre cammini: un'etichetta in alto a destra dice a che punto è. Se il suolo della ripresa aperta risulta fuori posto di più di 0,8 m, un avviso dice di quanto e propone di allinearlo: **Y** allinea e ricarica, **U** lascia tutto com'è.

![Tolosa: l'avviso che propone di allineare il suolo](docs/screenshots/avviso-allineamento.jpg)

- **Decidi tu.** Senza una risposta il mondo non cambia. Le altezze degli edifici non vengono toccate: si applicano solo dal Laboratorio, perché in qualche città possono peggiorare.
- **Una volta per luogo.** Chi ha già misurato, allineato, rifiutato o tolto l'allineamento non viene più interrogato. Il pulsante del Laboratorio resta.
- **Parte solo dove può servire:** almeno tre riprese satellitari datate, e quella aperta fra loro. Dove il luogo si apre su un'ortofoto aerea, come ad Amsterdam e a Utrecht, o su un'immagine caricata, non parte. A Manchester ha misurato e non ha proposto nulla, perché i tetti non bastavano a confermare il risultato.
- **Quanto dura.** A Tolosa, Lione e Manchester da uno a due minuti e mezzo, con il computer occupato anche da altro. Il calcolo sta in un processo a parte, e mentre gira la camminata prosegue.
- **Si spegne** da *Regola*, con **Cerca da solo l'allineamento al suolo**, e si ferma dal Laboratorio.

**La stessa ripresa dà ora sempre la stessa misura.** Le tessere della foto si disegnavano nell'ordine in cui arrivavano dalla rete, e lungo i loro bordi i pixel cambiavano di poco a ogni apertura. A Manchester bastava a far variare fra il 48 e il 59% i tetti ritrovati di una ripresa, attorno alla soglia del 50%. Ora l'ordine è fisso, e due misure di seguito danno gli stessi numeri.

Le tabelle qui sotto sono state rifatte il 25 dicembre 2026, dopo questa correzione. In diciotto città su ventuno ogni ripresa ha dato gli stessi numeri di prima. Nelle altre tre (Amsterdam, Parigi e Grenoble) è cambiato qualcosa perché Esri ha dato la data di una ripresa in più.

Distanza a terra fra foto e mappa in sette città (Parigi, Lione, Anversa, Nizza, Rennes, Montpellier, Nantes), giudicata col laser:

| Riprese | Quante | Mappa sui tetti: tipica, 80%, peggiore | Allineate con la parallasse |
| --- | --- | --- | --- |
| Allineate | 56 | 4,9 m, 6,6 m, 12,8 m | 1,5 m, 2,0 m, 8,9 m |
| di cui quelle dove il laser è più sicuro | 41 | 4,8 m, 6,1 m, 12,8 m | 1,3 m, 1,9 m, 4,6 m |
| Lasciate sui tetti | 4 | 3,2 m, 4,9 m, 6,1 m | — |

I tetti restano a circa un metro, come prima. Anche il laser qui sbaglia: fra due metà dello stesso riquadro la sua risposta cambia di circa 1 m, quindi 1,5 m è vicino a quanto si può verificare.

**In più città.** Fino alla 2.6.2 in molti posti l'allineamento non si poteva nemmeno chiedere, e altrove lasciava fuori riprese buone. I motivi erano tre, e nessuno stava nella geometria:
- **mancavano le date.** Per ogni scatto dell'archivio il programma chiede a Esri quando è stato fatto. Se Esri non rispondeva, l'elenco incompleto restava in cache per trenta giorni, e senza data uno scatto non si confronta. Ad Anversa ne mancavano 10 su 13, a Parigi 8 su 11. Ora le date mancanti si richiedono, con meno domande alla volta: in venticinque centri ne restano una o due dove prima erano fino a dieci. Gli elenchi già salvati si completano da soli alla prima apertura;
- **si pretendeva la scala in metri.** Uno spostamento a terra non dipende da quanto sono alti gli edifici. Ora il suolo si allinea anche dove le ombre non concordano sulle altezze, e bastano tre riprese diverse. Se nemmeno i piani della mappa danno i metri, l'inclinazione si appoggia alle altezze che gli edifici hanno in quel momento, e la scheda lo dichiara;
- **la soglia era troppo severa** (vedi sotto).

![Tolosa, 30 maggio 2025: la mappa sui tetti e la mappa a terra](docs/screenshots/allineamento.jpg)

*Tolosa, piazza del Campidoglio, WorldView-2, 30 maggio 2025. Nel programma lo scarto a terra passa da 8,1 a 1,8 m, misurato col laser.*

Di venticinque centri europei con un rilievo laser, ventuno hanno almeno tre riprese datate. In diciotto il suolo si allinea, 123 riprese su 149; con le regole di prima, a parità di elenco, sarebbero stati quindici, con 96 riprese. Distanza a terra giudicata dal laser, sulle riprese fatte di una sola fotografia:

| Riprese allineate | Quante | Mappa sui tetti: tipica, 80%, peggiore | A terra: tipica, 80%, peggiore | Migliorano | Tetti, tipica |
| --- | --- | --- | --- | --- | --- |
| Dodici città usate per scegliere le regole, e Parigi | 89 | 4,3 m, 6,5 m, 11,2 m | 1,3 m, 2,3 m, 8,9 m | 82 | 1,1 m |
| Città mai usate (Amsterdam, Birmingham, Gand, Ginevra, Grenoble, Sheffield) | 28 | 5,8 m, 7,5 m, 11,9 m | 1,8 m, 2,8 m, 4,8 m | 26 | 1,6 m |
| Tutte, solo dove il laser è più sicuro | 82 | 4,2 m, 6,0 m, 11,9 m | 1,3 m, 1,8 m, 4,6 m | 78 | 1,1 m |

Il caso peggiore è una ripresa di Lione del 2 maggio 2022: 8,9 m a terra, contro circa 4 sui tetti. Lì anche il laser è incerto, e fra due metà del riquadro la sua risposta cambia di 3,6 m. Leeds, Manchester e Basilea restano rifiutate: troppi tetti senza un'altezza netta.

**Quali riprese si possono allineare.** Ogni ripresa viene messa alla prova: si cerca ogni tetto dove la sua geometria lo prevede, come lo mostrano le altre. Prima serviva ritrovarne il 70%, una soglia scelta su sette città. Ora, se Esri conferma che la ripresa è una fotografia sola, basta il 50%: fra il 50 e il 70% cadono 18 riprese, e in 16 il suolo va più vicino al vero (2,1 m contro 5,9), comprese tutte e sette quelle delle città mai usate. Il 70% resta dove la ripresa è cucita o Esri non ha risposto, perché nei test un mosaico dalle cuciture ignote arriva al 57%. Sotto la soglia la ripresa resta appoggiata ai tetti, com'era, e la scheda la chiama «incerta». Anche fra queste molte migliorerebbero, ma non tutte: a Rennes una ripresa al 46% finirebbe coi tetti fuori posto di 7 m.

**Le riprese cucite da più fotografie.** La ripresa di Parigi del 25 marzo 2025, presentata come uno scatto solo, sono due: a est della Bastiglia la fotografia è del 10 maggio, di un altro satellite, inclinata da un'altra parte. Esri conserva il contorno di ogni fotografia, e il programma ora glielo chiede. In quattordici città, su riquadri di 600 m, 8 riprese su 97 sono cucite, in sei città diverse. Prima il programma chiedeva la data solo nel punto centrale e la dava a tutto il riquadro.

![Parigi, Bastiglia: una mappa sola e ogni fotografia con la sua geometria](docs/screenshots/cucitura.jpg)

*Parigi, ripresa «del 25 marzo 2025». In giallo la cucitura secondo Esri: a sinistra WorldView-2, 25 marzo; a destra Legion, 10 maggio. I tetti (azzurro) si scostano dal piede dei muri (rosso) in due direzioni diverse.*

Se i tetti confermano ogni parte, ognuna è trattata come una ripresa a sé:
- **ha la sua data, il suo sole, la sua inclinazione e il suo scarto a terra**, e una riga sua nella scheda **Ombre e parallasse**;
- **nel mondo ogni parte si legge spostata del suo scarto**, e ogni edificio, intero, segue l'inclinazione della fotografia che ne mostra il tetto. Vale nei due motori, nel viaggio nel tempo e nelle esportazioni;
- **ombre, alberi e altezze** di ogni parte si leggono col sole del suo giorno;
- **quello che hai segnato** segue la fotografia su cui sta.

In alto a sinistra la data è quella della fotografia sotto i tuoi piedi, anche senza allineare: attraversando la cucitura cambia. Le note del registro scrivono quella.

A Parigi due riprese su nove sono cucite. Scarto a terra di ogni parte, giudicato col laser; quello con la mappa sui tetti è l'inclinazione per l'altezza mediana, come nelle tabelle sopra:

| Fotografia | Tetti ritrovati | Mappa sui tetti | Allineata per parti |
| --- | --- | --- | --- |
| 25 marzo 2025, ovest | 89% | 6,4 m | 0,8 m |
| 10 maggio 2025, est | 83% | 9,0 m | 1,5 m |
| 15 settembre 2024 | 92% | 2,2 m | 0,3 m |
| 5 ottobre 2024 | 85% | 3,4 m | 1,5 m |

Fuori da Parigi si allinea per parti una ripresa di Bristol (13 giugno 2021 e 23 aprile 2020). Lì il laser dà 2,4 m sulla prima parte e **8,2 m sulla seconda**, contro 4,4 con la mappa sui tetti: su quella l'allineamento sembra peggiorare le cose, anche se il laser è incerto (fra due metà la risposta cambia di 2,2 m). A Ginevra, Lilla e Strasburgo si allineano altre tre riprese cucite, dove però la seconda fotografia occupa meno del 15% del riquadro e segue la prima. Non sono nelle tabelle, perché il laser giudica la ripresa intera e non ogni sua parte.

Sulla seconda di Parigi il guadagno resta incerto: in una prova precedente, misurando dove il programma appoggiava davvero la mappa, lo scarto era di 2,0 m e non di 9. Prima di dividerle, le due riprese ritrovavano il 45 e il 59% dei tetti.

Cosa non funziona, o non cambia:
- **Le altezze non migliorano.** A Parigi l'errore tipico scende da 2,4 a 1,8 m in un conto di prova su riprese preparate a parte, ma nel programma sale da 2,1 a 2,3 m (280 edifici). Le proporzioni fra gli edifici sono le stesse (1,4 m di errore in entrambi i casi, con la scala vera): cambia solo la scala comune, che è incerta del 10%. Dividere serve a mettere a posto il suolo e i tetti, non a misurare meglio.
- **Non sempre le parti trovano conferma.** Ad Anversa, Manchester, Basilea e Birmingham almeno una parte non ritrova abbastanza tetti, e a Bristol succede in una ripresa su due. Tenerle divise lo stesso ad Anversa portava l'errore delle altezze da 1,9 a 3,3 m. Quando succede il conto si rifà con la ripresa intera, e il risultato torna identico a prima.
- **Le parti sotto il 15% del riquadro** (Nizza, Danzica) sono troppo piccole per misurarle e seguono la fotografia al centro.
- **Lungo la cucitura** le due fotografie, spostate ciascuna del suo scarto, lasciano una striscia di qualche metro dove si sovrappongono o si ripetono.

Nel programma vero:
- **Lione**, ripresa del 9 agosto 2025: il suolo passa da 2,6 a 2,2 m dalla mappa con la parallasse. È un guadagno piccolo, perché quella ripresa è poco inclinata; col laser si arriva entro la sua precisione. L'accordo di ombre e chiome col laser resta uguale (ombre da 0,59 a 0,58, chiome da 0,47 a 0,49), e gli alberi che cadono su qualcosa di alto scendono dal 65 al 61%.
- **Parigi**, ripresa del 25 marzo 2025: 390 edifici su 701 seguono la fotografia del 10 maggio, gli altri quella del 25 marzo. Con la soglia di allora si allineavano sette riprese su otto, due delle quali per parti; quella del 2018 ritrovava il 64% dei tetti e restava com'era. Con quella di oggi si allineano tutte e nove.

Lungo la strada è emerso un difetto delle ombre tolte dalla foto: i vuoti scuri dentro un'ombra passavano per suolo al sole e spargevano macchie scure sulla via. Ora contano come ombra. A Lione l'accordo delle ombre col laser sale da 0,56 a 0,59, a Parigi resta 0,56. Nel viaggio nel tempo, premere **Scorri** dall'inizio poteva svuotare la schermata: è corretto.

### Banco di prova col LiDAR

Dove un rilievo laser pubblica anche la superficie, la scheda LiDAR del Laboratorio confronta ciò che l'analisi ha letto dalla lastra con ciò che il laser ha misurato, senza cambiare nulla nel mondo: le ombre contro quelle che le forme rilevate getterebbero con quel sole, le chiome contro ciò che supera i 3 m fuori dagli edifici, le altezze fonte per fonte, e l'altezza del sole che spiega meglio le ombre. La sovrapposizione è l'area comune divisa per l'area complessiva.

Quattro riquadri di 600 m, celle di 1 m, novembre 2026:

| Luogo | Rilievo | Ombre, prima | Ombre, ora | Chiome | Sole usato, e quello che spiega meglio le ombre |
| --- | --- | --- | --- | --- | --- |
| Amsterdam | AHN | 37% | 56% | 15% | 45°, 38° |
| Parigi | IGN LiDAR HD | 33% | 54% | 28% | 39°, non determinabile |
| Londra | Environment Agency | 31% | 39% | 25% | 50°, 58° |
| Zurigo | swisstopo | 60% | 72% | 25% | 40°, 38° |

"Prima" è la maschera che chiedeva a ogni pixel d'essere più scuro dei suoi dintorni. Cosa dicono questi numeri:

- **Amsterdam.** La data dichiarata, 13 gennaio, darebbe un sole a 15°, impossibile per quelle ombre: è il caso che ha fatto nascere il controllo sulla data. Il sole letto dagli edifici, 45°, resta però sette gradi sopra quello che spiega meglio le ombre.
- **Chiome.** Fra il 15 e il 28%: una foto dall'alto in inverno o a inizio primavera non mostra gli alberi spogli che il laser vede. Non è un voto alla lettura, ma dice quanto poco ci si può fidare delle chiome fuori stagione.
- **Altezze dalle ombre.** La prima misura le dava basse ovunque, fino a −9,2 m a Zurigo. Le cause erano due. La lettura seguiva ogni raggio e si fermava al primo metro senza ombra, che fosse un'auto al sole o il tetto che la lastra inclinata stende sulla strada. E nelle vie strette l'ombra finisce contro il palazzo di fronte: quella lunghezza è la larghezza della via, non l'altezza dell'edificio, ma veniva presa per una misura. Ora l'ombra di un raggio è il tratto in prevalenza scuro, e un raggio fermato da un altro edificio dà solo un'altezza minima, che alza le stime per quartiere o per tipo quando sono più basse.

| Luogo | Letture, prima | Scarto tipico, tendenza | Letture, ora | Scarto tipico, tendenza | Contro il tetto a metà | Minime confermate dal laser |
| --- | --- | --- | --- | --- | --- | --- |
| Amsterdam | 176 | 3,2 m, −1,2 m | 156 | 3,1 m, +0,4 m | 3,6 m, +2,2 m | 107 su 130 |
| Parigi | 65 | 5,1 m, −1,9 m | 146 | 7,4 m, −4,4 m | 6,9 m, −0,7 m | 149 su 156 |
| Londra | 133 | 4,9 m, −4,6 m | 196 | 4,2 m, +0,1 m | 4,3 m, +2,3 m | 121 su 124 |
| Zurigo | 187 | 9,2 m, −9,2 m | 193 | 2,4 m, −1,8 m | 2,6 m, +0,8 m | 211 su 214 |

  Il laser misura fino al colmo, mentre un'ombra nasce dalla gronda: una prova fatta dando alla lettura le ombre del laser stesso conferma che un'ombra, da sola, misura il livello a metà del tetto. Le letture però sono tarate sugli edifici di altezza nota, e da quando le altezze dai piani comprendono tetto e basamento (voce seguente) la taratura le porta verso il colmo.

- **Altezze dai piani.** Piani × 3,2 m stava sotto il colmo in tutti i riquadri: −2,0 m a Parigi, −2,8 m a Londra, −3,2 m a Zurigo, e già −4,5 m col laser GEDI a Prati. Non è un errore di chi ha mappato: i piani contati non comprendono il tetto, il parapetto e il piano terra più alto. Su 887 edifici il colmo sta 3-4 m sopra fino a cinque piani, 2 m a sei, 1 m da sette in su; dove anche i piani del tetto sono mappati restano 2-3 m. Ora questa parte viene aggiunta quando la mappa non dice nulla del tetto, ed è dichiarata nella scheda dell'edificio.

| Luogo | Edifici | Piani × 3,2 m: scarto tipico, tendenza | Con tetto e basamento |
| --- | --- | --- | --- |
| Parigi | 369 | 2,2 m, −2,0 m | 1,4 m, −0,2 m |
| Londra | 382 | 2,9 m, −2,8 m | 2,2 m, −0,3 m |
| Zurigo | 128 | 3,4 m, −3,2 m | 1,7 m, −1,3 m |

  Quei numeri vengono dagli stessi edifici che hanno generato la correzione, quindi non la provano. La prova è stata fatta dopo, su sette riquadri di quattro città mai usate, 838 edifici interi (le parti di edificio sono escluse, perché non ricevono la correzione):

| Luogo | Edifici | Piani × 3,2 m: tendenza, scarto tipico | Con tetto e basamento |
| --- | --- | --- | --- |
| Rotterdam, centro | 72 | −2,1 m, 2,1 m | −1,1 m, 1,2 m |
| Anversa, centro | 51 | −5,4 m, 5,4 m | −2,8 m, 3,2 m |
| Anversa, sud-est | 115 | −2,6 m, 3,1 m | −0,4 m, 1,9 m |
| Lione, Presqu'île | 158 | −7,9 m, 7,9 m | −5,8 m, 5,8 m |
| Lione, riva sinistra | 256 | −4,6 m, 4,8 m | −2,7 m, 3,2 m |
| Manchester, centro | 107 | −5,8 m, 5,8 m | −3,1 m, 3,4 m |
| Manchester, sud | 79 | +0,9 m, 1,1 m | +3,9 m, 3,9 m |
| **Insieme** | **838** | **−4,7 m, 5,0 m** | **−2,3 m, 3,5 m** |

  La correzione va nel verso giusto in sei riquadri su sette e dimezza la tendenza, ma non la chiude: nei centri storici di Lione e Manchester i piani sono alti più di 4 m, mentre a sud di Manchester, dove i piani sono bassi, peggiora. Altre regole provate (piani più alti, aggiunte diverse), tarate su un gruppo di città e giudicate sull'altro, non fanno meglio sull'insieme: fra una città e l'altra l'altezza di un piano cambia più di quanto una regola sola possa seguire. Per questo l'errore dichiarato per le altezze dai piani è 3,5 m con 2,3 m di tendenza comune, quello misurato qui, e dove esiste un LiDAR conviene prendere le altezze dal laser. La misura di Prati, fatta prima, non è stata ripetuta. Ne beneficiano anche le stime per quartiere (a Zurigo da 4,5 m a 3,2 m di scarto tipico) e le letture dalle ombre, che su quegli edifici si tarano.
- **Altezza del piano per riquadro.** Dove la mappa dà altezza e piani sugli stessi edifici, almeno cinque, il riquadro tara quanto vale un suo piano e lo applica agli edifici che hanno solo i piani; con pochi esempi la stima resta vicina a 3,2 m. Tara su edifici con altezza e giudica su edifici con soli piani, quindi su gruppi diversi. Negli undici riquadri è scattata in tre:

| Luogo | Edifici tarati | Piano | Altezze dai piani: prima | Dopo |
| --- | --- | --- | --- | --- |
| Rotterdam | 14 | 3,55 m | −1,1 m, 1,2 m | −0,3 m, 0,5 m |
| Manchester, centro | 7 | 3,43 m | −3,1 m, 3,4 m | −2,0 m, 2,8 m |
| Amsterdam | 8 | 3,14 m | −0,6 m, 3,5 m | −0,6 m, 3,6 m |

  Dove l'errore è più grande, Lione e Anversa centro, la mappa non ha edifici con entrambe le informazioni, e la taratura non scatta. Le ombre non possono sostituirle: la loro pendenza è tarata proprio sulle altezze dai piani, e restituirebbero 3,2 m. La prima nota dell'indagine dice se e quanto è stato tarato il piano.
- **Altezze minime.** Un minimo deve sbagliare per difetto: usa la pendenza più bassa fra quella del sole e quella tarata. Oltre i 18 m non prova più nulla e lì si ferma: col sole alto uno scuro largo come una piazza vorrebbe dire una torre, e sono invece alberi, asfalto o un tetto scuro. Su 7.376 edifici di 39 centri europei il laser smentiva l'1% dei minimi sotto i 15 m, il 24% di quelli fra 15 e 20, il 61% fra 20 e 28 e più di nove su dieci sopra i 28: a Bruges una paninoteca risultava alta 70 m, il laser ne dà 15. Col limite il laser ne conferma 6.762 su 7.376, e nei 670 edifici che cambiano altezza l'errore medio scende da 8,9 a 4,6 m: 426 migliorano di oltre mezzo metro, 154 peggiorano, fra cui palazzi alti davvero. Il limite è stato confrontato con altri su 25 centri e verificato sugli altri 14, dove l'errore medio passa da 9,5 a 3,9 m.

- **Dominante di colore.** Le lastre di Parigi e Londra sono verdastre: l'indice di verde dell'asfalto valeva 0,14 e 0,10 contro 0,02 ad Amsterdam, e circa il 60% dei pixel passava per vegetazione, strade comprese. Ora la dominante si misura su strade e tetti mappati, che vegetazione non sono, fascia per fascia di luminosità, e si sottrae. A Parigi la vegetazione scende dal 62 al 25% della lastra, la direzione letta del sole passa da 137° a 148° (il laser indica circa 153°) e il sole letto dagli edifici da 58° a 45°.
- **Asfalto.** Sulle strade mappate la soglia d'ombra viene dall'istogramma dell'asfalto stesso, se mostra due popolazioni separate da una valle. A Londra l'asfalto al sole è scuro quanto altrove l'ombra e la soglia generale lo scambiava per ombra: con la sua, gli edifici che prendono l'altezza dall'ombra passano da uno scarto tipico di 4,6 m a 2,9 m.
- **Parigi resta il caso difficile.** Lì asfalto al sole e in ombra hanno la stessa luminosità, e la lastra è inclinata di una ventina di gradi: non c'è valle, la lastra viene dichiarata "a ombre deboli", le letture perdono fiducia e gli edifici senza altezza mappata prendono quella del quartiere (scarto tipico 3,7 m, tendenza +2,8 m) invece di quella dell'ombra (7,4 m). Le singole letture non sono migliorate. Su quella lastra nemmeno il sole che spiega meglio le ombre si può determinare: il banco di prova lo dichiara e non mette in dubbio la data per questo.

Il rilievo ha una data sua, diversa da quella della lastra: cantieri e alberi cresciuti abbassano i punteggi senza che la lettura sia sbagliata.

### La rete FLAIR contro il LiDAR

Undici riquadri: i quattro del banco di prova e i sette della verifica sui piani. Sovrapposizione delle chiome con ciò che il laser vede sopra i 3 m, prima solo fuori dai sedimi mappati e poi ad almeno 4 m da ogni edificio, dove ciò che è alto è quasi solo alberi. Il banco di prova mostra ora entrambe le misure.

| Luogo | Ripresa | Fuori dai sedimi: regole, con la rete | Lontano dagli edifici: regole, con la rete |
| --- | --- | --- | --- |
| Amsterdam | gennaio | 13%, 19% | 14%, 22% |
| Parigi | marzo | 22%, 21% | 27%, 29% |
| Londra | agosto | 20%, 19% | 23%, 25% |
| Zurigo | marzo | 20%, 20% | 22%, 23% |
| Rotterdam | gennaio | 7%, 7% | 8%, 8% |
| Anversa, centro | marzo | 20%, 18% | 23%, 24% |
| Anversa, sud-est | marzo | 23%, 23% | 26%, 29% |
| Lione, Presqu'île | agosto | 28%, 28% | 32%, 47% |
| Lione, riva sinistra | agosto | 34%, 39% | 42%, 54% |
| Manchester, centro | aprile | 13%, 10% | 15%, 16% |
| Manchester, sud | aprile | 12%, 11% | 13%, 13% |

- **Lontano dagli edifici la rete non fa mai peggio** e fa molto meglio d'estate: a Lione da 32 a 47% e da 42 a 54%. La precisione cresce quasi ovunque: ciò che chiama albero di solito lo è.
- **Fuori dai sedimi** il guadagno di Amsterdam e Lione convive con perdite di 1-3 punti in sei riquadri. Vicino ai muri il laser conta come "alto" anche gronde, sedimi spostati e la pendenza della ripresa, e la rete toglie chiome che le regole avevano messo proprio lì. Non abbiamo modo di dire quale delle due misure abbia ragione caso per caso.
- **Da sola la rete non basta.** È addestrata su foto aeree francesi da aprile a novembre e non vede gli alberi spogli: a Zurigo, a marzo, ne trovava il 5%. Per questo si aggiunge alle regole invece di sostituirle.
- **La regola sulla stagione è stata scelta dopo aver visto questi numeri.** Togliendo le chiome dove la rete vede asfalto anche d'inverno, Rotterdam e Anversa perdevano 2-4 punti, perché un ramo spoglio lascia vedere la strada sotto. Togliendole mai, Lione perdeva il guadagno estivo. La regola ha una ragione fisica, ma è tarata su questi undici riquadri e non è stata provata altrove.
- **Gli alberi individuati calano** da un terzo alla metà: la rete toglie chiome sulle strade in ombra. Se siano alberi falsi tolti o veri persi non è stato misurato.
- **Ombre e altezze non cambiano:** la rete tocca solo chiome e prato.

## MapTilesDownloader

La scheda **Scarichi** dell'Atlante riprende le funzioni di [MapTilesDownloader](https://github.com/AliFlux/MapTilesDownloader) (MIT), riscritte in Node: riquadro, fonte, zoom, MBTiles, cartella `z/x/y`, mosaico PNG con world file e fonti personali con `{x} {y} {z} {quad}`. Gli output finiscono in `data/downloads`, ognuno con un `provenienza.json`.

La vecchia fonte Carto ora richiede una chiave: è stata sostituita con Esri grigio chiaro. Non sono preimpostati Google e Bing: i loro termini vietano lo scarico fuori dalle API ufficiali. Il campo per le fonti personali accetta qualunque modello; la responsabilità di rispettarne i termini è di chi lo aggiunge. OpenStreetMap è limitato a 250 tessere per lavoro come chiede la sua policy. Le fonti personali stanno in `data/sources.json`: se lo modifichi a mano e diventa non valido, l'Atlante lo segnala, le fonti preimpostate restano disponibili e il file non viene sovrascritto finché non lo correggi.

## Fonti e licenze

AHN, IGN LiDAR HD, Environment Agency, swisstopo, Digitaal Vlaanderen, Geobasis NRW, GUGiK e USGS 3DEP per i rilievi laser. La griglia OSTN15 di Ordnance Survey (© Crown copyright, licenza BSD), servita dal progetto PROJ, per le coordinate britanniche. Esri World Imagery e Wayback, Sentinel-2 cloudless di EOX, OpenStreetMap (ODbL), Mapzen Terrain Tiles su AWS, Open-Meteo, Nominatim, Copernicus Sentinel e Copernicus DEM (ESA), NASA GIBS, CMR, FIRMS, Harmony, GEDI e NASADEM (LP DAAC), il geoide EGM96 della NGA servito dal progetto PROJ, Element 84 Earth Search, OpenWeather, Panoramax, Wikimedia Commons e Wikipedia (le foto e i testi mantengono autore e licenza, mostrati accanto). L'altezza degli alberi viene da CHMv2: Meta and World Resources Institute (WRI), 2026, *Version 2 High Resolution Canopy Height Maps (CHMv2)*, licenza CC BY 4.0, immagini di partenza © 2016 Vantor ([articolo](https://arxiv.org/abs/2603.06382)). La rete di segmentazione facoltativa è [FLAIR-INC RGB 15 classi](https://huggingface.co/IGNF/FLAIR-INC_rgb_15cl_resnet34-unet) dell'IGN (Institut national de l'information géographique et forestière), con pesi sotto Licence Ouverte Etalab 2.0; non è inclusa nel repository. Ogni fonte mantiene i propri termini d'uso: sono pensate per un uso personale e di ricerca, non per la ridistribuzione.

## Struttura

```
server/       proxy e cache tessere, Wayback, OSM, carta delle chiome, meteo, dati della Terra, NASA, chiavi, scarichi, salvataggi, rete di segmentazione
src/core/     geodesia, sole e luna, archeoastronomia, rilievo, API, tipi
src/vision/   fotolettura della lastra, alberi confrontati con la carta delle chiome, lettura multi-data, altezze da ombre e parallasse, rilievo laser posato nel mondo, banco delle ombre (codice puro) e filtri
src/atlas/    Atlante, Studio, ripresa manuale
src/field/    caricamento del campo, strumenti, laboratorio, indagine, fascicolo, vie, viaggio nel tempo, foto
src/world/    motore: terreno, edifici, vegetazione, cielo, nuvole, post-processing, collisioni, audio, strumenti in mano, misure nel mondo, corpo e mani scolpiti
tests/        scene sintetiche di cui si conosce la verità, formule meteo e geodetiche, misure e strumenti
tools/        conversione una tantum della rete FLAIR in ONNX
deploy/       unità systemd
docs/         schermate
data/         cache, indagini, scarichi, cestino e modelli (creata al primo avvio, non versionata)
```

Tecnologie: Node con TypeScript nativo e `node:sqlite` sul server; React 19, MapLibre e Vite nell'Atlante; un motore proprio su three.js r188 sul campo, in due versioni (WebGPU e WebGL2), con ombre a cascate, cielo e nuvole volumetriche, facciate in rilievo, post-processing e collisioni; `three-gpu-pathtracer` per lo studio della luce; `geotiff`, `h5wasm` e `sharp` per i dati; `proj4` per le proiezioni nazionali; `onnxruntime-node`, facoltativo, per la rete di segmentazione.

## Limiti noti

- Non c'è autenticazione: il server ascolta solo su `127.0.0.1`, e per aprirlo in rete serve un proxy con password.
- Sotto gli alberi il suolo prende il colore delle chiome, perché la lastra lì mostra quelle: un vialetto alberato appare scuro e verdastro. Le piazze che la mappa dà per pavimentate fanno eccezione, nel motore WebGPU.
- La grana del suolo da vicino è una sola per tipo di fondo: l'asfalto di Roma e quello di Amsterdam sono uguali, e i cubetti hanno ovunque la stessa misura.
- Non esistono interni: gli edifici si vedono da fuori e si sale sui tetti, non si entra.
- Le facciate sono procedurali, non fotografate. Il satellite vede solo i tetti. La foto proiettata le copre solo vicino al punto di scatto e non calcola chi nasconde cosa: persone e auto finiscono stese a terra, e l'allineamento va ritoccato a mano.
- Chiese e torri senza dati nella mappa e senza rilievo laser hanno un corpo presunto dalla pianta e nessun campanile, anche dove c'è.
- Automobili e persone restano dipinte nella lastra.
- Oltre il riquadro c'è solo uno sfondo: ripresa via via meno nitida, edifici con altezze in gran parte stimate e tetti semplificati, nessun albero (vedi [La città attorno](#la-città-attorno)). Oltre 2,5 km dal centro non ci sono edifici.
- Dove SRTM ha già registrato una struttura massiccia, come le piramidi di Giza, il rilievo e l'edificio mappato si sovrappongono.
- Le altezze lette dalle ombre risentono dell'inclinazione del satellite e di ciò su cui cade l'ombra: sono stime, e la scheda ne riporta l'attendibilità. Misurano il livello della gronda, non il colmo. Dove asfalto al sole e in ombra non si distinguono, come nel riquadro di Parigi, lo scarto tipico supera i 7 m: la lastra viene segnalata e quelle letture non decidono l'altezza dell'edificio.
- Lo spostamento della mappa rispetto al rilievo si corregge solo se è comune a tutto il riquadro: una sagoma sbagliata per conto suo resta letta dove sta. Gli edifici larghi due o tre metri possono prendere l'altezza del muro accanto.
- Ombre e parallasse vuole almeno quattro fotografie satellitari diverse per le altezze e tre per il suolo: fra venticinque centri con un rilievo laser, venti ne avevano quattro e ventuno tre. Non legge i tetti sotto i 90 m² né quelli a meno di 21 m dal bordo del riquadro, dà un'altezza sola per sagoma, e la sua scala porta un errore di circa il 10% comune a tutti gli edifici. Dove gli edifici a gradoni sono molti, come a Leeds, si rifiuta. Il giudizio che dà di sé può però sbagliare: accetta altezze fuori di 3,0 m a Tolone, di 2,6 m a Perpignan e di 2,0 m a Clermont-Ferrand.
- L'allineamento a terra vuole una ripresa con una sola geometria, o cucita da fotografie che i tetti confermano una per una. Le altre restano appoggiate ai tetti, col suolo qualche metro fuori posto. Il programma lo propone da solo alla prima apertura, solo se la ripresa aperta è fra quelle confrontate. La misura legge un quadrato di al massimo 800 m di lato attorno a te: se fuori da lì il riquadro mostra un'altra fotografia, la ripresa non si allinea. I contorni e le date vengono da Esri, che a volte risponde in un minuto o non risponde: senza contorni la ripresa conta come una sola ma le si chiede di più, senza data non si confronta, e la scheda dice l'una e l'altra cosa. Il laser non allinea le riprese cucite.
- La datazione degli edifici può sbagliare con alberi e cantieri, e sul Colosseo non esiste una verità di confronto: ogni voce riporta la certezza e va controllata a occhio. Gli scatti con la sola data di pubblicazione non contribuiscono.
- Il banco delle ombre si confonde dove altri edifici o alberi proiettano ombra sulla stessa zona.
- La rete FLAIR è addestrata in Francia su foto aeree a 0,2 m da aprile a novembre: su riprese satellitari, altrove e d'inverno vede meno, e la sua combinazione con le regole è tarata su undici riquadri europei.
- Le anomalie della vegetazione lavorano a 10 m per pixel: mostrano solo tracce grandi, e la causa va verificata.
- GEDI passa a strisce: un riquadro piccolo può ricevere poche impronte o nessuna, e solo un terzo circa è di buona qualità in città. Non copre oltre 51,6° di latitudine.
- Il terreno sotto le città sta più in alto della strada, fino a 12 m nei riquadri confrontati col rilievo aereo: il modello del terreno è in parte una superficie, sollevata dagli isolati. La forma resta giusta entro 1-2 m, il livello no. Lo correggono il terreno del rilievo laser, dove esiste, o il suolo visto da GEDI o da ICESat-2 riportato al geoide. ICESat-2 copre tutto il globo, ma su un riquadro piccolo può non avere nessuna traccia (Lione).
- ICESat-2 e gli altri prodotti NASA del catalogo vengono solo elencati.
- Le guglie sottili risultano basse nel LiDAR: la Domtoren misura 106,8 m su 112,3, Salisbury 100,3 su 123. Le tracce del rilievo locale includono filari, fossi e opere moderne, e vanno guardate.
- La ricerca della foto copre al massimo il riquadro più 10 km, e le nuvole a volte ingannano la linea del cielo.
- Nel viaggio nel tempo cambia solo il suolo: edifici e alberi restano quelli ricostruiti, salvo gli edifici datati dalla lettura delle riprese.
- Gli alberi restano una delle letture più deboli: con la carta delle chiome l'errore tipico è di circa 3 m, e uno su dieci sbaglia di oltre 7. La carta è del 2016–2020: un albero piantato o tagliato dopo non torna, e la rete che l'ha fatta confonde a volte un tetto con una chioma. La correzione col laser GEDI poggia sulla cima più alta in un disco di 25 m.
- Sulla macchina di sviluppo NVK non espone ray tracing: lo studio della luce gira nel frammento WebGL2.

## Licenza

Sestante è software libero, distribuito secondo i termini della [GNU General Public License versione 3](LICENSE). Copyright © 2026 Indrid Cold.

La licenza copre il codice, non i dati: le immagini satellitari, le mappe e i modelli che Sestante scarica restano dei rispettivi proprietari, con i termini elencati in [Fonti e licenze](#fonti-e-licenze). Anche le dipendenze mantengono le proprie licenze, tutte compatibili con la GPLv3.
