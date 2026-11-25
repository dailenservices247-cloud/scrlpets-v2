"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

// Catches errors thrown by the root layout itself (error.tsx can't).
// Must render its own <html>/<body>.
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          display: "grid",
          placeItems: "center",
          minHeight: "100dvh",
          padding: 16,
          backgroundColor: "#2a2a2d",
          color: "#efede5",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: 420,
            textAlign: "center",
            padding: 28,
            borderRadius: 16,
            backgroundColor: "#3a3b3d",
            border: "1px solid #4a4b4d",
          }}
          data-testid="app-global-error"
        >
          <p
            style={{
              margin: 0,
              fontSize: 11,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#a9a9a4",
            }}
          >
            Scrlpets
          </p>
          <h1 style={{ margin: "8px 0 0", fontSize: 24, fontWeight: 400 }}>
            Something went wrong
          </h1>
          <p style={{ margin: "10px 0 0", fontSize: 14, color: "#a9a9a4" }}>
            Scrlpets hit an unexpected error. Try reloading the page.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: 20,
              minHeight: 44,
              padding: "0 20px",
              borderRadius: 12,
              border: "none",
              backgroundColor: "#7e303a",
              color: "#f3cdd3",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
