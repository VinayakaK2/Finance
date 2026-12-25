#!/usr/bin/env bash
# ==============================================================================
# Secret & Credential Leak Scanner (Repo + Optional Next.js `.next/` Bundle)
# ==============================================================================
# Scans Git-tracked & non-ignored working-tree files for accidentally committed
# Supabase keys, JWTs, API tokens, private keys, hardcoded remote DB URIs, or
# real secret assignments. NEVER prints full secret values.
#
# Usage:
#   ./scripts/verify_secrets.sh                  # Scan repo working tree
#   ./scripts/verify_secrets.sh --next-build     # Also scan frontend/.next/
#   ./scripts/verify_secrets.sh path/to/dir ...  # Also scan extra directories
# ==============================================================================
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCAN_NEXT="false"
EXTRA_PATHS=()

for arg in "$@"; do
  if [[ "${arg}" == "--next-build" ]]; then
    SCAN_NEXT="true"
  else
    EXTRA_PATHS+=("${arg}")
  fi
done

FINDINGS=0

report_finding() {
  local label="$1"
  local file="$2"
  local line_no="$3"
  echo "SECRET_CHECK_FAIL [${label}] ${file}:${line_no} (value redacted)" >&2
  FINDINGS=$((FINDINGS + 1))
}

cd "${REPO_ROOT}"

# 1. Fail if any real `.env` file (other than `.env.example`) is tracked in Git.
TRACKED_ENVS="$(git ls-files | grep -E '(^|/)\.env($|\.)' | grep -vE '(^|/)\.env\.example$' || true)"
if [[ -n "${TRACKED_ENVS}" ]]; then
  while IFS= read -r f; do
    [[ -z "${f}" ]] && continue
    echo "SECRET_CHECK_FAIL [tracked-env-file] ${f}" >&2
    FINDINGS=$((FINDINGS + 1))
  done <<< "${TRACKED_ENVS}"
fi

# 2. Collect candidate text files (skip self, binary images/fonts, and docs mentioning prefixes in backticks only where matched safely).
CANDIDATE_LIST="$(mktemp)"
trap 'rm -f "${CANDIDATE_LIST}"' EXIT

git ls-files --cached --others --exclude-standard | while IFS= read -r path; do
  [[ ! -f "${path}" ]] && continue
  case "${path}" in
    scripts/verify_secrets.sh) continue ;;
    *.png|*.jpg|*.jpeg|*.webp|*.gif|*.ico|*.woff|*.woff2|*.ttf|*.pdf|*.zip) continue ;;
  esac
  printf '%s\n' "${path}"
done > "${CANDIDATE_LIST}"

# Regex checks on candidate files (never echo matched secret line!).
run_pattern_check() {
  local label="$1"
  local regex="$2"
  local ignore_regex="${3:-}"

  local matches
  if command -v rg >/dev/null 2>&1; then
    matches="$(xargs -r -d '\n' rg -n --no-heading -e "${regex}" < "${CANDIDATE_LIST}" 2>/dev/null || true)"
  else
    matches="$(xargs -r -d '\n' grep -nE -- "${regex}" < "${CANDIDATE_LIST}" 2>/dev/null || true)"
  fi

  if [[ -n "${ignore_regex}" && -n "${matches}" ]]; then
    matches="$(printf '%s\n' "${matches}" | grep -vE "${ignore_regex}" || true)"
  fi

  if [[ -n "${matches}" ]]; then
    while IFS= read -r m; do
      [[ -z "${m}" ]] && continue
      local file line_no
      file="$(printf '%s' "${m}" | cut -d: -f1)"
      line_no="$(printf '%s' "${m}" | cut -d: -f2)"
      report_finding "${label}" "${file}" "${line_no}"
    done <<< "${matches}"
  fi
}

