# Run without arguments for offline tests, or pass -IconDir server/cache/shop/<ddv>
# to test the same layouts with the actual cached shop images.
param([string]$IconDir)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -Path (Join-Path $PSScriptRoot '../server/services/bootMatcher.cs')

function New-TestIcon([string]$path, [int]$seed) {
    $rng = [Random]::new($seed)
    $icon = [Drawing.Bitmap]::new(8, 8)
    try {
        for ($y = 0; $y -lt 8; $y++) {
            for ($x = 0; $x -lt 8; $x++) {
                $icon.SetPixel($x, $y, [Drawing.Color]::FromArgb($rng.Next(256), $rng.Next(256), $rng.Next(256)))
            }
        }
        $icon.Save($path, [Drawing.Imaging.ImageFormat]::Png)
    } finally { $icon.Dispose() }
}

function Test-Layout([int]$height, [int]$baseSize, [int]$dim, [switch]$Grey) {
    $size = [int]($baseSize * $height / 1080)
    $frame = [Drawing.Bitmap]::new([int](1.62 * $height), [int](0.65 * $height))
    try {
        $g = [Drawing.Graphics]::FromImage($frame)
        $shade = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb($dim, 8, 12, 19))
        $attrs = [Drawing.Imaging.ImageAttributes]::new()
        $expected = @{}
        try {
            $g.Clear([Drawing.Color]::FromArgb(12, 28, 36))
            $g.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBilinear
            $g.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::Half
            if ($Grey) {
                $matrix = [Drawing.Imaging.ColorMatrix]::new()
                $matrix.Matrix00 = $matrix.Matrix01 = $matrix.Matrix02 = 0.3
                $matrix.Matrix10 = $matrix.Matrix11 = $matrix.Matrix12 = 0.59
                $matrix.Matrix20 = $matrix.Matrix21 = $matrix.Matrix22 = 0.11
                $attrs.SetColorMatrix($matrix)
            }
            for ($i = 0; $i -lt 20; $i++) {
                $g.DrawRectangle([Drawing.Pens]::Gold, 20 + $i * $size, 10, $size - 3, $size - 3)
            }
            $negative = [BootMatcher]::Find($frame, $ids, $paths, $height)
            if ($negative.Count) { throw "Unexpected match in empty shop: $($negative.id)" }

            for ($i = 0; $i -lt $ids.Count; $i++) {
                $x = 67 + ($i % 4) * ($size + 11)
                $y = 53 + ($size + 9) * (1 + [Math]::Floor($i / 4))
                $expected[$ids[$i]] = [Drawing.Rectangle]::new($x, $y, $size, $size)
                $icon = [Drawing.Bitmap]::new($paths[$i])
                try { $g.DrawImage($icon, $expected[$ids[$i]], 0, 0, $icon.Width, $icon.Height, [Drawing.GraphicsUnit]::Pixel, $attrs) }
                finally { $icon.Dispose() }
                $g.FillRectangle($shade, $expected[$ids[$i]])
            }
        } finally {
            $g.Dispose()
            $shade.Dispose()
            $attrs.Dispose()
        }

        $timer = [Diagnostics.Stopwatch]::StartNew()
        $found = [BootMatcher]::Find($frame, $ids, $paths, $height)
        $timer.Stop()
        foreach ($m in $found) {
            $box = $expected[$m.id]
            $tol = [Math]::Ceiling(0.14 * $size)
            if (!$box -or [Math]::Abs($m.x - $box.X) -gt $tol -or [Math]::Abs($m.y - $box.Y) -gt $tol -or
                [Math]::Abs($m.w - $size) -gt $tol -or $m.w -ne $m.h) { throw "Misplaced icon $($m.id)" }
            $expected.Remove($m.id)
        }
        if ($expected.Count) { throw "Missed icons at $($height)p: $($expected.Keys)" }
        Write-Output "$($height)p, $size px: $($found.Count) icons in $($timer.ElapsedMilliseconds) ms"
    } finally { $frame.Dispose() }
}

$temp = $null
$ids = '3006', '3008', '3009', '3020', '3047', '3111', '3158'
try {
    if (!$IconDir) {
        $temp = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid().ToString())
        $IconDir = [IO.Directory]::CreateDirectory($temp).FullName
    }
    $paths = foreach ($id in $ids) { Join-Path $IconDir "$id.png" }
    if ($temp) {
        for ($i = 0; $i -lt $ids.Count; $i++) { New-TestIcon $paths[$i] ([int]$ids[$i]) }
    }
    Test-Layout 720 36 0
    Test-Layout 1080 44 150
    Test-Layout 2160 56 100
    Test-Layout 2160 48 125 -Grey
} finally {
    if ($temp) {
        foreach ($path in $paths) { [IO.File]::Delete($path) }
        [IO.Directory]::Delete($temp)
    }
}
