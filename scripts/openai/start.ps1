param(
    [ValidatePattern('^[a-z0-9][a-z0-9_-]*$')]
    [string] $Project = 'seedext-openai'
)

$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '../..')
$previous = $env:SEEDEXT_OPENAI_KEY
try {
    $secret = Read-Host 'OpenAI API key (hidden)' -AsSecureString
    $env:SEEDEXT_OPENAI_KEY = [System.Net.NetworkCredential]::new('', $secret).Password
    if ([string]::IsNullOrWhiteSpace($env:SEEDEXT_OPENAI_KEY) -or $env:SEEDEXT_OPENAI_KEY -match '\s') {
        throw 'Enter a nonempty key without whitespace.'
    }

    docker compose -p $Project -f compose.yaml -f compose.openai.yaml up --build -d --wait
    if ($LASTEXITCODE -ne 0) { throw 'Compose startup failed.' }
} finally {
    $env:SEEDEXT_OPENAI_KEY = $previous
    if ($secret) { $secret.Dispose() }
    Pop-Location
}
