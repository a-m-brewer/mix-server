# Development Environment Setup - Quick Reference

This document provides a quick reference for setting up the Mix Server development environment.

## For GitHub Copilot Agents

**Automatic Setup**: The environment is automatically configured when an agent starts.

- **Setup workflow**: `.github/workflows/copilot-setup-steps.yml`
- **What it does**: Installs .NET (from `global.json`), Node 24 and ffmpeg, then runs `make bootstrap`
- **No action needed**: Just start working on your assigned task

The dev container (`.devcontainer/`) runs `make bootstrap` as its `postCreateCommand`.

## For Local Development

### Quick Start (Automated)

```bash
make bootstrap
```

This runs `scripts/bootstrap.sh` (PowerShell equivalent: `pwsh scripts/dev-setup.ps1`), which will:
1. ✓ Check prerequisites (.NET 10 SDK, Node.js `engines` range, npm)
2. ✓ Create `data/media/`
3. ✓ Copy `appsettings.Local.json.template` to `appsettings.Local.json` if missing
4. ✓ Install Angular dependencies
5. ✓ Build Angular client
6. ✓ Link wwwroot to Angular output
7. ✓ Restore .NET dependencies

### Manual Setup

See [CONTRIBUTING.md](../CONTRIBUTING.md) for detailed manual setup instructions.

### Prerequisites

- **.NET 10.0 SDK** - [Download](https://dotnet.microsoft.com/download)
- **Node.js `^22.22.3 || ^24.15.0 || >=26.0.0`** (see `engines` in `src/clients/mix-server-client/package.json`) - [Download](https://nodejs.org/)
- **PowerShell Core** (optional, for `scripts/*.ps1`) - [Download](https://github.com/PowerShell/PowerShell/releases)
- **ffmpeg** (optional) - [Download](https://ffmpeg.org/download.html)

## Running the Application

### Development Mode (with live reload)

**Terminal 1 - Backend:**
```bash
dotnet watch --project src/api/MixServer/MixServer.csproj
```

**Terminal 2 - Frontend:**
```bash
cd src/clients/mix-server-client
npx ng serve
```

**Access:**
- Angular UI: http://localhost:4200
- API: http://localhost:5225
- API Swagger: http://localhost:5225/swagger

### Production Mode

```bash
# Build everything
make bootstrap

# Run (serves Angular from API)
dotnet run --project src/api/MixServer/MixServer.csproj
```

**Access:** http://localhost:5225

## Common Commands

### Backend (.NET)

```bash
# Build solution
dotnet build MixServer.sln

# Run backend unit tests
dotnet test --solution MixServer.sln

# Run API
dotnet run --project src/api/MixServer/MixServer.csproj

# Watch mode (auto-reload)
dotnet watch --project src/api/MixServer/MixServer.csproj
```

### Frontend (Angular)

```bash
cd src/clients/mix-server-client

# Install dependencies
npm ci

# Build
npx ng build

# Serve (development)
npx ng serve

# Run unit tests once (Vitest)
npm test -- --watch=false
```

### Containerized Checks (Docker + Make)

```bash
make test-unit   # Backend + Angular unit tests and builds
make test-image  # Production Docker image build
make test-all    # Both
make verify-e2e  # Playwright browser tests of the production image (see AGENTS.md)
```

### Development Scripts

```powershell
# Automated setup (bash equivalent: make bootstrap)
pwsh scripts/dev-setup.ps1

# Link Angular build to .NET wwwroot
pwsh scripts/link_wwwroot.ps1

# Regenerate API clients (after API changes)
pwsh scripts/regenerate_api_clients.ps1

# Database migrations
pwsh scripts/migration-add.ps1 -MigrationName "YourName"
pwsh scripts/migration-remove.ps1
```

## Configuration Files

### Created During Setup

- `data/` - Local development data directory (gitignored)
  - `data/media/` - Place audio files here for testing
  - `data/mix-server.db` - SQLite database (auto-created)
- `src/api/MixServer/appsettings.Local.json` - Local settings (gitignored)

### Templates

- `src/api/MixServer/appsettings.Local.json.template` - Configuration template

### Example Configuration

**appsettings.Local.json** (same as the template; paths are relative to `src/api/MixServer`):
```json
{
  "RootFolder": {
    "Children": "../../../data/media"
  }
}
```

## Testing the Setup

### Quick Validation

```bash
# Re-run the idempotent bootstrap; it checks prerequisites and fails on the first problem
make bootstrap
```

### Manual Verification

```bash
# Check tools are installed
dotnet --version
node --version
npm --version
pwsh --version

# Verify project builds
dotnet build MixServer.sln

# Verify Angular builds
cd src/clients/mix-server-client && npx ng build
```

## Troubleshooting

### Port Already in Use

**Backend (5225):**
Edit `src/api/MixServer/Properties/launchSettings.json`

**Frontend (4200):**
Edit `src/clients/mix-server-client/angular.json`

### Angular Build Fails

```bash
cd src/clients/mix-server-client
rm -rf node_modules package-lock.json
npm install
npx ng build
```

### .NET Build Fails

```bash
dotnet clean MixServer.sln
dotnet restore MixServer.sln
dotnet build MixServer.sln
```

### Database Issues

```bash
# Delete and recreate database
rm data/mix-server.db
dotnet run --project src/api/MixServer/MixServer.csproj
```

## Project Structure

```
mix-server/
├── .github/
│   └── workflows/                 # CI/CD and Copilot setup-steps pipelines
├── src/
│   ├── api/                       # .NET backend
│   │   ├── MixServer/             # Web API
│   │   ├── MixServer.Application/ # Business logic
│   │   ├── MixServer.Domain/      # Domain models
│   │   └── MixServer.Infrastructure/ # Data access
│   └── clients/
│       └── mix-server-client/     # Angular frontend
├── scripts/
│   ├── bootstrap.sh               # Local development setup (make bootstrap)
│   ├── dev-setup.ps1              # PowerShell equivalent of bootstrap.sh
│   ├── link_wwwroot.ps1           # Link Angular to .NET
│   └── regenerate_api_clients.ps1 # Generate TypeScript clients
├── data/                          # Local data (gitignored)
├── CONTRIBUTING.md                # Detailed setup guide
└── AGENTS.md                      # Coding-agent instructions
```

## Additional Resources

- **[CONTRIBUTING.md](../CONTRIBUTING.md)** - Detailed contribution guide
- **[AGENTS.md](../AGENTS.md)** - Coding-agent instructions and conventions
- **[.github/README.md](../.github/README.md)** - GitHub configuration docs
- **[README.md](../README.md)** - Project overview and Docker setup

## Getting Help

1. Check the troubleshooting section above
2. Review [CONTRIBUTING.md](../CONTRIBUTING.md)
3. Check existing GitHub issues
4. Create a new issue with the `question` label
