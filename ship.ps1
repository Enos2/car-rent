# Project: Via Nostra
# File: ship.ps1
# Purpose: Saves your work and pushes it to GitHub in one safe command. It first runs
#          check.ps1 on the whole project and stops, without pushing, if anything fails (an
#          empty file, a missing file, a type error or a failing unit test). Only a project
#          that passes is committed and pushed, so GitHub never receives a build that cannot
#          compile. Run it from the car-rent folder with a short message:
#          powershell -ExecutionPolicy Bypass -File .\ship.ps1 "What I changed"
#          Add -Anyway only if you really must push although the checks fail.

param(
  [Parameter(Mandatory = $true, Position = 0)][string]$Message,
  [switch]$Anyway
)

$root = $PSScriptRoot
Set-Location -LiteralPath $root

Write-Host "Step 1 of 3: checking the whole project..." -ForegroundColor Cyan
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'check.ps1')
$checkCode = $LASTEXITCODE

if ($checkCode -ne 0) {
  if ($Anyway) {
    Write-Host ""
    Write-Host "The checks failed, but you used -Anyway, so I will push anyway." -ForegroundColor Yellow
  } else {
    Write-Host ""
    Write-Host "NOT PUSHED. The checks above failed. Fix the first problem listed, then run this again." -ForegroundColor Red
    exit 1
  }
}

Write-Host ""
Write-Host "Step 2 of 3: saving your changes..." -ForegroundColor Cyan
git add -A
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) {
  git commit -m $Message
  if ($LASTEXITCODE -ne 0) {
    Write-Host "The commit failed. Read the message above." -ForegroundColor Red
    exit 1
  }
} else {
  Write-Host "Nothing new to save. Pushing what is already committed."
}

Write-Host ""
Write-Host "Step 3 of 3: pushing to GitHub..." -ForegroundColor Cyan
git push
if ($LASTEXITCODE -ne 0) {
  Write-Host "The push failed. Read the message above." -ForegroundColor Red
  exit 1
}

Write-Host ""
Write-Host "PUSHED. Now open the Actions tab of your repository on GitHub and wait for the result." -ForegroundColor Green

# File: ship.ps1
# END OF FILE