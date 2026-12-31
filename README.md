# Stillglass

Stillglass is a dark Obsidian theme with a black writing surface, a softly shaded file explorer and translucent menus. It keeps task dates quiet and brings Windows controls into the tab row on wide screens. The theme works offline without plugins.

![Night crossing in Stillglass, showing the file explorer, tide chart and callout](./assets/desktop.png)

## Install

1. Download [theme.css](https://github.com/verf1x/stillglass/releases/latest/download/theme.css) and [manifest.json](https://github.com/verf1x/stillglass/releases/latest/download/manifest.json).
2. Place both files in `.obsidian/themes/Stillglass/` inside your vault.
3. Select Stillglass in Settings → Appearance. Both base color schemes use the dark palette.

The preview shows the theme alone in Obsidian 1.16.2 on Windows. The merged title bar uses the custom Obsidian frame. Native window frames retain their system controls.

## Optional desktop companion

Download [stillglass-companion.zip](https://github.com/verf1x/stillglass/releases/latest/download/stillglass-companion.zip) and extract the folder into `.obsidian/plugins/`. Restart Obsidian and enable Stillglass Companion under Community plugins. Disable Liquid Dispersion Glass first if you use it in the same vault.

When upgrading, replace only `main.js`, `manifest.json` and `styles.css` in `.obsidian/plugins/stillglass-companion/`. Keep `data.json` to preserve your settings. Theme updates and companion updates are separate.

The companion adds a moving WebGL lens to tabs, compact ribbon commands and a focus mode. While typing, the controls dim for 2.8 seconds. Move the pointer to a panel or press Escape to restore them. Turn off **Dim controls while typing** to keep them visible.

With Editing Toolbar installed, select text or press **…** to show the full toolbar. **Aa** hides or shows the bar. The companion also styles task dates in Live Preview without modifying your Markdown.

The lens needs WebGL 2 and respects reduced motion. Reduced transparency disables the glass layer. Optional Windows transparency can fade text as well as the background.

## Development

Stillglass grew out of [Liquid Dispersion](https://github.com/verf1x/liquid-dispersion). The lens lighting draws on [Smooth](https://github.com/verf1x/smooth). Stillglass has its own theme name, plugin ID and releases.

Run `node tests/check.cjs` to check the release files, task fields and lens behavior. To regenerate the embedded task symbols, run `uv run tools/task_icons.py`. See the [license](./LICENSE) for permissions.
