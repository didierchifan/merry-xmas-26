# Card artwork

Put your illustrations here, then run `npm run cards`:

| File                       | Side                                             |
| -------------------------- | ------------------------------------------------ |
| `front.svg` or `front.png` | Front (shared by every card), under the QR code  |
| `back.svg` or `back.png`   | Back (shared by every card), under the AR marker |

Until a file exists, `npm run cards` uses a placeholder. If both formats exist, the SVG wins.

## Size

Draw at **91.6 × 60 mm**: the 85.6 × 54 mm card plus 3 mm bleed on every side. Run `npm run cards`
once and open `print/art-template-front.svg` / `print/art-template-back.svg` for a guide showing the
bleed, the cut line, the safe area and where the QR code or marker goes.

- **PNG**: at least 1082 × 709 px (300 dpi); 2164 × 1417 px (600 dpi) is ideal.
- **SVG**: give the root element a `viewBox`. Convert text to outlines and embed any images; linked
  files and fonts that aren't installed will be missing.
- Other aspect ratios are scaled to cover the card and cropped from the centre. `npm run cards` warns
  when that happens.

## What's printed on top

- **Front**: the QR code on a white plate in the bottom-right corner.
- **Back**: the AR marker, centred, with its white margin (50 × 50 mm). Your art can be anything
  around it. The white margin is what lets the camera find the marker, so it is always printed above
  the art.
