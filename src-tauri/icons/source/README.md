The app icon and menu-bar glyph use the "issue-tracks" icon from GitHub Octicons (@primer/octicons), MIT licensed; see LICENSE-octicons.

The menu-bar glyph thickens the icon's lines with a 0.8 stroke, so it matches the weight of the system's menu-bar icons. The PNGs are rendered from the SVGs at 44×44 (22 points at 2x): `rsvg-convert -w 44 -h 44 tray.svg -o ../tray.png`, and the same for tray-attention.
