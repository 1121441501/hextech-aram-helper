[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Runtime.WindowsRuntime

# Enable Per-Monitor / System DPI awareness + foreground game window check
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class DpiHelper {
    [DllImport("shcore.dll")]
    public static extern int SetProcessDpiAwareness(int value);
    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern bool QueryFullProcessImageName(IntPtr hProcess, int dwFlags, StringBuilder lpExeName, ref int lpdwSize);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool CloseHandle(IntPtr hObject);
    private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    public static void Enable() {
        try { SetProcessDpiAwareness(2); }
        catch {
            try { SetProcessDPIAware(); } catch {}
        }
    }
    public static bool IsLeagueGameForeground() {
        IntPtr hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero) return false;
        StringBuilder cls = new StringBuilder(256);
        if (GetClassName(hwnd, cls, cls.Capacity) > 0 && cls.ToString() == "RiotWindowClass") {
            return true;
        }
        StringBuilder title = new StringBuilder(256);
        if (GetWindowText(hwnd, title, title.Capacity) > 0 && title.ToString().Contains("League of Legends (TM) Client")) {
            return true;
        }
        uint pid = 0;
        GetWindowThreadProcessId(hwnd, out pid);
        if (pid != 0) {
            IntPtr hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
            if (hProc != IntPtr.Zero) {
                try {
                    int size = 512;
                    StringBuilder exe = new StringBuilder(size);
                    if (QueryFullProcessImageName(hProc, 0, exe, ref size)) {
                        string exeName = System.IO.Path.GetFileName(exe.ToString()).ToLowerInvariant();
                        if (exeName == "league of legends.exe") {
                            return true;
                        }
                    }
                } finally {
                    CloseHandle(hProc);
                }
            }
        }
        return false;
    }
}
"@
[DpiHelper]::Enable()

[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.DataWriter, Windows.Foundation, ContentType = WindowsRuntime] | Out-Null

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and
  $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await-WinRT($WinRtTask, $ResultType) {
  $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}

$lang = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages |
  Where-Object { $_.LanguageTag -like 'zh-*' } |
  Select-Object -First 1

if (-not $lang) {
  $lang = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | Select-Object -First 1
}

if (-not $lang) {
  $errObj = @{ ok = $false; error = 'No Windows OCR language pack available' }
  [Console]::Out.WriteLine(($errObj | ConvertTo-Json -Compress))
  exit 1
}

$ocrEngine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
$script:frameCount = 0

function Get-OcrRegion($req, [int]$screenW, [int]$screenH) {
  # Keep all four possible columns. When tracking, read only the title strip.
  $top = 0.12
  $bottom = 0.74
  if ($null -ne $req.titleY) {
    $top = [math]::Max(0.0, $req.titleY - 0.05)
    $bottom = [math]::Min(1.0, $req.titleY + 0.05)
  } elseif ($req.centerOnly) {
    # Clipping the vertical card borders helps WinRT separate text from frames.
    $top = 0.26
    $bottom = 0.60
  } elseif ($req.searchShop) {
    # Include both draggable shop tabs and bottom-row actions on wide scans.
    $top = 0.05
    $bottom = 0.90
  }
  return [System.Drawing.Rectangle]::new(
    [math]::Floor($screenW * 0.04), [math]::Floor($screenH * $top),
    [math]::Floor($screenW * 0.92), [math]::Floor($screenH * ($bottom - $top))
  )
}

function Find-BootIcons($bmp, $templates, $offsetX, $offsetY, $screenH) {
  if (-not $templates -or $script:matcherUnavailable) { return }
  try {
    if (-not ('BootMatcher' -as [type])) {
      Add-Type -ReferencedAssemblies System.Drawing -Path (Join-Path $PSScriptRoot 'bootMatcher.cs') -ErrorAction Stop
    }
    $hits = [BootMatcher]::Find($bmp, [string[]]$templates.id, [string[]]$templates.path, $screenH)
    foreach ($hit in $hits) {
      @{ id = $hit.id; x = $hit.x + $offsetX; y = $hit.y + $offsetY; w = $hit.w; h = $hit.h }
    }
  } catch {
    # An unavailable compiler must never take down WinRT card recognition.
    $script:matcherUnavailable = $true
    [Console]::Error.WriteLine("Boot matching unavailable: " + $_.Exception.Message)
  }
}

