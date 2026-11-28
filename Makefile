# Containerized verification commands. Source is baked into images; no host SDKs
# or local runtime data/configuration are mounted.
PROD_IMAGE := mix-server
TEST_RUNNER := mix-server-test-runner
DOCKERFILE_TEST := Dockerfile.test

.PHONY: bootstrap verify-fast test-unit test-image test-all

# Host dev environment setup (bash equivalent of scripts/dev-setup.ps1).
bootstrap:
	./scripts/bootstrap.sh

# Host-native backend and Angular unit tests (no Docker).
verify-fast:
	dotnet test --solution MixServer.sln
	npm --prefix src/clients/mix-server-client test -- --watch=false

# Builds the backend and runs its unit tests, then runs the Angular unit tests
# and production build, all in an isolated container.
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
