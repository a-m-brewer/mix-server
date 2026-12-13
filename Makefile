# Containerized verification commands. Source is baked into images; no host SDKs
# or local runtime data/configuration are mounted.
PROD_IMAGE := mix-server
TEST_RUNNER := mix-server-test-runner
DOCKERFILE_TEST := Dockerfile.test
CLIENT_DIR := src/clients/mix-server-client
API_PROJECT := src/api/MixServer/MixServer.csproj
GENERATED_CLIENT_DIR := $(CLIENT_DIR)/src/app/generated-clients
# The nswag CLI must match the NSwag.AspNetCore package the API references.
NSWAG_VERSION := $(shell sed -n 's/.*"NSwag.AspNetCore" Version="\([^"]*\)".*/\1/p' $(API_PROJECT))

.PHONY: bootstrap client-deps lint format check-warnings verify-fast verify coverage verify-e2e check-generated-client test-unit test-image test-all

# Host dev environment setup (bash equivalent of scripts/dev-setup.ps1).
bootstrap:
	./scripts/bootstrap.sh

# Fails early when the Angular client's dependencies are not installed.
client-deps:
	@test -d $(CLIENT_DIR)/node_modules || { echo "$(CLIENT_DIR)/node_modules is missing: run \`npm ci\` in $(CLIENT_DIR) (or \`make bootstrap\`)." >&2; exit 1; }

# Repo guards, .NET formatting (whitespace, code style and analyzers) and the
# Angular client's ESLint and Prettier check (same checks as CI). dotnet format needs restored
# projects (dotnet restore / make bootstrap).
lint: client-deps
	python3 ci/guard.py
	./scripts/check-tracked-files.sh
	./scripts/check-tracked-files.test.sh
	./scripts/check-virtual-for-trackby.sh
	./scripts/check-virtual-for-trackby.test.sh
	./scripts/check-e2e.sh
	./scripts/check-e2e.test.sh
	./scripts/check-root-services.sh
	./scripts/check-root-services.test.sh
	./scripts/check-integration-test-sleeps.sh
	./scripts/check-integration-test-sleeps.test.sh
	./scripts/check-build-warnings.test.sh
	dotnet format MixServer.sln --verify-no-changes --no-restore
	npm --prefix $(CLIENT_DIR) run lint
	npm --prefix $(CLIENT_DIR) run format:check

# Rewrites the client files that format:check covers with Prettier.
format: client-deps
	npm --prefix $(CLIENT_DIR) run format

# Clean Release build of the solution; fails when the build fails or unless the
# warning count equals EXPECTED_WARNINGS in scripts/check-build-warnings.sh (CI
# checks its own build output the same way). A full rebuild, so not in lint.
check-warnings:
	dotnet build MixServer.sln -c Release --no-incremental -tl:off 2>&1 | ./scripts/check-build-warnings.sh

# Host-native lint, backend and Angular unit tests and the generated-client
# check (no Docker).
verify-fast: lint
	dotnet test --solution MixServer.sln
	npm --prefix $(CLIENT_DIR) test -- --watch=false
	$(MAKE) check-generated-client

# Everything short of the browser: the host-native checks (verify-fast), then
# the containerized backend/client tests and production client build
# (test-unit) and the production image (test-image). Browser tests:
# verify-e2e.
verify: verify-fast test-unit test-image
	@echo "=== verify: lint, tests, generated client, builds and image passed ==="

# Host-native backend and Angular unit tests with line coverage, report only
# (no thresholds). Writes coverage/backend/*.cobertura.xml (one per test
# project, EF migrations excluded by tests/CodeCoverage.config) and
# coverage/client/ (lcov.info + HTML; generated API client and spec fakes
# excluded in angular.json), then prints line % per project.
coverage: client-deps
	rm -rf coverage $(CLIENT_DIR)/coverage
	dotnet test --solution MixServer.sln --coverage --coverage-output-format cobertura --coverage-settings tests/CodeCoverage.config --results-directory $(CURDIR)/coverage/backend
	npm --prefix $(CLIENT_DIR) test -- --watch=false --coverage --coverage-reporters=lcov --coverage-reporters=text-summary
	mv $(CLIENT_DIR)/coverage/mix-server-client coverage/client && rmdir $(CLIENT_DIR)/coverage
	./scripts/coverage-summary.py --backend coverage/backend --client coverage/client/lcov.info

# Playwright browser tests of the production image against generated fixture
# tracks (e2e/docker-compose.yml). Always tears the stack down, also on failure;
# traces, screenshots and the HTML report land in e2e/output/ (Playwright
# empties its own output folders on each run).
E2E_COMPOSE := docker compose -f e2e/docker-compose.yml
verify-e2e:
	@mkdir -p e2e/output
	$(E2E_COMPOSE) build
	E2E_UID=$$(id -u) E2E_GID=$$(id -g) $(E2E_COMPOSE) up --no-build --attach playwright --abort-on-container-exit --exit-code-from playwright; \
		status=$$?; \
		$(E2E_COMPOSE) logs --no-color mix-server > e2e/output/mix-server.log 2>&1; \
		$(E2E_COMPOSE) down --volumes --remove-orphans; \
		exit $$status

# Builds the API, regenerates the TypeScript API client from it with the
# pinned nswag CLI (run through npx, nothing installed globally) and fails if
# the result differs from the committed file (a few seconds warm; part of
# verify-fast). nswag reads bin/Debug, so the build must be Debug.
check-generated-client:
	@test -n "$(NSWAG_VERSION)" || { echo "NSwag.AspNetCore version not found in $(API_PROJECT)" >&2; exit 1; }
	dotnet build $(API_PROJECT) -c Debug
	cd $(CLIENT_DIR)/nswag-configs && npx --yes nswag@$(NSWAG_VERSION) run mix-server-clients.nswag
	@git diff --exit-code --stat -- $(GENERATED_CLIENT_DIR) || { echo "$(GENERATED_CLIENT_DIR) is out of date: regenerate it (AGENTS.md \"Regenerate API clients\") and commit the result." >&2; exit 1; }

# Builds the backend and runs its unit tests, then runs the client lint,
# Angular unit tests and production build, all in an isolated container.
test-unit:
	@echo "=== Building isolated backend and frontend verification image ==="
	docker build -t $(TEST_RUNNER) -f $(DOCKERFILE_TEST) .
	docker run --rm $(TEST_RUNNER)

# Build the complete production image using the repository Dockerfile.
test-image:
	@echo "=== Building production image ==="
	docker build -t $(PROD_IMAGE):test .
	@docker image inspect $(PROD_IMAGE):test --format 'Image: {{.Id}}'

test-all: test-unit test-image
	@echo "=== test-all: backend/frontend tests, builds and image build passed ==="
