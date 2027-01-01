"""Run the shop's own calculation without SDK or network. replay.py also tests the real plugin."""

import sys

from rules import packing_text
from shop import shop_request

question = sys.argv[1] if len(sys.argv) > 1 else "A、箱に詰めたら何ケース分？"
for screen, box, shipping_case in [("売場", 6, 6), ("配送", 6, 12), ("未選択", 6, None)]:
    request = shop_request(question, box, shipping_case)
    text = None
    if request and request[0] == "A":
        text = packing_text({"bottles": 25, "confirmed": True}, request[1])
    print(screen, text or "補足なし")
