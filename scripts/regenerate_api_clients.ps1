$ErrorActionPreference = "Stop"

$apiProjectPath = Join-Path -Path $PSScriptRoot -ChildPath ".." -AdditionalChildPath "src","api","MixServer","MixServer.csproj"

# nswag CLI version must match the NSwag.AspNetCore package the API references
$nswagVersion = ([xml](Get-Content $apiProjectPath)).Project.ItemGroup.PackageReference |
    Where-Object { $_.Include -eq "NSwag.AspNetCore" } |
    Select-Object -ExpandProperty Version
if (-not $nswagVersion) { throw "NSwag.AspNetCore version not found in $apiProjectPath" }
npm install -g "nswag@$nswagVersion"

# nswag reads the API's Debug build output; it does not build the project itself
dotnet build $apiProjectPath -c Debug
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# Frontend
$frontendPath = Join-Path -Path $PSScriptRoot -ChildPath ".." -AdditionalChildPath "src","clients","mix-server-client"

$frontendNswagConfigsPath = Join-Path -Path $frontendPath -ChildPath "nswag-configs"

Push-Location $frontendNswagConfigsPath

nswag run mix-server-clients.nswag

Pop-Location
