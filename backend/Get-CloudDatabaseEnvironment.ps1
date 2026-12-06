param(
    [Parameter(Mandatory)][string]$EnvFile,
    [Parameter(Mandatory)][string]$Service
)

if (-not (Test-Path -LiteralPath $EnvFile)) { return }

$config = @{}
foreach ($line in Get-Content -LiteralPath $EnvFile -Encoding UTF8) {
    if ($line -match '^\s*(DB_[A-Z_]+|DATA_API_KEY)\s*=\s*(.*?)\s*$') {
        $config[$Matches[1]] = $Matches[2].Trim('"').Trim("'")
    }
}
if (-not $config.DB_HOST) { return }

foreach ($key in 'DB_USERNAME', 'DB_PASSWORD') {
    if (-not $config[$key]) { throw "Set $key in $EnvFile." }
}
$port = if ($config.DB_PORT) { $config.DB_PORT } else { '4000' }
$options = if ($config.DB_JDBC_OPTIONS) { $config.DB_JDBC_OPTIONS } else { 'sslMode=VERIFY_IDENTITY&connectionTimeZone=UTC' }
$maxPool = if ($config.DB_POOL_MAX_SIZE) { $config.DB_POOL_MAX_SIZE } else { '4' }
$minIdle = if ($config.DB_POOL_MIN_IDLE) { $config.DB_POOL_MIN_IDLE } else { '0' }
$schema = 'smart_cafe_' + ($Service -replace '-service$', '') + '_db'
$prefix = if ($Service -eq 'engagement-service') { 'ENGAGEMENT' } else { 'SPRING' }

$environment = @{
    "${prefix}_DATASOURCE_URL" = 'jdbc:mysql://{0}:{1}/{2}?{3}' -f $config.DB_HOST, $port, $schema, $options
    "${prefix}_DATASOURCE_USERNAME" = $config.DB_USERNAME
    "${prefix}_DATASOURCE_PASSWORD" = $config.DB_PASSWORD
    'SPRING_JPA_HIBERNATE_DDL_AUTO' = 'none'
    'SPRING_DATASOURCE_HIKARI_MAXIMUM_POOL_SIZE' = $maxPool
    'SPRING_DATASOURCE_HIKARI_MINIMUM_IDLE' = $minIdle
}
if ($Service -eq 'intelligence-service' -and $config.DATA_API_KEY) {
    $environment['DATA_API_KEY'] = $config.DATA_API_KEY
}
$environment
