# Project: Via Nostra
# File: check.ps1
# Purpose: Checks the whole project with one command: first it looks for files that are
#          empty or that hold another file's code (the usual result of a paste going to
#          the wrong place), then it runs the typechecks of the backend, the website and
#          the mobile app, and the backend's unit tests. It prints a short summary at the
#          end and finishes with a failure code when anything is wrong, so other scripts
#          (ship.ps1) can stop. Run it from the car-rent folder with:
#          powershell -ExecutionPolicy Bypass -File .\check.ps1

$root = $PSScriptRoot
$failures = @()

# Looks at every code file of a project. Each file ends with a comment naming its own
# location, so a file without that comment is empty or belongs somewhere else.
function Test-ProjectFiles {
  param([string]$Project, [string[]]$Folders, [string[]]$Extensions, [string[]]$ExtraFiles = @())

  $base = Join-Path $root $Project
  $paths = @()
  foreach ($folder in $Folders) {
    $folderPath = Join-Path $base $folder
    if (Test-Path -LiteralPath $folderPath) {
      $paths += Get-ChildItem -LiteralPath $folderPath -Recurse -File |
        Where-Object { $Extensions -contains $_.Extension }
    }
  }
  foreach ($extra in $ExtraFiles) {
    $extraPath = Join-Path $base $extra
    if (Test-Path -LiteralPath $extraPath) { $paths += Get-Item -LiteralPath $extraPath }
  }

  $count = 0
  foreach ($file in $paths) {
    $relative = $file.FullName.Substring($base.Length + 1).Replace('\', '/')
    $text = Get-Content -LiteralPath $file.FullName -Raw
    if ([string]::IsNullOrWhiteSpace($text)) {
      Write-Host "  EMPTY          $Project/$relative" -ForegroundColor Red
      $count++
    } elseif ($text -notmatch [regex]::Escape("File: $Project/$relative")) {
      Write-Host "  WRONG CONTENT  $Project/$relative" -ForegroundColor Yellow
      $count++
    }
  }
  return $count
}

# Runs one npm script in a project and remembers whether it failed.
function Invoke-NpmCheck {
  param([string]$Project, [string]$Script)

  Write-Host ""
  Write-Host "--- $Project: npm run $Script" -ForegroundColor Cyan
  Push-Location (Join-Path $root $Project)
  npm run $Script
  $code = $LASTEXITCODE
  Pop-Location
  if ($code -ne 0) { $script:failures += "$Project ($Script)" }
}

Write-Host "Looking for empty files and files with the wrong code..." -ForegroundColor Cyan
$bad = 0
$bad += Test-ProjectFiles -Project 'backend' -Folders @('src', 'tests', 'migrations') -Extensions @('.ts', '.sql')
$bad += Test-ProjectFiles -Project 'frontend' -Folders @('app', 'components', 'lib') -Extensions @('.ts', '.tsx', '.css')
$bad += Test-ProjectFiles -Project 'mobile' -Folders @('src') -Extensions @('.ts', '.tsx') -ExtraFiles @('App.tsx')
if ($bad -gt 0) {
  $failures += "$bad file(s) are empty or have the wrong code"
} else {
  Write-Host "  All files look right." -ForegroundColor Green
}

Invoke-NpmCheck -Project 'backend' -Script 'typecheck'
Invoke-NpmCheck -Project 'backend' -Script 'typecheck:tests'
Invoke-NpmCheck -Project 'backend' -Script 'test:unit'
Invoke-NpmCheck -Project 'frontend' -Script 'typecheck'
Invoke-NpmCheck -Project 'mobile' -Script 'typecheck'

Write-Host ""
if ($failures.Count -eq 0) {
  Write-Host "ALL GOOD: no empty files, all typechecks clean, all unit tests pass." -ForegroundColor Green
  exit 0
}

Write-Host "SOMETHING NEEDS FIXING:" -ForegroundColor Red
foreach ($failure in $failures) { Write-Host "  - $failure" -ForegroundColor Red }
Write-Host "Fix the first problem listed above, then run this again."
exit 1

# File: check.ps1
# END OF FILE