#!/usr/bin/env python3
"""
把下载的图库照片处理成「封面背景」：缩到目标宽 + 高斯模糊 + 重新压 JPEG。

用法：python3 tools/lib/cover-image.py <src> <dst> <width> <blur> <quality>
输出：JSON { width, height, bytes }

⚠️ 为什么必须模糊：图库按句义搜出来的照片再"干净"也有可辨认主体/纹理，
   铺到整屏会跟正文抢注意力。模糊后只保留色块与光影，才是背景。
"""
import json
import sys

from PIL import Image, ImageFilter, ImageOps

src, dst, width_s, blur_s, quality_s = sys.argv[1:6]
width = int(width_s)
blur = float(blur_s)
quality = int(quality_s)

im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
if im.width > width:
    im = im.resize((width, max(1, round(im.height * width / im.width))), Image.LANCZOS)
if blur > 0:
    im = im.filter(ImageFilter.GaussianBlur(radius=blur))
im.save(dst, "JPEG", quality=quality, optimize=True, progressive=True)
print(json.dumps({"width": im.width, "height": im.height, "bytes": __import__("os").path.getsize(dst)}))
