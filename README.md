# Legacy Forge world converter

Move a Minecraft Legacy Console Edition world between PS4, Nintendo Switch, Wii U, PS Vita and PS3 (RPCS3). It runs in your browser and uploads nothing.

Use it at https://mcps4editor.eqqx2.com/convert/

## What it converts

- Blocks, chests and signs
- Mobs, villagers and dropped items
- Map pictures and world settings

It leaves out player inventories when you change console, because those files are named after accounts on the old one. Wii U, Vita and PS3 output keeps the 54 by 54 chunks around the middle of the world. It reads Aquatic-era chunks (versions 12 and 13) and does not downgrade blocks for older title updates. No Java, Bedrock or Xbox support.

## How much is tested

I converted a real PS4 world (3,257 chunks) to each of the other four formats and back. Every chunk came back byte for byte, with all 36 mobs. I have not loaded the converted worlds on a Switch, Wii U, Vita, PS3 or in RPCS3. Keep a backup.

## Files

- `lce.js`: reads and writes the save formats. `PSE.lce.read(files)` and `PSE.lce.write(world, target)`.
- `nbt.js`: NBT reader and writer.
- `zip.js`: zip reader and writer.
- `index.html`, `page.js`, `page.css`: the page. It takes its look from the Legacy Forge stylesheet, which is not in this repo, so a local copy is unstyled and works the same.

## Credit and license

This is a JavaScript port of the save-format handling in [LegacyEditor](https://github.com/zugebot/LegacyEditor) by Jerrin Shirks (zugebot), modified by EQQX2 in December 2026. Licensed under the GNU GPL, version 3 or later. See `LICENSE`.

Not affiliated with Mojang or Microsoft.
