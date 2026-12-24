#!/usr/bin/env python3
"""
把下载的图库照片处理成「封面背景」：**居中裁成正方形** → 缩到目标边长 → 可选高斯模糊 → 重新压 JPEG。

用法：python3 tools/lib/cover-image.py <src> <dst> <side> <blur> <quality>
输出：JSON { width, height, bytes }

⭐ 封面是 1:1：只在首页句子屏做全屏背景（竖屏按高度铺满、横向居中裁）。
   所以存储时一次裁齐；所有来源（自动搜图 / 手工上传）都是同一个正方形。
⚠️ blur 传 0 = 不模糊：干净靠「选图」保证，不靠后期糊掉。
"""
import json
import sys

from PIL import Image, ImageFilter, ImageOps

src, dst, side_s, blur_s, quality_s = sys.argv[1:6]
side = int(side_s)
blur = float(blur_s)
quality = int(quality_s)

im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
# ⭐ 居中裁成正方形：取短边，左右 / 上下居中切齐
if im.width != im.height:
    edge = min(im.width, im.height)
    left = (im.width - edge) // 2
    top = (im.height - edge) // 2
    im = im.crop((left, top, left + edge, top + edge))
if im.width != side:
    im = im.resize((side, side), Image.LANCZOS)
if blur > 0:
    im = im.filter(ImageFilter.GaussianBlur(radius=blur))
im.save(dst, "JPEG", quality=quality, optimize=True, progressive=True)
print(json.dumps({"width": im.width, "height": im.height, "bytes": __import__("os").path.getsize(dst)}))
