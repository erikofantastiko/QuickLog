# QuickLog iOS: Entscheidung

Stand: 2026-12-01

## Entscheidung

QuickLog bleibt eine **PWA** (Installation über Safari: Teilen, „Zum Home Bildschirm“).
Keine native SwiftUI App. **Capacitor** bleibt als Option offen.

Grund: Eine öffentliche native App mit Bezahlung, Widgets und Preisalarmen bringt Pflichten und
Kosten mit, die den Nutzen für das eigene Trading übersteigen. Dazu zählen In App Kauf, die
öffentlichen EU Händlerangaben, Datenschutz und Haftung, ein Server für Alarme und lizenzierte
Kursdaten.

## Falls Capacitor später kommt: was vorher klar sein muss

Capacitor packt die bestehende Web App (`index.html`, `app.js`, `styles.css`) in eine iOS Hülle.
Die Rechnung und die Tests bleiben dieselben.

- **App Review:** Apple lehnt reine Webseiten in einer Hülle ab (Richtlinie 4.2, „minimum
  functionality“). Die App braucht echten Mehrwert gegenüber der Webseite, zum Beispiel lokale
  Benachrichtigungen, Haptik, Teilen Menü oder ein Widget. Ein Widget muss trotzdem in Swift
  geschrieben werden, Capacitor kann das nicht.
- **Bauen:** Dafür braucht es einen Mac mit Xcode oder einen Cloud Build Dienst (kostet). Dazu kommt
  ein Apple Developer Konto.
- **Nur für dich:** Soll die App nur auf deinem eigenen iPhone laufen, reicht TestFlight oder eine
  Entwicklerinstallation. Dann entfällt App Review, und 4.2 spielt keine Rolle.
- **Für andere:** Dann gelten wieder die Punkte oben (Marke „FTMO“ in den Presets, generischer
  Export statt Sheet Layout, Datenschutz, Haftungshinweis).

## Auslöser, das Thema wieder aufzumachen

- Die PWA kann etwas nicht, das du beim Traden wirklich brauchst (zum Beispiel ein Widget für das
  Tageslimit), oder
- andere Trader fragen konkret nach einer App.
