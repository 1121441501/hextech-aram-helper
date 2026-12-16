using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

// Loaded by Windows PowerShell 5.1. Coordinates returned to the OCR worker are
// relative to its original crop, even when the game runs at 4K.
public static class BootMatcher
{
    public sealed class Match
    {
        public string id;
        public int x, y, w, h;
        internal double score;
    }

    // Use one small, antialiased surface for every icon and HUD scale.
    static int[] Pixels(Bitmap source, int width, int height)
    {
        using (var image = new Bitmap(width, height, PixelFormat.Format32bppArgb))
        {
            using (var g = Graphics.FromImage(image))
            {
                g.InterpolationMode = InterpolationMode.HighQualityBilinear;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.DrawImage(source, 0, 0, width, height);
            }
            var bits = image.LockBits(new Rectangle(0, 0, width, height),
                ImageLockMode.ReadOnly, image.PixelFormat);
            int[] pixels = new int[width * height];
            try { Marshal.Copy(bits.Scan0, pixels, 0, pixels.Length); }
            finally { image.UnlockBits(bits); }
            return pixels;
        }
    }

    // Ignore the outer frame, which can change colour on hover or selection.
    const int Grid = 8, N = Grid * Grid;
    static int[] Offsets(int size, int stride)
    {
        int[] offsets = new int[N];
        for (int i = 0; i < N; ++i)
            offsets[i] = (i / Grid * 2 + 3) * size / 20 * stride + (i % Grid * 2 + 3) * size / 20;
        return offsets;
    }

    static int Light(int pixel)
    {
        return ((pixel >> 16 & 255) + 2 * (pixel >> 8 & 255) + (pixel & 255)) / 4;
    }

    // Centre each channel once per template. Multiplying by N avoids rounding.
    static double Centre(int[] icon)
    {
        int[] sum = new int[3];
        for (int i = 0; i < icon.Length; ++i) sum[i % 3] += icon[i];
        double energy = 0;
        for (int i = 0; i < icon.Length; ++i)
        {
            icon[i] = icon[i] * N - sum[i % 3];
            energy += icon[i] * icon[i];
        }
        return energy / N;
    }

    // Zero-mean RGB correlation tolerates a dim shop icon when unaffordable.
    // Reject flat patches and compare texture independently of average colour.
    static double Correlation(int[] image, int start, int[] offsets, int[] icon, double energy)
    {
        int r = 0, g = 0, b = 0, dot = 0, square = 0;
        for (int i = 0; i < N; ++i)
        {
            int p = image[start + offsets[i]];
            int red = p >> 16 & 255, green = p >> 8 & 255, blue = p & 255;
            r += red; g += green; b += blue;
            square += red * red + green * green + blue * blue;
            dot += red * icon[i * 3] + green * icon[i * 3 + 1] + blue * icon[i * 3 + 2];
        }
        int variance = N * square - (r * r + g * g + b * b);
        if (variance < N * N * 3 * 36 || dot <= 0) return 0;
        return dot / Math.Sqrt(variance * energy);
    }

    static Match Search(int[] image, int[] light, int width, int height, Bitmap bitmap)
    {
        var best = new Match { score = 0.82 };
        int[] pixels = Pixels(bitmap, 10, 10);
        int[] indices = Offsets(10, 10);
        int[] icon = new int[N * 3], grey = new int[N * 3];
        int[] hi = new int[4], lo = new int[4];
        // A few high-contrast pairs discard empty UI and most other items
        // before evaluating all the samples. Take one pair in each quadrant.
        for (int i = 0; i < N; ++i)
        {
            int p = pixels[indices[i]];
            for (int c = 0; c < 3; ++c)
            {
                icon[i * 3 + c] = (p >> (16 - 8 * c)) & 255;
                grey[i * 3 + c] = Light(p);
            }
            int q = (i / Grid / 4) * 2 + (i % Grid / 4);
            if (i % 4 == 0 && i / Grid % 4 == 0) hi[q] = lo[q] = i;
            if (Light(p) > Light(pixels[indices[hi[q]]])) hi[q] = i;
            if (Light(p) < Light(pixels[indices[lo[q]]])) lo[q] = i;
        }
        double energy = Centre(icon), greyEnergy = Centre(grey);
        if (energy == 0) return null;
        // Roughly 23-90 px at 1080p. Try common shop sizes before the extremes.
        foreach (int size in new[] { 16, 18, 14, 20, 13, 22, 12, 11, 10, 9, 24, 26, 28, 30, 32, 34, 36 })
        {
            int[] d = Offsets(size, width);
            int h0 = d[hi[0]], h1 = d[hi[1]], h2 = d[hi[2]], h3 = d[hi[3]];
            int l0 = d[lo[0]], l1 = d[lo[1]], l2 = d[lo[2]], l3 = d[lo[3]];
            for (int y = 0; y <= height - size; ++y)
            for (int x = 0, pos = y * width; x <= width - size; ++x, ++pos)
            {
                if (light[pos + h0] <= light[pos + l0] + 6 || light[pos + h1] <= light[pos + l1] + 6 ||
                    light[pos + h2] <= light[pos + l2] + 6 || light[pos + h3] <= light[pos + l3] + 6) continue;
                double score = Correlation(image, pos, d, icon, energy);
                // The shop can also desaturate disabled items.
                if (score < best.score && score > 0.30 && greyEnergy > 0)
                    score = Correlation(image, pos, d, grey, greyEnergy);
                if (score <= best.score) continue;
                best.score = score;
                best.x = x; best.y = y; best.w = best.h = size;
                if (best.score >= 0.94) return best;
            }
        }
        return best.w == 0 ? null : best;
    }

    public static Match[] Find(Bitmap image, string[] ids, string[] paths, int screenHeight)
    {
        var matches = new List<Match>();
        if (screenHeight <= 0 || ids == null || paths == null || ids.Length == 0) return matches.ToArray();
        double scale = Math.Min(1, 432.0 / screenHeight);
        int width = (int)Math.Round(image.Width * scale), height = (int)Math.Round(image.Height * scale);
        if (width < 10 || height < 10) return matches.ToArray();
        int[] pixels = Pixels(image, width, height);
        int[] light = Array.ConvertAll(pixels, Light);
        for (int i = 0; i < Math.Min(ids.Length, paths.Length); ++i)
        {
            if (!System.IO.File.Exists(paths[i])) continue;
            Match m;
            try
            {
                using (var icon = new Bitmap(paths[i])) m = Search(pixels, light, width, height, icon);
            }
            catch (ArgumentException) { continue; } // Invalid or incomplete cached icon.
            if (m == null) continue;
            m.id = ids[i];
            m.x = (int)Math.Round(m.x / scale);
            m.y = (int)Math.Round(m.y / scale);
            m.w = m.h = (int)Math.Round(m.w / scale);
            matches.Add(m);
        }
        matches.Sort((a, b) => b.score.CompareTo(a.score));
        var result = new List<Match>();
        foreach (var m in matches)
            if (!result.Exists(p => Math.Abs(m.x - p.x) < m.w / 2 && Math.Abs(m.y - p.y) < m.h / 2))
                result.Add(m);
        return result.ToArray();
    }
}
