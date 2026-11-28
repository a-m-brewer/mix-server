$ErrorActionPreference = "Stop"

# nswag CLI version must match the NSwag.AspNetCore package in src/api/MixServer/MixServer.csproj
npm install -g nswag@14.7.1

# Frontend
$frontendPath = Join-Path -Path $PSScriptRoot -ChildPath ".." -AdditionalChildPath "src","clients","mix-server-client"

$frontendNswagConfigsPath = Join-Path -Path $frontendPath -ChildPath "nswag-configs"

Push-Location $frontendNswagConfigsPath

nswag run mix-server-clients.nswag

Pop-Location
