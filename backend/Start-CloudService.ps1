param(
    [Parameter(Mandatory)]
    [ValidateSet('identity-service', 'catalog-service', 'store-service', 'order-service', 'payment-service',
        'inventory-service', 'engagement-service', 'intelligence-service')]
    [string]$Service,
    [string[]]$SpringArguments = @()
)

$ErrorActionPreference = 'Stop'
$config = & (Join-Path $PSScriptRoot 'Get-CloudDatabaseEnvironment.ps1') -EnvFile (Join-Path $PSScriptRoot '.env') -Service $Service
if (-not $config) { throw 'Set DB_HOST in backend/.env.' }

$jar = Join-Path $PSScriptRoot "$Service/target/$Service-0.0.1-SNAPSHOT.jar"
if (-not (Test-Path -LiteralPath $jar)) { throw "Build $Service with Maven before starting it." }

# Apply connection settings to the Java process without putting passwords in its arguments.
$previous = @{}
try {
    foreach ($key in $config.Keys) {
        $previous[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
        [Environment]::SetEnvironmentVariable($key, $config[$key], 'Process')
    }
    & java -jar $jar @SpringArguments
    exit $LASTEXITCODE
} finally {
    foreach ($key in $previous.Keys) {
        [Environment]::SetEnvironmentVariable($key, $previous[$key], 'Process')
    }
}
