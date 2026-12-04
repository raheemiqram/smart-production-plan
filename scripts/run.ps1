<#
.SYNOPSIS
  DevPlanner task runner for Windows PowerShell (5.1+) and PowerShell 7 (any OS).
.EXAMPLE
  .\scripts\run.ps1 setup
  .\scripts\run.ps1 up
  .\scripts\run.ps1 up -Env staging
  .\scripts\run.ps1 restore -File backups\local-20261204-101500.sql.gz
#>
[CmdletBinding()]
param(
    [Parameter(Position = 0)] [string] $Command = "help",
    [ValidateSet("local", "staging", "production")] [Alias("Env")] [string] $Environment = $(if ($env:ENV) { $env:ENV } else { "local" }),
    [string] $File,
    [Parameter(ValueFromRemainingArguments = $true)] [string[]] $Rest = @()
)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$EnvFile = ".env.$Environment"
$env:APP_ENV = $Environment

function Invoke-Native([string] $exe, [string[]] $argv) {
    & $exe @argv
    if ($LASTEXITCODE -ne 0) { throw "$exe exited with code $LASTEXITCODE" }
}
function Compose([string[]] $argv) {
    Invoke-Native "docker" (@("compose", "-f", "docker-compose.yml", "-f", "docker-compose.$Environment.yml", "--env-file", $EnvFile) + $argv)
}
function Need-Env {
    if (-not (Test-Path $EnvFile)) { throw "Missing $EnvFile - run: .\scripts\run.ps1 setup -Env $Environment" }
    if ($Environment -ne "local" -and (Select-String -Path $EnvFile -Pattern '^[^#]*change-me' -Quiet)) {
        throw "$EnvFile still contains 'change-me' placeholders - edit it first."
    }
}
function Confirm-Action([string] $message) { (Read-Host "$message [y/N]") -match '^[yY]$' }
function Import-EnvFile {
    foreach ($line in Get-Content $EnvFile) {
        if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') { Set-Item -Path "env:$($Matches[1])" -Value $Matches[2] }
    }
}
function Venv([string] $tool) {
    $win = Join-Path $Root "backend\.venv\Scripts\$tool.exe"
    if (Test-Path $win) { return $win }
    return (Join-Path $Root "backend/.venv/bin/$tool")
}
function Python-Exe { if (Get-Command py -ErrorAction SilentlyContinue) { "py" } elseif (Get-Command python3 -ErrorAction SilentlyContinue) { "python3" } else { "python" } }