# Known token/key prefixes with realistic payload length
run_pattern_check "supabase-secret-key" 'sb_secret_[A-Za-z0-9_-]{12,}'
run_pattern_check "supabase-publishable-key" 'sb_publishable_[A-Za-z0-9_-]{12,}'
run_pattern_check "supabase-pat" 'sbp_[A-Za-z0-9_-]{16,}'
run_pattern_check "jwt-token" 'eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}'
run_pattern_check "github-token" '(ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|ghs_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})'
run_pattern_check "resend-api-key" 're_[A-Za-z0-9_]{20,}'
run_pattern_check "aws-access-key" 'AKIA[0-9A-Z]{16}'
run_pattern_check "private-key-block" '-----BEGIN (RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----'
run_pattern_check "age-secret-key" 'AGE-SECRET-KEY-1[A-Z0-9]{20,}'

# Remote PostgreSQL URI with non-placeholder password
run_pattern_check \
  "remote-postgres-uri-with-password" \
  'postgres(ql)?(\+[a-z0-9]+)?://[^:@/\s]+:[^@/\s<]{6,}@[^/\s]+' \
  '(@(localhost|127\.0\.0\.1|db|postgres)(:|/|$)|<[^>]+>|\$\{|YOUR_|your-|example\.com)'

# Non-placeholder hardcoded secret env assignments outside safe template docs
run_pattern_check \
  "hardcoded-secret-assignment" \
  '(SESSION_SECRET_KEY|CSRF_SECRET_KEY|BOOTSTRAP_OWNER_PASSWORD|RESEND_API_KEY|BACKUP_STORAGE_SECRET_ACCESS_KEY|SUPABASE_SECRET_KEY)=["'\'']?[A-Za-z0-9+/=_-]{16,}["'\'']?' \
  '(<[^>]+>|placeholder|example|changeme|dummy|local_test|os\.getenv|environ|sync:\s*false)'

# 3. Optional Next.js client build bundle scan (`frontend/.next/static`).
NEXT_TARGETS=()
if [[ "${SCAN_NEXT}" == "true" ]]; then
  if [[ -d "${REPO_ROOT}/frontend/.next/static" ]]; then
    NEXT_TARGETS+=("${REPO_ROOT}/frontend/.next/static")
  else
    echo "WARNING: --next-build requested, but frontend/.next/static does not exist yet." >&2
  fi
fi
NEXT_TARGETS+=("${EXTRA_PATHS[@]}")

for dir in "${NEXT_TARGETS[@]}"; do
  if [[ ! -e "${dir}" ]]; then
    echo "WARNING: Scan target does not exist: ${dir}" >&2
    continue
  fi
  echo "Scanning extra/build target: ${dir}"
  if command -v rg >/dev/null 2>&1; then
    BUILD_HITS="$(rg -n --no-heading -e '(sb_secret_[A-Za-z0-9_-]{8,}|sb_publishable_[A-Za-z0-9_-]{8,}|supabase\.co|DATABASE_URL|MIGRATION_DATABASE_URL|SESSION_SECRET_KEY|CSRF_SECRET_KEY|postgres(ql)?://[^:@/\s]+:[^@/\s]+@|eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.)' "${dir}" 2>/dev/null || true)"
  else
    BUILD_HITS="$(grep -rnE -- '(sb_secret_[A-Za-z0-9_-]{8,}|sb_publishable_[A-Za-z0-9_-]{8,}|supabase\.co|DATABASE_URL|MIGRATION_DATABASE_URL|SESSION_SECRET_KEY|CSRF_SECRET_KEY|postgres(ql)?://[^:@/\s]+:[^@/\s]+@|eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.)' "${dir}" 2>/dev/null || true)"
  fi
  if [[ -n "${BUILD_HITS}" ]]; then
    while IFS= read -r h; do
      [[ -z "${h}" ]] && continue
      local_file="$(printf '%s' "${h}" | cut -d: -f1)"
      local_line="$(printf '%s' "${h}" | cut -d: -f2)"
      report_finding "bundle-leak" "${local_file}" "${local_line}"
    done <<< "${BUILD_HITS}"
  fi
done

if [[ "${FINDINGS}" -gt 0 ]]; then
  echo "FAIL: Found ${FINDINGS} potential secret/leak issue(s)." >&2
  exit 1
fi

echo "PASS: Secret scan clean (0 findings)."
