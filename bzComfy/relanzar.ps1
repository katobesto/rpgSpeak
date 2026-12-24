# Relanza bzComfy: cierra la instancia que ocupe el puerto 2500 y la abre con el código actual.
# Solo cierra el proceso si es bzComfy; cualquier otro programa se deja intacto.
$ErrorActionPreference = 'Stop'
$port = 2500
$Host.UI.RawUI.WindowTitle = 'bzComfy'

function Stop-WithMessage([string]$message) {
  Write-Host "`n  $message" -ForegroundColor Red
  Read-Host "`n  Pulsa Enter para cerrar"
  exit 1
}

function Get-PortOwner {
  Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique
}

function Test-IsBzComfy([int]$processId) {
  $process = Get-CimInstance Win32_Process -Filter "ProcessId=$processId"
  if ($process.Name -ne 'node.exe') { return $false }
  if ($process.CommandLine -match 'bzComfy[\\/]+server\.js') { return $true }
  # Lanzado como "node server.js" desde su carpeta: se reconoce por su página de acceso
  try {
    $page = Invoke-WebRequest "http://127.0.0.1:$port/login.html" -UseBasicParsing -TimeoutSec 5
    return $page.Content -match '<title>bzComfy'
  } catch { return $false }
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Stop-WithMessage 'No se encuentra Node.js en el PATH.' }

foreach ($id in @(Get-PortOwner)) {
  if (-not (Test-IsBzComfy $id)) {
    $name = (Get-Process -Id $id -ErrorAction SilentlyContinue).ProcessName
    Stop-WithMessage "El puerto $port lo usa otro programa ($name, PID $id). No se ha cerrado nada."
  }
  Write-Host "  Cerrando bzComfy anterior (PID $id)..."
  # Si se abrió con este mismo script, cierra también su ventana
  $parentId = (Get-CimInstance Win32_Process -Filter "ProcessId=$id").ParentProcessId
  $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$parentId"
  if ($parent.Name -eq 'powershell.exe' -and $parent.CommandLine -match 'relanzar\.ps1') { Stop-Process -Id $parentId -Force }
  Stop-Process -Id $id -Force -ErrorAction SilentlyContinue
}
for ($i = 0; $i -lt 20 -and (Get-PortOwner); $i++) { Start-Sleep -Milliseconds 250 }
if (Get-PortOwner) { Stop-WithMessage "El puerto $port sigue ocupado." }

Write-Host '  Esta ventana es el servicio: al cerrarla, bzComfy se detiene.' -ForegroundColor DarkGray
Set-Location (Split-Path $PSScriptRoot -Parent)
node bzComfy/server.js
Stop-WithMessage 'bzComfy se ha detenido.'
