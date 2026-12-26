"""Generate crisp 16x16, 48x48, and 128x128 PNG icons for Fuse Bead Studio.

Uses only the Python standard library (struct + zlib) so no third-party
packages are required.
"""

import os
import struct
import zlib


def write_png(path, width, height, pixels):
    """Write an RGBA pixel array (list of rows of (r,g,b,a)) as a PNG file."""
    def chunk(chunk_type, data):
        c = chunk_type + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    raw = bytearray()
    for row in pixels:
        raw.append(0)  # filter type 0 (None)
        for r, g, b, a in row:
            raw.extend((r, g, b, a))

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def clamp(v):
    return max(0, min(255, int(round(v))))


def blend(dst, src, alpha):
    if alpha <= 0:
        return dst
    if alpha >= 1:
        return src
    dr, dg, db, da = dst
    sr, sg, sb, sa = src
    a_s = (sa / 255.0) * alpha
    a_d = da / 255.0
    out_a = a_s + a_d * (1.0 - a_s)
    if out_a <= 1e-6:
        return (0, 0, 0, 0)
    out_r = (sr * a_s + dr * a_d * (1.0 - a_s)) / out_a
    out_g = (sg * a_s + dg * a_d * (1.0 - a_s)) / out_a
    out_b = (sb * a_s + db * a_d * (1.0 - a_s)) / out_a
    return (clamp(out_r), clamp(out_g), clamp(out_b), clamp(out_a * 255))


def render_icon(size):
    # Rounded square dark slate badge with a colorful 3x3 grid of hollow fuse beads
    bg_dark = (22, 26, 40, 255)
    bg_rim = (48, 56, 84, 255)
    hole_col = (18, 21, 33, 255)

    # 3x3 playful fuse bead palette
    beads = [
        [(255, 89, 100, 255), (255, 190, 11, 255), (56, 176, 0, 255)],
        [(255, 128, 0, 255),  (255, 255, 255, 255), (58, 134, 255, 255)],
        [(255, 0, 110, 255),  (131, 56, 236, 255),  (0, 187, 249, 255)],
    ]

    pad = size * 0.04
    radius = size * 0.24
    half = size / 2.0
    inner_half = half - pad - radius

    pixels = [[(0, 0, 0, 0) for _ in range(size)] for _ in range(size)]

    # Super-sample 3x3 for crisp anti-aliased edges
    ss = 3
    for y in range(size):
        for x in range(size):
            ar = ag = ab = aa = 0.0
            for sy in range(ss):
                for sx in range(ss):
                    px = x + (sx + 0.5) / ss
                    py = y + (sy + 0.5) / ss

                    # Rounded rect SDF
                    dx = max(abs(px - half) - inner_half, 0.0)
                    dy = max(abs(py - half) - inner_half, 0.0)
                    dist = (dx * dx + dy * dy) ** 0.5 - radius
                    if dist > 0.5:
                        continue

                    col = bg_dark
                    if dist > -max(1.0, size * 0.035):
                        col = bg_rim

                    # Draw 3x3 fuse beads inside badge
                    margin = size * 0.16
                    grid_span = size - 2 * margin
                    cell = grid_span / 3.0
                    gx = px - margin
                    gy = py - margin
                    if 0 <= gx < grid_span and 0 <= gy < grid_span:
                        ci = min(2, int(gx / cell))
                        ri = min(2, int(gy / cell))
                        cx = (ci + 0.5) * cell
                        cy = (ri + 0.5) * cell
                        bdx = gx - cx
                        bdy = gy - cy
                        bdist = (bdx * bdx + bdy * bdy) ** 0.5
                        outer_r = cell * 0.44
                        hole_r = cell * 0.17

                        if bdist <= outer_r:
                            base = beads[ri][ci]
                            if bdist <= hole_r:
                                col = hole_col
                            else:
                                # Subtle top-left bevel highlight + bottom-right shade
                                nx = bdx / outer_r
                                ny = bdy / outer_r
                                light = -(nx * 0.55 + ny * 0.75)
                                factor = 1.0 + light * 0.22
                                col = (
                                    clamp(base[0] * factor),
                                    clamp(base[1] * factor),
                                    clamp(base[2] * factor),
                                    255,
                                )

                    ar += col[0]
                    ag += col[1]
                    ab += col[2]
                    aa += col[3]
            n = ss * ss
            pixels[y][x] = (clamp(ar / n), clamp(ag / n), clamp(ab / n), clamp(aa / n))
    return pixels


def main():
    out_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icons")
    os.makedirs(out_dir, exist_ok=True)
    for size in (16, 48, 128):
        path = os.path.join(out_dir, f"icon-{size}.png")
        write_png(path, size, size, render_icon(size))
        print(f"Generated {path} ({size}x{size})")


if __name__ == "__main__":
    main()
