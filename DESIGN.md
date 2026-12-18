# DESIGN.md — PDF Studio

## Design Read

Reading this as: Local Document & PDF Workbench for everyday and technical document users, in a calm warm-paper and sage-slate visual language with a working Light/Dark theme toggle, dial ENERGY 1 / RHYTHM 2 / MOTION 1.

Dial: ENERGY 1 / RHYTHM 2 / MOTION 1

## Core Color System (WCAG AA Verified via contrast-check.py)

Palette budget: 2 neutral surface/ink registers + 1 deliberate accent (`Sage Teal`), plus semantic status tones (`Forest` success, `Brick` error).

### Light Mode — Calm Paper (Default)

Defaulting to warm paper reduces eye strain when inspecting white PDF pages.

| Token               | Hex       | Role                                    | Contrast Verified                          |
| :------------------ | :-------- | :-------------------------------------- | :----------------------------------------- |
| `--c-bg`            | `#F6F5F1` | Page canvas (warm alabaster paper)      | Base                                       |
| `--c-rail`          | `#EFECE6` | Navigation rail & secondary panels      | Base                                       |
| `--c-surface`       | `#FFFFFF` | Document cards & primary workspace      | Base                                       |
| `--c-surface-alt`   | `#E7E3DA` | Secondary buttons, borders, hover tints | Base                                       |
| `--c-border`        | `#D4CFC5` | Subtle structural hairlines             | —                                          |
| `--c-border-strong` | `#B9B2A5` | Interactive input & button borders      | —                                          |
| `--c-ink`           | `#1C1F23` | Primary headings & body text            | 15.16:1 on `#F6F5F1`, 16.54:1 on `#FFFFFF` |
| `--c-ink-muted`     | `#4A525D` | Supporting labels & descriptions        | 7.25:1 on `#F6F5F1`, 7.91:1 on `#FFFFFF`   |
| `--c-accent`        | `#2B5F5E` | Primary CTAs & active markers           | 7.24:1 with `#FFFFFF`                      |
| `--c-accent-hover`  | `#224B4A` | Primary CTA hover                       | 9.50:1 with `#FFFFFF`                      |
| `--c-accent-soft`   | `#E6EFEF` | Active nav & active-doc strip tint      | 6.19:1 with `#2B5F5E`                      |

### Dark Mode — Calm Slate (User-Toggleable)

Low-glare charcoal slate without neon or purple-black glow.

| Token              | Hex       | Role                                 | Contrast Verified                          |
| :----------------- | :-------- | :----------------------------------- | :----------------------------------------- |
| `--c-bg`           | `#14171A` | Page canvas                          | Base                                       |
| `--c-rail`         | `#181B1F` | Navigation rail                      | Base                                       |
| `--c-surface`      | `#1C2024` | Elevated workspace panels            | Base                                       |
| `--c-surface-alt`  | `#262B31` | Secondary buttons & hover states     | Base                                       |
| `--c-ink`          | `#ECEFF2` | Primary headings & body text         | 15.59:1 on `#14171A`, 14.20:1 on `#1C2024` |
| `--c-ink-muted`    | `#A4ADB8` | Supporting labels & descriptions     | 7.92:1 on `#14171A`, 7.22:1 on `#1C2024`   |
| `--c-accent`       | `#2D6B69` | Primary CTAs                         | 6.14:1 with `#FFFFFF`                      |
| `--c-accent-hover` | `#235553` | Primary CTA hover                    | 8.41:1 with `#FFFFFF`                      |
| `--c-accent-ink`   | `#7FC0BD` | Accent text & icons on dark surfaces | 8.00:1 on `#1C2024`                        |

## Typography, Rhythm & Restraint

- **Typography**: Clean system sans stack (`Plus Jakarta Sans` / `Inter` / `Segoe UI` fallback) for crisp document legibility; monospace reserved strictly for keyboard shortcuts (`Ctrl+K`) and numeric readouts.
- **No decorative slop**: Zero blue-purple gradients, zero background grids, zero pill eyebrow badges above `<h1>`, zero decorative arrows on every button, zero glow or endless pulse loops, and solid surfaces for navigation & headers (blur reserved strictly for modal `<dialog>` backdrops).
- **Accessibility & Motion**: Explicit `cursor: pointer` on enabled controls, `:focus-visible` ring >= 3:1 contrast, `44px` minimum mobile tap targets, and `prefers-reduced-motion: reduce` support.
