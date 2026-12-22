import random, string
from PIL import Image, ImageDraw, ImageFont
random.seed(7)
text = "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(5))
font = ImageFont.truetype("C:/Windows/Fonts/arial.ttf", 34)
img = Image.new("RGB", (150, 46), (255, 255, 255))
d = ImageDraw.Draw(img)
for j, ch in enumerate(text):
    d.text((12 + j * 27, 4), ch, font=font, fill=(random.randint(0, 120),) * 3)
for _ in range(2):
    d.line([(random.randint(0, 150), random.randint(0, 46)) for _ in range(2)], fill=(180,) * 3, width=1)
img.save(r"E:\dev_test\agent-runs\captcha-solver\test\fixtures\fixture-captcha.png")
open(r"E:\dev_test\agent-runs\captcha-solver\test\fixtures\fixture-truth.txt", "w").write(text)
print(text)
