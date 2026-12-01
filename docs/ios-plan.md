# QuickLog iOS: Plan

Stand: 2026-12-01 · Status: Entwurf, nichts davon ist gestartet.

## Ziel

Native iOS App in SwiftUI, öffentlich im App Store, für alle Trader, mit einem kostenpflichtigen Teil.
Pflichtfunktionen über die PWA hinaus: **Widgets** und **Alarme**. Kein Zeitdruck.

## Was feststeht (Fakten)

- Die Geldrechnung existiert und ist abgesichert: `app.js` plus 338 Rechentests in
  `test/sizing.test.mjs`, darunter die echten Trades T66, T67 und T68 aus dem Journal.
- Die PWA läuft öffentlich auf GitHub Pages und bleibt während des ganzen Projekts dein Werkzeug.
- iOS Apps baut und signiert man mit Xcode auf einem Mac. Dieser Cloud Container läuft auf Linux:
  Hier kann ich Swift Logik schreiben und testen (Swift gibt es für Linux), aber keine App bauen,
  keine Oberfläche ansehen und nichts in TestFlight laden.
- Digitale Bezahlfunktionen in iOS Apps laufen über Apples In App Purchase (StoreKit). Apple behält
  15 % im Small Business Program, sonst 30 %.
- Wer in der EU Apps verkauft, muss im App Store als Händler („Trader“) auftreten. Name, Adresse,
  Telefon und E-Mail werden dann im Store öffentlich angezeigt.
- Widgets aktualisieren sich nur nach einem Zeitbudget von iOS (einige Dutzend Mal pro Tag), nicht
  live. Ein Widget mit Tickpreisen ist nicht möglich.
- Ein Preisalarm, der auch bei geschlossener App zuverlässig auslöst, braucht einen Server, der die
  Preise beobachtet und eine Push Nachricht schickt. iOS lässt eine App im Hintergrund nicht
  verlässlich laufen.

## Annahmen (prüfen, bevor wir sie verbauen)

- **A1** Mit „Iron Forge“ meinst du ein bestehendes, bezahltes Apple Developer Konto. Offen: hast
  du einen Mac mit aktuellem Xcode?
- **A2** Kraken Public API darf in einer kommerziellen App genutzt werden. Bedingungen lesen.
- **A3** Twelve Data: Der kostenlose Plan ist für eigene Nutzung gedacht. Für zahlende Nutzer
  braucht es einen kommerziellen Plan oder eine andere Quelle. Kosten offen.
- **A4** FX und Indexkurse (US100, US500) gibt es nicht frei für kommerzielle Apps. Ohne bezahlte
  Quelle können Alarme nur für Krypto zuverlässig laufen.
- **A5** „FTMO“ als Name in der App ist eine fremde Marke. Plan: Presets neutral benennen
  („Prop firm MT5 CFD“), Kontraktgrößen bleiben gleich und editierbar.

## Entscheidungen, die du treffen musst

| Nr | Frage | Meine Empfehlung |
|---|---|---|
| E1 | Was kostet Geld, was ist gratis? | Sizer und Log gratis, Widgets, Alarme und Sync im Abo |
| E2 | Alarme: Preisalarme (Server nötig) oder Erinnerungen (Session Start, News, Tageslimit) ohne Server? | Erst Erinnerungen ohne Server, Preisalarme später als eigene Etappe |
| E3 | Neues Repo für die App oder in QuickLog? | Neues privates Repo `QuickLog-iOS`, die Testvektoren werden geteilt |
| E4 | Sync zwischen Geräten | iCloud (CloudKit), kein eigener Server, keine Kosten |
| E5 | Erfolgsmessung | Etappe 2: du nutzt zwei Wochen nur die App. Nach Launch: zahlende Nutzer nach 3 Monaten, Zahl legst du fest |

## Etappen

Jede Etappe hat ein „Fertig, wenn“. Ohne erfülltes Kriterium beginnt die nächste nicht.

### Etappe 0: Klären (kein Code)
- A1 bis A5 prüfen, E1 bis E5 entscheiden, App Namen prüfen (Store und Marke).
- **Fertig, wenn:** alle Annahmen bestätigt oder ersetzt sind und E1 bis E5 entschieden sind.

