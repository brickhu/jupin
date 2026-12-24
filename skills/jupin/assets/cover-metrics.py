#!/usr/bin/env python3
"""输出封面图的「复杂度」：边缘密度（越小越干净）。用法：cover-metrics.py <file>"""
import json
import sys

from PIL import Image, ImageFilter, ImageStat

im = Image.open(sys.argv[1]).convert("RGB").resize((256, 256))
edge = ImageStat.Stat(im.filter(ImageFilter.FIND_EDGES).convert("L")).mean[0]
print(json.dumps({"edge": round(edge, 2), "width": im.width, "height": im.height}))
