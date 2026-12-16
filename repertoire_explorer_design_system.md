---
name: "Repertoire Explorer"
description: "An analytical dark-mode design system for personal chess opening study through 3D repertoire exploration."
---

## Overview

Repertoire Explorer is a precision analytical workspace built for tournament players, coaches, and opening theoreticians who study chess repertoires as branching 3D mathematical trees. The interface pairs an expansive, low-glare espresso-slate canvas for 3D spatial exploration with a high-craft tactical board and algebraic notation inspector on the right.

The visual language is **Crisp Analytical**: flat tonal surface tiers replace heavy shadows, hairline borders define instrument boundaries, and warm burnt-amber and crisp-teal accents encode repertoire depth, move frequency, engine evaluation, and transpositions without visual clutter.

## Colors

The palette anchors on a warm espresso-slate ground (`#151311`) rather than pure `#000000`, preventing light-text halation during long study sessions.

- **Primary (Burnt Amber):** Highlights active repertoire lines, primary actions, and player-favored branches.
- **Secondary (Crisp Teal):** Marks transpositions, opponent tendencies, and positive engine evaluations.
- **Surface Tiers:** Step outward from `surface-container-lowest` (`#100E0C`) for the 3D viewport well to `surface-container` (`#221F1D`) and `surface-container-high` (`#2C2927`) for the board inspector and interactive controls.
- **Board & Outcome Tokens:** Dedicated warm-ivory (`#D8C3AD`) and deep-walnut (`#534434`) tokens render the chess board harmoniously inside the dark workspace.

```yaml
colors:
  primary: "#FFC174"
  on-primary: "#472A00"
  primary-container: "#F59E0B"
  on-primary-container: "#3B2200"
  secondary: "#44E2CD"
  on-secondary: "#003731"
  secondary-container: "#03C6B2"
  on-secondary-container: "#002B26"
  tertiary: "#8FD5FF"
  on-tertiary: "#00344A"
  error: "#FFB4AB"
  on-error: "#690005"
  error-container: "#93000A"
  on-error-container: "#FFDAD6"
  background: "#151311"
  on-background: "#E8E1DD"
  surface: "#151311"
  surface-dim: "#151311"
  surface-bright: "#3C3936"
  surface-container-lowest: "#100E0C"
  surface-container-low: "#1D1B19"
  surface-container: "#221F1D"
  surface-container-high: "#2C2927"
  surface-container-highest: "#373432"
  on-surface: "#E8E1DD"
  surface-variant: "#534434"
  on-surface-variant: "#D8C3AD"
  outline: "#A08E7A"
  outline-variant: "#534434"
  inverse-surface: "#E8E1DD"
  inverse-on-surface: "#33302D"
  board-light: "#C9B49C"
  board-dark: "#5C4B3B"
  board-highlight: "#F59E0B"
```

## Typography

Repertoire Explorer uses a three-family modernist hierarchy: **Syne** for architectural display and opening titles, **Manrope** for crisp UI controls and analytical prose, and **JetBrains Mono** with tabular numerals for algebraic notation, FEN strings, engine evaluations, and win/draw/loss percentages.

```yaml
typography:
  display-lg:
    fontFamily: "Syne"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 42px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Syne"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Syne"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Syne"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Manrope"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Manrope"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Manrope"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Manrope"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.25px
  label-sm:
    fontFamily: "Manrope"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.4px
  mono-lg:
    fontFamily: "JetBrains Mono"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
```

## Layout & Spacing

The workspace uses a **Fluid Split-Pane Grid** tailored for desktop widescreen viewports (`1280px+`). The top utility bar (`56px`) houses the `My Repertoire` heading, player context, and global filters. Below it, a 2-column grid allocates roughly 65–68% width to the 3D mathematical tree canvas and 32–35% (`420px`–`440px`) to the right-hand algebraic notation & chess board inspector.

A strict `4px` base grid governs all spacing, keeping internal component padding compact while preserving breathing room around the 3D viewport and board.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 16px
```

## Elevation & Depth

Repertoire Explorer relies on **Tonal Layers and Hairline Borders** rather than drop shadows. The 3D tree viewport sits recessed in `surface-container-lowest` (`#100E0C`), while the right-hand board inspector and floating 3D HUD overlays step up to `surface-container` (`#221F1D`) and `surface-container-high` (`#2C2927`) bounded by `1px` `outline-variant` (`#534434`) hairlines.

## Shapes

Sharp, analytical geometry reinforces the mathematical precision of the 3D tree. Panels use a subtle `6px` radius, interactive controls and move pills use `4px`, and status indicators or mode pills use `9999px` only when representing compact tags.

```yaml
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 8px
  lg: 12px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp and mechanical. Interactive hover/selection states resolve in `100ms` so clicking through tree nodes and stepping moves on the board feels instantaneous. Camera orbit interpolation and panel transitions decelerate smoothly over `220ms` without overshoot.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  tree-focus:
    duration: 280ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Precise, analytical, and concise. Speak in chess and mathematical terms (`Ply depth`, `Transposition`, `Win / Draw / Loss`, `Eval +0.21`) without marketing fluff.
- **Capitalisation:** Sentence case for panel headers, controls, and tooltips; standard algebraic chess notation (`1. d4 d5 2. c4 e6`) for all move sequences.
- **Numbers & stats:** Always use `tabular-nums` for move counts, game totals, win-rate percentages (`54.2%`), and centipawn evaluations (`+0.21`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Chip** → `@components/chip.html` — `chip-action`, `chip-input`, `chip-with-icon`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
