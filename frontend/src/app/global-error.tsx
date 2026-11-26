"use client";

export default function GlobalError({ reset }: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          background: "#09090b",
          color: "#f4f4f5",
          fontFamily: "Arial, sans-serif",
        }}
      >
        <main
          style={{
            display: "grid",
            minHeight: "100vh",
            placeItems: "center",
            padding: "24px",
            textAlign: "center",
          }}
        >
          <section
            aria-labelledby="global-error-title"
            style={{
              boxSizing: "border-box",
              width: "100%",
              maxWidth: "520px",
              padding: "32px",
              border: "1px solid #27272a",
              borderRadius: "16px",
              background: "#18181b",
            }}
          >
            <p
              style={{
                color: "#60a5fa",
                fontSize: "12px",
                fontWeight: 700,
                letterSpacing: "0.2em",
                textTransform: "uppercase",
              }}
            >
              Atlas Factory OS
            </p>
            <h1 id="global-error-title">Atlas could not be opened</h1>
            <p style={{ color: "#a1a1aa", lineHeight: 1.6 }} role="alert">
              A system error interrupted this page. Try again or return to the
              dashboard.
            </p>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "center",
                gap: "12px",
                marginTop: "24px",
              }}
            >
              <button
                onClick={reset}
                style={{
                  cursor: "pointer",
                  border: 0,
                  borderRadius: "10px",
                  background: "#2563eb",
                  color: "white",
                  padding: "12px 20px",
                  fontWeight: 700,
                }}
                type="button"
              >
                Try again
              </button>
              <a
                href="/dashboard"
                style={{
                  border: "1px solid #3f3f46",
                  borderRadius: "10px",
                  color: "#e4e4e7",
                  padding: "12px 20px",
                  textDecoration: "none",
                }}
              >
                Go to dashboard
              </a>
            </div>
          </section>
        </main>
      </body>
    </html>
  );
}
