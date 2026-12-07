# DevApsis — Brand guidelines v1.0

**Local development. Under control.**

The approved orbital mark represents a central development environment and its surrounding services. Preserve the original geometry, two orbit strokes, central core and satellite. No gradients or effects.

## Palette

| Role | Hex |
|---|---|
| Emerald | #10B981 |
| Dark emerald | #087854 |
| Light emerald | #34D399 |
| Black | #09090B |
| White | #FAFAFA |

## Assets

- `logos/`: transparent SVG and PNG symbols and horizontal/vertical wordmarks. `dark` means intended for dark backgrounds; `light` means intended for light backgrounds. Wordmark glyphs are outlined in Inter Display SemiBold so no font installation is required.
- `icons/`: rounded-square app icon variants, primary dark PNG sizes, Windows ICO and macOS ICNS. Linux can use the PNGs. Native launcher appearance still requires testing on target systems.
- `web/`: SVG favicon, ICO, touch icon and PNG variants.
- `tokens.css`: theme variables, including accessible darker emerald for light-mode primary controls. Import and apply `.dark` or `data-theme="dark"` to the root element.

## Usage

Use the emerald mark on neutral backgrounds. Use the monochrome mark when color reproduction is restricted. Keep at least one core diameter of clear space around the symbol. Do not stretch, rotate, recolor arbitrarily or add shadows. Prefer the horizontal wordmark for navigation, vertical for splash screens and symbol for compact contexts. Use the dark app icon by default. Inspect at 16 and 32 pixels before release; use a larger icon wherever possible.

## Interface

Use Geist Sans for UI and Geist Mono or JetBrains Mono for code, with system fallbacks. Use subtle borders, compact spacing and clear keyboard focus. Color must not be the only signal for warnings, errors or status. Use readable labels and test contrast in context. No fonts are bundled.

## Release notes

This pack is a production-oriented starting point, not trademark clearance or a tested native installer. App icons require integration and validation in the Tauri build. Brand assets are not an assertion of registered trademark rights.
