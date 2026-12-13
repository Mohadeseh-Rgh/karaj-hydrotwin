# Karaj HydroTwin DT54 — protected research deployment

This configuration deploys the **read-only research replay** dashboard, not a live discharge forecasting service. The slim runtime contains historical forecast summaries (not observed target values), meteorological archive, terrain and research diagnostics. Treat the archive as restricted until its publication rights are verified. No raw hydrometry workbook, weights or full expert sample distributions are included.

## Deploy on an authorized Linux server
1. Extract the private DT54 deployment package into a directory with Docker and Compose installed.
2. Point an authorized DNS domain to that server; permit inbound TCP 80/443. Set `KAHT_DOMAIN` to the actual hostname.
3. Copy `.env.example` to `.env`, set `KAHT_USER`, generate a unique random password (for example `openssl rand -hex 32`), and restrict the file with `chmod 600 .env`.
4. Run `docker compose up --build -d`. Check `docker compose ps` and `docker compose logs`. Visit `https://<your-domain>/monitoring-dashboard` and sign in.
5. The API container exposes only an internal port; Caddy terminates HTTPS and obtains a certificate when DNS/network conditions permit. Check HTTPS and the readiness gate before allowing access. Never send Basic authentication over a public HTTP connection.

The supplied configuration was **not built with Docker** in Colab because the runtime has no Docker daemon. Native Python, local verified TLS, password authentication, 52 tests, and browser rendering passed in Colab. Do not confuse the temporary self-signed TLS smoke test with public certificate issuance. No production host is configured. Public GitHub Pages (static R11) is distinct from this protected service.

The slim service serves 50,680 exact archived summaries, omits full samples, and disables the external distribution-submission endpoint. No live discharge, joint-week probability, automatic alerts, or automatic retraining. Missing data and unsupported dates remain blocked. The API schema is available to authenticated users at /openapi.json; CDN-dependent Swagger UI is disabled.

Security controls: required non-placeholder secret, Basic authentication, read-only requests, host allowlist, response security headers and no-store, internal API networking, non-root container, dropped Linux capabilities. This is not a penetration-tested deployment. Rotate credentials, review access logs and dependency vulnerabilities, and configure rate limits/backups as appropriate. Do not commit .env or runtime data to public repositories.