### Etappe 1: Rechenkern in Swift (geht komplett hier im Container)
- Swift Paket `QuickLogCore` ohne Oberfläche: `parseNum` inklusive Bänder, Presets,
  `contractValueFor`, `calcSize`, `roundVol`, `sizeChecks`, `splitPlan`, `rTargets`.
- **Testvektoren statt Abschreiben:** Die bestehenden JS Tests schreiben Eingaben und erwartete
  Ergebnisse in eine JSON Datei. Swift und JavaScript prüfen gegen dieselbe Datei. So rechnen
  PWA und App beweisbar gleich, auch nach künftigen Änderungen.
- **Fertig, wenn:** alle Vektoren in Swift grün sind, inklusive T66 bis T68, und die CI beide
  Seiten prüft.

### Etappe 2: Sizer App für dich (TestFlight, nur du)
- SwiftUI Oberfläche nur für den Sizer: Konto, Instrument, Risiko, Entry, SL, TP, Partial Split,
  R Ziele. Dunkles Design nach Apples Vorgaben, nicht als Kopie der PWA.
- Du baust auf dem Mac, ich schreibe den Code im Repo.
- **Fertig, wenn:** du zwei Wochen lang jeden Trade mit der App statt der PWA gesized hast.
- **Abbruch, wenn:** du nach zwei Wochen trotzdem zur PWA greifst. Dann zuerst klären, warum,
  bevor weitergebaut wird.

### Etappe 3: Trade Log, Export, Sync
- Log lokal (SwiftData), CSV Export über das Teilen Menü (generisch, nicht dein Sheet Layout),
  optional dein Sheet Format als Vorlage. iCloud Sync.
- **Fertig, wenn:** ein Trade auf dem iPhone auf einem zweiten Gerät erscheint und der CSV Export
  sauber in Google Sheets und Excel öffnet.

### Etappe 4: Widgets
- Kandidaten: verbleibendes Tageslimit und Drawdown (Prop Firm Regeln), R heute und diese Woche,
  letzter Trade. Werte aus dem lokalen Log, kein Server.
- **Fertig, wenn:** die Widgets nach einem neuen Trade innerhalb des iOS Budgets stimmen.

### Etappe 5: Alarme ohne Server
- Lokale Benachrichtigungen: Session Start, eigene Uhrzeiten, „Tageslimit zu 80 % verbraucht“.
- **Fertig, wenn:** die Alarme bei geschlossener App pünktlich kommen.

### Etappe 6: Bezahlung und Recht
- StoreKit 2 Abo, Paywall, Testzeitraum. Datenschutzerklärung, Impressum, Haftungshinweis
  („keine Anlageberatung, Ergebnisse in MT5 prüfen“), Händlerangaben für die EU.
- **Fertig, wenn:** ein Testkauf in der Sandbox die Abo Funktionen freischaltet und alle Texte
  online sind.

### Etappe 7: Beta und Store
- TestFlight mit 10 bis 20 fremden Tradern, Rückmeldungen einarbeiten, App Review.
- **Fertig, wenn:** die App im Store ist.

### Etappe 8 (optional): Preisalarme mit Server
- Kleiner Server (zum Beispiel Cloudflare Worker mit Zeitplan) beobachtet Preise und schickt
  Push Nachrichten über Apple (APNs). Nur mit lizenzierter Datenquelle (A3, A4).
- **Fertig, wenn:** ein Alarm bei geschlossener App innerhalb einer Minute nach Kursberührung kommt.

## Risiken

- **Falsche Lots bei Fremden:** Größtes Risiko. Abgesichert durch die geteilten Testvektoren und
  den Hinweis, Kontraktgrößen in MT5 zu prüfen (MT5 Check bleibt drin).
- **Marktdaten Kosten:** können Preisalarme unwirtschaftlich machen. Deshalb Etappe 8 optional.
- **Zwei Codestände:** PWA und App laufen auseinander. Gegenmittel: dieselben Testvektoren, und
  neue Funktionen zuerst im Kern.
- **Projekt statt Trading:** Die App ist ein Nebenprojekt. Jede Etappe muss dir beim Traden nützen,
  sonst wird sie gestrichen.
