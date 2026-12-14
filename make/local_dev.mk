# make/local_dev.mk — Local Dev environment manager
#
# Manages the Local Dev experience: service clones, workspaces, web UI,
# secrets setup, repo registration, auth configuration, and AWS profiles.

.PHONY: down $(DEN_TARGET_PREFIX)-up $(DEN_TARGET_PREFIX)-down $(DEN_TARGET_PREFIX)-restart $(DEN_TARGET_PREFIX)-status $(DEN_TARGET_PREFIX)-services \
        $(DEN_TARGET_PREFIX)-graph $(DEN_TARGET_PREFIX)-logs \
        $(DEN_TARGET_PREFIX)-register $(DEN_TARGET_PREFIX)-setup $(DEN_TARGET_PREFIX)-sync $(DEN_TARGET_PREFIX)-workspace \
        $(DEN_TARGET_PREFIX)-init $(DEN_TARGET_PREFIX)-validate $(DEN_TARGET_PREFIX)-local-dev $(DEN_TARGET_PREFIX)-setup-secrets \
        register-repos aws-configure \
        web dev-dns

# ── Service management ────────────────────────────────────────────────────────

# Start always_on services in the active workspace.
# Usage: make $(DEN_TARGET_PREFIX)-up  OR  make $(DEN_TARGET_PREFIX)-up args="shop/api tasks-runner"
$(DEN_TARGET_PREFIX)-up:
	@if ! $(DEN_TSX) $(DEN_ENGINE)/scripts/setup-secrets.ts --gate; then \
		echo ""; \
		echo "🔑  secrets.required is set and the secrets backend is not ready."; \
		echo ""; \
		$(MAKE) $(DEN_TARGET_PREFIX)-setup-secrets || exit 1; \
	fi
	@$(DEN_BIN) up $(args)

# Stop services in the active workspace. `make down` is the short form most
# people reach for, so it stops SERVICES; use `make test-down` for Playwright/k6.
# Usage: make down  OR  make down args="files-api -w files-api"
down $(DEN_TARGET_PREFIX)-down:
	@$(DEN_BIN) down $(args)

$(DEN_TARGET_PREFIX)-restart:
	@$(DEN_BIN) restart $(args)

$(DEN_TARGET_PREFIX)-status:
	@$(DEN_BIN) status

# Tail live local logs for a repo's service (offers to start it when down).
# Usage: make $(DEN_TARGET_PREFIX)-logs  OR  make $(DEN_TARGET_PREFIX)-logs args="shop"
$(DEN_TARGET_PREFIX)-logs:
	@$(DEN_BIN) logs $(args)

$(DEN_TARGET_PREFIX)-services:
	@$(DEN_BIN) services

# Derive and show the system dependency graph.
# Usage: make $(DEN_TARGET_PREFIX)-graph  OR  make $(DEN_TARGET_PREFIX)-graph args="--all --diff"
$(DEN_TARGET_PREFIX)-graph:
	@$(DEN_BIN) graph $(args)

# Check for updates and pull managed repos.
$(DEN_TARGET_PREFIX)-sync:
	@$(DEN_BIN) sync $(args)

# ── Workspaces ────────────────────────────────────────────────────────────────

# Usage: make $(DEN_TARGET_PREFIX)-workspace args="list"
#        make $(DEN_TARGET_PREFIX)-workspace args="use feat-streaming"
#        make $(DEN_TARGET_PREFIX)-workspace args="create feat-streaming"
$(DEN_TARGET_PREFIX)-workspace:
	@$(DEN_BIN) workspace $(args)

# ── Catalog & repo setup ──────────────────────────────────────────────────────

# Register a repo in the service catalog (interactive).
# Usage: make $(DEN_TARGET_PREFIX)-register  OR  make $(DEN_TARGET_PREFIX)-register args=/path/to/repo
$(DEN_TARGET_PREFIX)-register:
	@$(DEN_BIN) register $(args)

# Install the tools the repos need, run setup for registered services, then
# start the web server in the background.
# Usage: make $(DEN_TARGET_PREFIX)-setup  OR  make $(DEN_TARGET_PREFIX)-setup args="shop tasks-runner"
$(DEN_TARGET_PREFIX)-setup:
	@$(DEN_TSX) $(DEN_ENGINE)/scripts/setup-deps.ts
	@DEN_SETUP_DEPS=1 $(DEN_BIN) setup $(args)
	@$(DEN_TSX) $(DEN_ENGINE)/scripts/setup-web.ts

