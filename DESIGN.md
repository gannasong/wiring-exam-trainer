# Station 3 design system

## Overview

Treat the pole as the working surface. The light theme uses warm drafting paper and crisp ink. The dark theme uses graphite and one warm focus accent. Use the same composition in both themes.

## Colors

Keep each wire class distinct on the canvas in both themes. Use text and shape along with color to show fixed, selected, missing, and incorrect wires.

## Typography

Use the system sans-serif stack and keep the Traditional Chinese text readable at phone size. Use tabular numerals for timers, counters, and cut lengths.

## Layout

Use two tabs. Practice opens by default and holds the shared question picker, expandable original prompt, pole, and working controls. Reference holds the canonical diagram, full prompt, cut lengths, grounding notes, and progress. Both use the same active problem and keep its in-progress wires.

Give the pole the remaining viewport height in collapsed practice. Reserve a fixed row for the interaction hint. Preserve at least 44 CSS pixels for mobile controls.

## Elevation & Depth

Use surface tone and subtle shadow to separate the canvas and disclosures. Use borders for diagram ink, separators, and control state.

## Shapes

Keep adjacent corner radii concentric. Subtract the padding inset from the enclosing radius when nesting a surface.

## Components

Use pressed and focus states without changing control dimensions. Apply brief transitions only to local feedback and honor reduced motion. Keep wire edits immediate.
