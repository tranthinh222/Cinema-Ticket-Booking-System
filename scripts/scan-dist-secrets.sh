#!/usr/bin/env bash
# Fail if the built SPA bundle contains strings that look like secrets.
# VITE_* variables are embedded into the client bundle, so they must never hold secrets.
set -euo pipefail

DIST_DIR="${1:-client/dist}"

if [ ! -d "$DIST_DIR" ]; then
  echo "Directory '$DIST_DIR' not found. Build the client first." >&2
  exit 1
fi

PATTERNS=(
  '-----BEGIN [A-Z ]*PRIVATE KEY-----'            # PEM private keys
  'eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}'  # JWTs
  'postgres(ql)?://[^:/[:space:]"]+:[^@[:space:]"]+@' # DB URLs with credentials
  'AKIA[0-9A-Z]{16}'                              # AWS access keys
  'gh[pousr]_[A-Za-z0-9]{36}'                     # GitHub tokens
  'sk_(live|test)_[A-Za-z0-9]{16,}'               # Stripe secret keys
  'xox[baprs]-[A-Za-z0-9-]{10,}'                  # Slack tokens
  'SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}'      # SendGrid API keys
  '(JWT|SMTP|DB|DATABASE|HMAC|API)_[A-Z_]*(SECRET|PASSWORD|PASS|KEY)' # server-side env var names
)

found=0
for pattern in "${PATTERNS[@]}"; do
  if matches=$(grep -rnoE -- "$pattern" "$DIST_DIR"); then
    echo "Possible secret found (pattern: $pattern):"
    echo "$matches" | cut -c1-200
    found=1
  fi
done

if [ "$found" -ne 0 ]; then
  echo "Secret scan failed: remove secrets from client code and VITE_* variables." >&2
  exit 1
fi

echo "No secrets found in $DIST_DIR."
