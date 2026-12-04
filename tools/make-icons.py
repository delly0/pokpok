"""Builds every icon size from public/favicon.svg (the one source of truth).
Run: python3 tools/make-icons.py   (needs Python playwright + Pillow)"""
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image
import io

pub = Path(__file__).resolve().parent.parent / "public"
svg = (pub / "favicon.svg").read_text()

def render(page, size):
    page.set_viewport_size({"width": size, "height": size})
    page.set_content(f'<body style="margin:0;background:transparent">{svg.replace("<svg ", f"<svg width=\"{size}\" height=\"{size}\" ", 1)}</body>')
    return page.screenshot(omit_background=True, clip={"x": 0, "y": 0, "width": size, "height": size})

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page()
    sizes = {"icon-192.png": 192, "icon-512.png": 512, "apple-touch-icon.png": 180, "favicon-32.png": 32}
    for name, size in sizes.items():
        (pub / name).write_bytes(render(pg, size))
    ico = [Image.open(io.BytesIO(render(pg, s))).convert("RGBA") for s in (16, 32, 48)]
    ico[-1].save(pub / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)], append_images=ico[:-1])
    b.close()
print("icons written")
