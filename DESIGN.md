---
name: Pagewright
description: A PDF editor that runs in the browser. Quiet dark chrome, bright paper.
colors:
  canvas: "#08090a"
  cell: "#0b0c0d"
  panel: "#0f1011"
  card: "#191a1c"
  raise: "#1c1d20"
  raise-hover: "#26282c"
  text: "#f7f8f8"
  text-secondary: "#d0d6e0"
  text-muted: "#9298a1"
  accent: "#ff7a5c"
  accent-soft: "#45201a"
  on-accent: "#2a0c05"
  cta: "#eceded"
  cta-hover: "#ffffff"
  on-cta: "#08090a"
  paper: "#f4f5f7"
  hairline: "#ffffff14"
  edge-lit: "#ffffff1c"
typography:
  statement:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "clamp(2.5rem, 1.1rem + 5vw, 4.5rem)"
    fontWeight: 510
    lineHeight: 1.04
    letterSpacing: "-0.032em"
  display:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "clamp(2.5rem, 1.5rem + 3.6vw, 4rem)"
    fontWeight: 590
    lineHeight: 1.05
    letterSpacing: "-0.028em"
  headline:
    fontFamily: "Inter, system-ui, sans-serif"
    fontSize: "clamp(1.625rem, 1.3rem + 1.4vw, 2.25rem)"
    fontWeight: 590
    lineHeight: 1.22
    letterSpacing: "-0.018em"
  lead:
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.6
  body:
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.6
  small:
    fontSize: "0.8125rem"
    fontWeight: 400
rounded:
  paper: "4px"
  control: "8px"
  field: "12px"
  frame: "14px"
  pill: "99px"
spacing:
  page-edge: "clamp(18px, 4vw, 48px)"
  section: "clamp(72px, 10vw, 144px)"
  cell: "26px"
components:
  button-primary:
    backgroundColor: "{colors.cta}"
    textColor: "{colors.on-cta}"
    rounded: "{rounded.pill}"
    height: "46px"
    padding: "0 21px"
  button-primary-hover:
    backgroundColor: "{colors.cta-hover}"
  button-secondary:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.text}"
    rounded: "{rounded.pill}"
    height: "46px"
  button-secondary-hover:
    backgroundColor: "{colors.raise-hover}"
  cell:
    backgroundColor: "{colors.cell}"
    padding: "20px 26px 28px"
  tool-row:
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.control}"
    height: "38px"
---

# Design System: Pagewright

## Overview

**Creative North Star: "A lit page on a dark desk"**

The interface is a near-black desk that stays out of the way, and the document is the only bright thing on it. The language is borrowed from Linear: tight Inter headings, hairline borders instead of boxes and shadows, and the product itself as the picture. What makes it Pagewright's own is the paper. Every illustration is a white sheet with something being done to it.

- Always dark on the landing page. The editor follows the person's light or dark setting and uses the same neutral greys.
- One accent, the warm red of a correcting pen. It means "this is selected or being edited".
- Motion shows a tool working. It is not decoration.

## Colors

Neutral greys with no tint, one warm red, and white paper.

### Primary
- **Red pen** (accent): the active tool, the "Saves as" row, frames on the dark page, focus rings.
- **Ink blue** (#1b49d6): only on white paper, for signatures and selection frames, exactly as the editor draws them. The editor's own accent stays blue, because red there means delete or error.

### Neutral
- **Desk** (canvas), **Cell**, **Panel**, **Card**, **Raise**: five steps from background to raised control. Each step is small, and the hairline does the separating.
- **Text**, **Secondary**, **Muted**: headings and labels, lists, and explanation.
- **Paper**: document sheets only.

**The Pen Rule.** The accent never fills a call to action. The main button is off-white, so red keeps its one meaning.

**The Paper Rule.** Large white areas are always a document, never a card or a banner.

## Typography

**Interface:** Inter, self-hosted. **Documents:** a Times-like serif, so that a page never looks like part of the interface.

- **Statement:** one sentence that fills a section, such as the privacy promise and the closing line.
- **Display:** the page title, once.
- **Headline:** section titles in two tones. The first sentence makes the claim in Text, and the second continues it in Muted.
- **Lead, Body, Small:** explanation. Keep lines under about 62 characters.

## Layout

A single 1240px column on a 12-column grid. Feature cells span 8 + 4, 4 + 8 and 6 + 6. Tool groups sit three across, two below 1000px and one below 600px. Headings are left-aligned. Sections are separated by a full-width hairline and the section spacing.

## Elevation & Depth

Flat. Depth comes from the five greys and a one-pixel lighter top edge. Only the product window (`0 40px 90px -30px #000`) and things that float over the page have a shadow.

## Shapes

Frames 14px, fields 12px, rows 8px, paper 4px, buttons fully round. Cells inside a frame have square corners and share their hairlines.

## Components

- **Buttons:** pills, 46px high. Primary is off-white; secondary is Raise with a hairline. They shrink to 97% when pressed.
- **Product window:** a small working copy of the editor. Its tabs jump to a tool, and a pause button is always there because it moves by itself.
- **Feature cell:** a picture that fades out at the bottom, then a caption that starts with the feature's name in bold.
- **Tool row:** icon and name. Choosing one asks for a file and opens it with that tool ready.
- **Tool finder:** Ctrl K. Opens and closes with no animation because it is used many times a day.

### Motion

- The first screen arrives with CSS, so it stays smooth while the editor loads. Everything after that uses GSAP.
- A panel enters once, as one piece. After that only its pictures move.
- Entrances take 0.7 to 0.9 seconds and ease out. Moves between two places ease in and out.
- With reduced motion switched on, nothing moves and every picture shows its finished state.

## Do's and Don'ts

### Do:
- **Do** use the names above through the CSS variables in `site/css/home.css` and `site/css/app.css`. `node test/design.test.mjs` checks that they agree.
- **Do** show the real tool doing the real thing.
- **Do** keep touch targets at 44px or more.

### Don't:
- **Don't** add a second accent colour, gradient text or glowing borders.
- **Don't** put a small label above every heading.
- **Don't** claim customers, ratings or numbers that aren't true.
- **Don't** use Linear's logo, wording or pictures. The style is shared; the identity is not.