function Invoke-OcrOnBitmap([System.Drawing.Bitmap]$bmp, [int]$offsetX, [int]$offsetY, [int]$screenW, [int]$screenH, $templates) {
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $script:frameCount++

  # Scale by screen height so wide displays keep readable glyphs. The small
  # tracking strip can retain native 4K detail without processing the whole frame.
  $workBmp = $bmp
  $tracking = $bmp.Height -le $screenH * 0.11
  $scale = 1.0
  if ($screenH -lt 1024 -or ($screenH -gt 1440 -and -not $tracking)) {
    $scale = [math]::Min(2.0, 1200.0 / $screenH)
  }
  # Shop tabs are considerably smaller than augment titles. Upscale only
  # the expanded shop search, leaving the hot card-tracking path unchanged.
  if ($bmp.Height -ge $screenH * 0.8 -and $screenH -le 1080) {
    $scale = [math]::Min(2.0, 1440.0 / $screenH)
  }
  $maxWidth = if ($tracking) { 4096.0 } else { 3400.0 }
  $scale = [math]::Min($scale, $maxWidth / $bmp.Width)

  # Use uncompressed BMP instead of PNG to avoid expensive zlib compression on every frame
  $ms = New-Object System.IO.MemoryStream
  try {
    if ($scale -ne 1.0) {
      $newW = [int][math]::Max(1, [math]::Round($bmp.Width * $scale))
      $newH = [int][math]::Max(1, [math]::Round($bmp.Height * $scale))
      $workBmp = [System.Drawing.Bitmap]::new($newW, $newH, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
      $sg = [System.Drawing.Graphics]::FromImage($workBmp)
      try {
        $sg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $sg.DrawImage($bmp, 0, 0, $newW, $newH)
      } finally {
        $sg.Dispose()
      }
    }
    $invScaleX = $bmp.Width / $workBmp.Width
    $invScaleY = $bmp.Height / $workBmp.Height
    $workBmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Bmp)
    $bytes = $ms.ToArray()
  } finally {
    $ms.Dispose()
    if ($workBmp -ne $bmp) { $workBmp.Dispose() }
  }

  $ras = $null
  $outStream = $null
  $writer = $null
  $softBmp = $null
  $wordsList = New-Object System.Collections.ArrayList
  try {
    $ras = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
    $outStream = $ras.GetOutputStreamAt(0)
    $writer = New-Object Windows.Storage.Streams.DataWriter($outStream)
    $writer.WriteBytes($bytes)
    $writer.StoreAsync().GetResults() | Out-Null
    $writer.DetachStream() | Out-Null
    $ras.Seek(0)

    $decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $softBmp = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Await-WinRT ($ocrEngine.RecognizeAsync($softBmp)) ([Windows.Media.Ocr.OcrResult])

    foreach ($line in $result.Lines) {
      $wArr = @($line.Words)
      foreach ($w in $wArr) {
        $r = $w.BoundingRect
        [void]$wordsList.Add(@{
          t = $w.Text
          x = [int]([math]::Round($r.X * $invScaleX) + $offsetX)
          y = [int]([math]::Round($r.Y * $invScaleY) + $offsetY)
          w = [int][math]::Round($r.Width * $invScaleX)
          h = [int][math]::Round($r.Height * $invScaleY)
        })
      }
    }
  } finally {
    if ($null -ne $softBmp) { try { $softBmp.Dispose() } catch {} }
    if ($null -ne $writer) { try { $writer.Dispose() } catch {} }
    if ($null -ne $outStream) { try { $outStream.Dispose() } catch {} }
    if ($null -ne $ras) { try { $ras.Dispose() } catch {} }
    if ($script:frameCount % 60 -eq 0) {
      [System.GC]::Collect(1, [System.GCCollectionMode]::Optimized)
    }
  }

  $bootBoxes = @(Find-BootIcons $bmp $templates $offsetX $offsetY $screenH)
  $sw.Stop()
  return @{
    ok = $true
    lang = $lang.LanguageTag
    screenW = $screenW
    screenH = $screenH
    offsetX = $offsetX
    offsetY = $offsetY
    elapsedMs = [int]$sw.ElapsedMilliseconds
    words = $wordsList
    bootBoxes = $bootBoxes
  }
}

# Signal ready
[Console]::Out.WriteLine((@{ ready = $true; lang = $lang.LanguageTag } | ConvertTo-Json -Compress))
[Console]::Out.Flush()

while ($true) {
  $lineIn = [Console]::In.ReadLine()
  if ($null -eq $lineIn) { break }
  $trimmed = $lineIn.Trim()
  if (-not $trimmed) { continue }

  try {
    $req = $trimmed | ConvertFrom-Json
    if ($req.cmd -eq 'quit') { break }

    if ($req.cmd -eq 'scan') {
      $inGame = [DpiHelper]::IsLeagueGameForeground()
      if ($req.onlyInGame -eq $true -and -not $inGame) {
        $skipOut = @{
          ok = $true
          skipped = $true
          reason = 'not_in_game'
          elapsedMs = 0
          words = @()
        }
        [Console]::Out.WriteLine(($skipOut | ConvertTo-Json -Compress))
        [Console]::Out.Flush()
        continue
      }

      $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      $screenW = $bounds.Width
      $screenH = $bounds.Height

      $region = Get-OcrRegion $req $screenW $screenH
      $bmp = [System.Drawing.Bitmap]::new($region.Width, $region.Height)
      try {
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        try {
          $g.CopyFromScreen($bounds.X + $region.X, $bounds.Y + $region.Y, 0, 0, $region.Size)
        } finally {
          $g.Dispose()
        }
        $out = Invoke-OcrOnBitmap $bmp $region.X $region.Y $screenW $screenH $req.bootTemplates
        $out.inGame = $inGame
      } finally {
        $bmp.Dispose()
      }

      [Console]::Out.WriteLine(($out | ConvertTo-Json -Depth 5 -Compress))
      [Console]::Out.Flush()
    }
    elseif ($req.cmd -eq 'scan_file' -and $req.path) {
      $image = [System.Drawing.Bitmap]::FromFile($req.path)
      try {
        $region = Get-OcrRegion $req $image.Width $image.Height
        $bmp = $image.Clone($region, $image.PixelFormat)
        try {
          $out = Invoke-OcrOnBitmap $bmp $region.X $region.Y $image.Width $image.Height $req.bootTemplates
        } finally {
          $bmp.Dispose()
        }
      } finally {
        $image.Dispose()
      }
      [Console]::Out.WriteLine(($out | ConvertTo-Json -Depth 5 -Compress))
      [Console]::Out.Flush()
    }
    else {
      [Console]::Out.WriteLine((@{ ok = $false; error = 'Unknown command' } | ConvertTo-Json -Compress))
      [Console]::Out.Flush()
    }
  } catch {
    $errOut = @{ ok = $false; error = $_.Exception.Message }
    [Console]::Out.WriteLine(($errOut | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  }
}
