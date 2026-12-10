# OCR accuracy on real scale photos

The OCR has only been measured on generated images (`npm run eval:ocr -- --synthetic`). This folder is for the real measurement.

## Taking the photos (15–20 minutes at a counter)

1. Use the shop's own jewellery scale and a phone, the way the counter camera would see it.
2. Take 15–20 photos. Vary them on purpose. Include:
   - different weights: a ring (2–5 g), a chain (10–30 g), a bangle set (40+ g);
   - glare from the shop lights, a slight angle, and one or two a little out of focus;
   - both a bright and a dim setting, if the scale has one.
3. Name each photo after what the display really shows, in grams:
   `scale_4.536.jpg`, `scale_20.000.jpg`, `scale_18.40_glare.jpg`.
   Anything after a second `_` is a note and is ignored.

## Measuring

```
npm run eval:ocr -- eval/real-photos
```

It prints each photo's reading and three numbers:

- **correct**: readings that matched the display;
- **sent to operator**: readings below 90% confidence, which the console asks a person to confirm;
- **wrong but confident**: wrong readings the console would not have questioned. This is the number that matters most. The script exits with code 2 if it is above zero.

Copy the summary into the README's "Known gaps" with the date and the scale model, so the figure can be quoted instead of "unmeasured".

Bills can be added too, with a `labels.json` in this folder (format at the top of `scripts/eval-ocr.mjs`). When `labels.json` exists, the photo names are not read as labels.
