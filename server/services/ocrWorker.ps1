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

function Invoke-OcrOnBitmap([System.Drawing.Bitmap]$bmp, [int]$offsetX, [int]$offsetY, [int]$screenW, [int]$screenH) {
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $script:frameCount++

  # Keep 1080p crops native 1:1; fast-downscale 2K/4K crops to 1600px wide (~5x faster WinRT OCR)
  $workBmp = $bmp
  $ownsWorkBmp = $false
  $invScale = 1.0
  $maxOcrWidth = 1760
  if ($bmp.Width -gt $maxOcrWidth) {
    $targetW = 1600
    $downScale = [double]$targetW / [double]$bmp.Width
    $invScale = 1.0 / $downScale
    $newW = $targetW
    $newH = [int][math]::Max(1, [math]::Round($bmp.Height * $downScale))
    $scaled = New-Object System.Drawing.Bitmap($newW, $newH, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $sg = [System.Drawing.Graphics]::FromImage($scaled)
    $sg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::Bilinear
    $sg.DrawImage($bmp, 0, 0, $newW, $newH)
    $sg.Dispose()
    $workBmp = $scaled
    $ownsWorkBmp = $true
  }

  # Use uncompressed BMP instead of PNG to avoid expensive zlib compression on every frame
  $ms = New-Object System.IO.MemoryStream
  try {
    $workBmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Bmp)
    $bytes = $ms.ToArray()
  } finally {
    $ms.Dispose()
    if ($ownsWorkBmp) { $workBmp.Dispose() }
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
    $sw.Stop()

    foreach ($line in $result.Lines) {
      $wArr = @($line.Words)
      foreach ($w in $wArr) {
        $r = $w.BoundingRect
        [void]$wordsList.Add(@{
          t = $w.Text
          x = [int]([math]::Round($r.X * $invScale) + $offsetX)
          y = [int]([math]::Round($r.Y * $invScale) + $offsetY)
          w = [int][math]::Round($r.Width * $invScale)
          h = [int][math]::Round($r.Height * $invScale)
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

  return @{
    ok = $true
    lang = $lang.LanguageTag
    screenW = $screenW
    screenH = $screenH
    offsetX = $offsetX
    offsetY = $offsetY
    elapsedMs = [int]$sw.ElapsedMilliseconds
    words = $wordsList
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
      if ($req.onlyInGame -eq $true -and -not [DpiHelper]::IsLeagueGameForeground()) {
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

      # Crop wide central band to cover both 3-card normal rounds and 4-card Jhin encounter (x: 4%..96%, y: 12%..74%)
      $cropX = [int]([math]::Floor($screenW * 0.04))
      $cropY = [int]([math]::Floor($screenH * 0.12))
      $cropW = [int]([math]::Floor($screenW * 0.92))
      $cropH = [int]([math]::Floor($screenH * 0.62))

      $bmp = New-Object System.Drawing.Bitmap($cropW, $cropH)
      try {
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.CopyFromScreen($bounds.X + $cropX, $bounds.Y + $cropY, 0, 0, (New-Object System.Drawing.Size($cropW, $cropH)))
        $g.Dispose()
        $out = Invoke-OcrOnBitmap $bmp ($bounds.X + $cropX) ($bounds.Y + $cropY) $screenW $screenH
      } finally {
        $bmp.Dispose()
      }

      [Console]::Out.WriteLine(($out | ConvertTo-Json -Depth 5 -Compress))
      [Console]::Out.Flush()
    }
    elseif ($req.cmd -eq 'scan_file' -and $req.path) {
      $bmp = [System.Drawing.Bitmap]::FromFile($req.path)
      try {
        $out = Invoke-OcrOnBitmap $bmp 0 0 $bmp.Width $bmp.Height
      } finally {
        $bmp.Dispose()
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
