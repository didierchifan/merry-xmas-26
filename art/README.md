# Card artwork

Put your illustrations here, then run `npm run cards`:

| File                       | Side                                                    |
| -------------------------- | ------------------------------------------------------- |
| `front.svg` or `front.png` | Front (shared by every card), under the QR code         |
| `back.svg` or `back.png`   | Back (shared by every card), under the card's AR marker |

Until a file exists, `npm run cards` uses a placeholder. If both formats exist, the SVG wins.

## Size

Draw at **60 × 91.6 mm**, portrait: the 54 × 85.6 mm card plus 3 mm bleed on every side. Run `npm run cards`
once and open `print/art-template-front.svg` / `print/art-template-back.svg` for a guide showing the
bleed, the cut line, the safe area and where the QR code or marker goes.

- **PNG**: at least 709 × 1082 px (300 dpi); 1417 × 2164 px (600 dpi) is ideal.
- **SVG**: give the root element a `viewBox`. Convert text to outlines and embed any images; linked
  files and fonts that aren't installed will be missing.
- Other aspect ratios are scaled to cover the card and cropped from the centre. `npm run cards` warns
  when that happens.

## What's printed on top

- **Front**: the QR code on a white plate in the bottom-right corner.
- **Back**: the card's AR marker, centred, with its white margin (45 × 45 mm). Your art can be anything
  around it. The white margin is what lets the camera find the marker, so it is always printed above
  the art.
