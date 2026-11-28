$ErrorActionPreference = "Stop"

# nswag CLI version must match the NSwag.AspNetCore package in src/api/MixServer/MixServer.csproj
npm install -g nswag@14.7.1

# nswag reads the API's Debug build output; it does not build the project itself
dotnet build (Join-Path -Path $PSScriptRoot -ChildPath ".." -AdditionalChildPath "src","api","MixServer","MixServer.csproj") -c Debug
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# Frontend
$frontendPath = Join-Path -Path $PSScriptRoot -ChildPath ".." -AdditionalChildPath "src","clients","mix-server-client"

$frontendNswagConfigsPath = Join-Path -Path $frontendPath -ChildPath "nswag-configs"

Push-Location $frontendNswagConfigsPath

nswag run mix-server-clients.nswag

Pop-Location
