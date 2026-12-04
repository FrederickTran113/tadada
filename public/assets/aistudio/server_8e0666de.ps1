$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 8731
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
$listener.Start()
Write-Host "FocusChangeAI webcam server: http://localhost:$port"

$types = @{
  '.html' = 'text/html; charset=utf-8'
  '.js'   = 'text/javascript; charset=utf-8'
  '.mjs'  = 'text/javascript; charset=utf-8'
  '.wasm' = 'application/wasm'
  '.task' = 'application/octet-stream'
  '.map'  = 'application/json'
  '.json' = 'application/json'
  '.png'  = 'image/png'
  '.css'  = 'text/css; charset=utf-8'
}

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  try {
    $rel = [Uri]::UnescapeDataString($ctx.Request.Url.PathAndQuery.Split('?')[0])
    if ($rel -eq '/') { $rel = '/index.html' }
    $file = Join-Path $root ($rel -replace '/', '\')
    $full = [System.IO.Path]::GetFullPath($file)
    if (-not $full.StartsWith($root) -or -not (Test-Path $full -PathType Leaf)) {
      $ctx.Response.StatusCode = 404
      $buf = [Text.Encoding]::UTF8.GetBytes('404')
    } else {
      $buf = [System.IO.File]::ReadAllBytes($full)
      $ext = [System.IO.Path]::GetExtension($full).ToLower()
      if ($types.ContainsKey($ext)) {
        $ctx.Response.ContentType = $types[$ext]
      } else {
        $ctx.Response.ContentType = 'application/octet-stream'
      }
    }
    $ctx.Response.Headers.Add('Cache-Control', 'no-store')
    $ctx.Response.ContentLength64 = $buf.Length
    $ctx.Response.OutputStream.Write($buf, 0, $buf.Length)
  } catch {
    Write-Host ("loi: " + $_.Exception.Message)
  } finally {
    $ctx.Response.Close()
  }
}