# Scaffold a new .den.yml in a target directory (interactive).
# Usage: make $(DEN_TARGET_PREFIX)-init  OR  make $(DEN_TARGET_PREFIX)-init args=/path/to/repo
$(DEN_TARGET_PREFIX)-init:
	@$(DEN_BIN) init $(args)

# Heal config/den.yml — fills missing required keys (currently github_org).
# Idempotent. Safe for existing users whose den.yml pre-dates github_org.
$(DEN_TARGET_PREFIX)-heal-config:
	@$(DEN_TSX) $(DEN_ENGINE)/scripts/heal-config.ts

# Validate a .den.yml file or URL.
# Usage: make $(DEN_TARGET_PREFIX)-validate args=/path/to/repo
#        make $(DEN_TARGET_PREFIX)-validate args=/path/to/repo/.den.yml
$(DEN_TARGET_PREFIX)-validate:
	@$(DEN_BIN) validate $(args)

# Toggle the local dev experience on or off (per-engineer, gitignored).
# Usage: make $(DEN_TARGET_PREFIX)-local-dev args=on|off
$(DEN_TARGET_PREFIX)-local-dev:
	@$(DEN_BIN) local-dev $(args)

# Set up developer secrets with the selected backend (secrets.provider):
# dispatches to that strategy's setup; with none it says there is nothing to
# set up. Backend-only targets (e.g. -setup-1password) live in
# make/secrets-<provider>.mk and exist only when that backend is selected.
$(DEN_TARGET_PREFIX)-setup-secrets:
	@$(DEN_TSX) $(DEN_ENGINE)/scripts/setup-secrets.ts

# Show where test discovery gets its repos. With Local Dev enabled (default)
# it follows the workspace — nothing to register. Hosted / no-local setups get
# the legacy sibling scan (also forceable with args=--legacy), which writes
# config/local/registered-repos.json (gitignored).
register-repos:
	@$(DEN_TSX) $(DEN_ENGINE)/src/scripts/register-repos.ts $(args)

# Map den environments → AWS CLI profiles for CloudWatch logs and re-auth.
# Writes to config/local/aws-profiles.json (gitignored).
aws-configure:
	@$(DEN_TSX) $(DEN_ENGINE)/src/scripts/configure-aws-profiles.ts

# ── Web UI ────────────────────────────────────────────────────────────────────

# Browser-based runner + Local Dev dashboard at http://localhost:<web.port> (default 7777),
# and https://<brand>.<edge.domain> once `edge up` has run. Never opens a browser:
# it prints the address instead.
# PORT=8080 make web          — run on a different port.
# make web silent=true        — suppress request logs (banner still shown).
web:
	@if ! $(DEN_TSX) $(DEN_ENGINE)/scripts/setup-secrets.ts --gate; then \
		echo ""; \
		echo "🔑  secrets.required is set and the secrets backend is not ready."; \
		echo ""; \
		$(MAKE) $(DEN_TARGET_PREFIX)-setup-secrets || exit 1; \
	fi
	@echo "🌐 Starting the web UI..."
	@_PORT=$${PORT:-$$($(DEN_TSX) -e 'import("$(DEN_ENGINE)/src/edge/config.ts").then(m=>console.log(m.readWebPort()))' 2>/dev/null || echo 7777)}; \
	_HOST=$$(grep -q "127.0.0.1 den" /etc/hosts 2>/dev/null && echo "den" || echo "localhost"); \
	_SILENT_FLAG=$$([ "$(silent)" = "true" ] && echo "--silent" || echo ""); \
	echo "   http://$$_HOST:$$_PORT"; \
	$(DEN_TSX) $(DEN_ENGINE)/src/ui/server/index.ts $$_SILENT_FLAG

# OPTIONAL, legacy: add a bare 'den' alias to /etc/hosts (needs sudo) so
# http://den:7777 resolves. Not needed — http://den.localhost:7777
# already resolves in Chromium/Firefox, and http://localhost:7777 everywhere.
# Requires sudo.
dev-dns:
	@if grep -q "127.0.0.1 den" /etc/hosts 2>/dev/null; then \
		echo "✅ /etc/hosts already has '127.0.0.1 den'"; \
	else \
		echo "Adding '127.0.0.1 den' to /etc/hosts (requires sudo)..."; \
		echo '127.0.0.1 den' | sudo tee -a /etc/hosts > /dev/null; \
		echo "✅ Done. You can now use http://den:7777"; \
	fi
