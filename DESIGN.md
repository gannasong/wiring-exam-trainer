---
name: Station 3 wiring trainer
description: A drafting sheet for practicing and checking transformer wiring.
colors:
  light-background: "#f4f0e7"
  light-paper: "#fffcf5"
  light-ink: "#252724"
  light-edge: "#d6cdbf"
  light-action: "#363832"
  light-focus: "#9b510f"
  dark-background: "#252729"
  dark-panel: "#303234"
  dark-canvas: "#181a1d"
  dark-ink: "#f0f0e9"
  dark-edge: "#565555"
  dark-action: "#f0d1a4"
  dark-focus: "#f2ad63"
  connected-peer: "#e34b54"
  la-jumper: "#a51b70"
  splice-marker: "#ec970d"
  pressed-shadow: "#0005"
typography:
  body:
    fontFamily: "system-ui, sans-serif"
    fontSize: "16px"
    lineHeight: 1.55
  section-heading:
    fontSize: "1.25rem"
  app-title:
    fontSize: "1.2rem"
  panel-copy:
    fontSize: ".9375rem"
  control-label:
    fontSize: ".875rem"
  compact-control:
    fontSize: ".8125rem"
  supporting-label:
    fontSize: ".75rem"
  diagram-cut-length:
    fontSize: "17px"
  diagram-terminal:
    fontSize: "10px"
  diagram-pin:
    fontSize: "8px"
rounded:
  inset: "6px"
  control: "8px"
  fallback: "10px"
  canvas: "12px"
  panel: "14px"
spacing:
  tight: "4px"
  toolbar: "6px"
  gutter: "12px"
  section: "16px"
---

# Station 3 design system

## Overview

Treat the pole as the working surface. The light theme uses warm drafting paper and crisp ink. The dark theme uses graphite and one warm focus accent. Use the same composition in both themes.

## Colors

Keep each wire class distinct on the canvas in both themes. Use text and shape along with color to show fixed, selected, missing, and incorrect wires.

| Wire or mark | Light paper | Dark graphite |
| --- | --- | --- |
| Secondary or tank link and fixed X3–X2 bridge | `#a82834` | `#ff8891` |
| HV tap | `#297da8` | `#7ccfff` |
| COS to LA jumper | `#a51b70` | `#ff82cb` |
| Primary | `#b74c13` | `#ff965d` |
| LV drop | `#866300` | `#f4d555` |
| Arrester chain | `#684598` | `#d4b3ff` |
| Ground branch | `#08734a` | `#75dfa9` |
| Preset delta | `#24282c` | `#dce4e9` |
| Connected peer ring | `#e34b54` | `#e34b54` |
| C-sleeve mark | `#ec970d` | `#ec970d` |

Achieve at least 3:1 against the canvas for circuit strokes, fixed links, and terminal marks. Preserve dashed bridge and preset patterns when adapting the palette.

## Typography

Use the system sans-serif stack and keep the Traditional Chinese text readable at phone size. Use tabular numerals for timers, counters, and cut lengths. SVG labels use their own viewBox units, 8–17 units depending on the label's role, so they scale with the drawing.

## Layout

Use two tabs. Practice opens by default and holds the shared question picker, expandable original prompt, pole, and working controls. Reference holds the canonical diagram, full prompt, cut lengths, grounding notes, and progress. Both use the same active problem and keep its in-progress wires.

Give the pole the remaining viewport height in collapsed Practice. The pole has a 530:680 aspect ratio and a 500px Practice width cap. Keep a 20px hint row. Anchor controls above and below the pole, and give long grading and wire lists their own scroll regions. Preserve at least 44 CSS pixels for mobile controls. Taps near tightly spaced terminals use distance to resolve the intended target in the full diagram.

## Elevation & Depth

Use surface tone and subtle shadow to separate the canvas and disclosures. The raised combination uses a 1px/2px contact shadow and an 8px/22px ambient shadow. Use borders for diagram ink, separators, and control state.

## Shapes

Keep adjacent corner radii concentric. Subtract the padding inset from the enclosing radius when nesting a surface.

## Components

Use pressed and focus states without changing control dimensions. Apply 150ms ease-out to local shadow feedback and remove the transition for reduced motion. Keep wire edits immediate. Apply the stored theme before the first paint.