switch ($Command) {
    "setup" {
        if (Test-Path $EnvFile) { Write-Host "$EnvFile already exists (left untouched)" }
        else {
            Copy-Item ".env.$Environment.example" $EnvFile
            Write-Host "Created $EnvFile"
            if ($Environment -ne "local") { Write-Host "Edit $EnvFile and replace every 'change-me' value." }
        }
    }
    "up"        { Need-Env; Compose (@("up", "-d", "--build") + $Rest); Compose @("ps") }
    "down"      { Need-Env; Compose (@("down") + $Rest) }
    "restart"   { Need-Env; Compose (@("restart") + $Rest) }
    "build"     { Need-Env; Compose (@("build") + $Rest) }
    "logs"      { Need-Env; Compose (@("logs", "-f", "--tail=200") + $Rest) }
    "ps"        { Need-Env; Compose @("ps") }
    "migrate"   { Need-Env; Compose @("run", "--rm", "migrate", "alembic", "upgrade", "head") }
    "seed"      { Need-Env; Compose @("run", "--rm", "migrate", "python", "-m", "app.cli.seed") }
    "seed-demo" { Need-Env; Compose @("run", "--rm", "migrate", "python", "-m", "app.cli.seed", "--demo") }
    "shell"     { Need-Env; Compose @("exec", "api", "sh") }
    "psql"      { Need-Env; Compose @("exec", "db", "sh", "-c", 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"') }
    "backup" {
        Need-Env
        New-Item -ItemType Directory -Force backups | Out-Null
        $out = "backups/$Environment-$(Get-Date -Format yyyyMMdd-HHmmss).sql.gz"
        # gzip runs inside the container so the binary stream never passes through PowerShell's text pipeline.
        Compose @("exec", "-T", "db", "sh", "-c", 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner | gzip > /tmp/backup.sql.gz')
        $db = (docker compose -f docker-compose.yml -f "docker-compose.$Environment.yml" --env-file $EnvFile ps -q db).Trim()
        Invoke-Native "docker" @("cp", "${db}:/tmp/backup.sql.gz", $out)
        Write-Host "Backup written to $out"
    }
    "restore" {
        Need-Env
        if (-not $File) { throw "usage: .\scripts\run.ps1 restore -File backups\<file>.sql.gz" }
        if (-not (Confirm-Action "Restore $File into the $Environment database? Current data will be replaced.")) { exit 1 }
        $db = (docker compose -f docker-compose.yml -f "docker-compose.$Environment.yml" --env-file $EnvFile ps -q db).Trim()
        Invoke-Native "docker" @("cp", $File, "${db}:/tmp/restore.sql.gz")
        Compose @("exec", "-T", "db", "sh", "-c", 'gunzip -c /tmp/restore.sql.gz | psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"')
        Write-Host "Restored $File"
    }
    "test" {
        if ($Environment -ne "local") { throw "Tests run against the local stack only" }
        Need-Env
        Compose (@("run", "--rm", "-e", "TEST_REDIS_URL=redis://redis:6379/15", "api", "pytest", "-q") + $Rest)
    }
    "clean" {
        Need-Env
        if (Confirm-Action "Stop $Environment and DELETE its database and redis volumes?") { Compose @("down", "-v") }
    }
    "install" {
        if (-not (Test-Path "backend/.venv")) { Invoke-Native (Python-Exe) @("-m", "venv", "backend/.venv") }
        Invoke-Native (Venv "pip") @("install", "-r", "backend/requirements/dev.txt")
        Push-Location frontend; try { Invoke-Native "npm" @("install") } finally { Pop-Location }
    }
    "dev-api" {
        Need-Env; Import-EnvFile
        $env:CELERY_TASK_ALWAYS_EAGER = "true"
        $port = if ($env:API_PORT) { $env:API_PORT } else { "8000" }
        Push-Location backend
        try {
            Invoke-Native (Venv "alembic") @("upgrade", "head")
            $seedArgs = @("-m", "app.cli.seed"); if ($env:SEED_ARGS) { $seedArgs += $env:SEED_ARGS.Split(" ") }
            Invoke-Native (Venv "python") $seedArgs
            Invoke-Native (Venv "uvicorn") @("app.main:app", "--reload", "--port", $port)
        } finally { Pop-Location }
    }
    "dev-web" {
        Need-Env; Import-EnvFile
        $port = if ($env:WEB_PORT) { $env:WEB_PORT } else { "3000" }
        Push-Location frontend; try { Invoke-Native "npm" @("run", "dev", "--", "-p", $port) } finally { Pop-Location }
    }
    "test-local" {
        Push-Location backend; try { Invoke-Native (Venv "pytest") (@("-q") + $Rest) } finally { Pop-Location }
        Push-Location frontend; try { Invoke-Native "npm" @("run", "lint"); Invoke-Native "npm" @("run", "build") } finally { Pop-Location }
    }
    "lint" {
        Invoke-Native (Venv "ruff") @("check", "backend")
        Push-Location frontend; try { Invoke-Native "npm" @("run", "lint") } finally { Pop-Location }
    }
    default {
        if ($Command -notin @("help", "-h", "--help")) { Write-Host "Unknown command: $Command" -ForegroundColor Red }
        Write-Host @"
Usage: .\scripts\run.ps1 <command> [-Env local|staging|production] [-File <backup>]

Docker:   setup | up | down | restart [svc] | build | logs [svc] | ps | migrate | seed | seed-demo
          shell | psql | backup | restore -File <f> | test | clean
No Docker (local PostgreSQL + Redis): install | dev-api | dev-web | test-local | lint
"@
    }
}
