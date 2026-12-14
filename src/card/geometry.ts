/**
 * Physical card layout in mm, shared by the print scripts and the AR scene (Phase 4 places the
 * occluder and the tree relative to the marker using these numbers).
 */

/**
 * ISO/IEC 7810 ID-1 (CR80) card, portrait: width and height are as the card is printed and held,
 * front and back upright (the marker is upright on the back).
 */
export const CARD_WIDTH_MM = 54
export const CARD_HEIGHT_MM = 85.6
export const CARD_CORNER_RADIUS_MM = 3.18

/** Artwork extends this far past the cut on every side. */
export const BLEED_MM = 3
/** Keep text and important artwork this far inside the cut. */
export const SAFE_MARGIN_MM = 3

/** Artboard size of one card face, bleed included. */
export const FACE_WIDTH_MM = CARD_WIDTH_MM + 2 * BLEED_MM
export const FACE_HEIGHT_MM = CARD_HEIGHT_MM + 2 * BLEED_MM

/** Centre of the AR marker on the card back, measured from the back's top-left corner (at the cut). */
export const MARKER_CENTER_ON_BACK_MM = { x: CARD_WIDTH_MM / 2, y: CARD_HEIGHT_MM / 2 } as const

/*
 * In the AR scene, positions are in the marker's frame: origin at the marker centre, x towards the
 * printed right, y towards the printed top, z out of the card, in mm here (metres in three.js).
 */

/** Centre of the card in the marker frame. */
export const CARD_CENTER_IN_MARKER_MM = {
  x: CARD_WIDTH_MM / 2 - MARKER_CENTER_ON_BACK_MM.x,
  y: MARKER_CENTER_ON_BACK_MM.y - CARD_HEIGHT_MM / 2,
} as const

/** Where the trunk comes out of the card, in the marker frame: the middle of the marker. */
export const TREE_ORIGIN_MM = { x: 0, y: 0 } as const
