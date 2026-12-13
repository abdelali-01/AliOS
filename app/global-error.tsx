"use client";

import { t } from "@/lib/i18n";

/**
 * The last resort, when even the app's frame failed. It replaces the whole
 * document, so it brings its own minimal markup and colours.
 */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", background: "#0f0e1a", color: "#f2f0fa", fontFamily: "system-ui, sans-serif" }}>
        <main role="alert" style={{ maxWidth: 360, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>{t("errors.app.title")}</h1>
          <p style={{ margin: "0 0 20px", opacity: 0.75, lineHeight: 1.5 }}>{t("errors.app.body")}</p>
          <button
            type="button"
            onClick={reset}
            style={{ minHeight: 44, padding: "0 20px", borderRadius: 12, border: 0, background: "#7c6cf2", color: "white", fontSize: 15, fontWeight: 600, cursor: "pointer" }}
          >
            {t("common.tryAgain")}
          </button>
        </main>
      </body>
    </html>
  );
}
