# Escape Room Bundle

This bundle includes:

- `index.html` — the playable escape room engine
- `editor.html` — the standalone room maker
- `game.js` — the player runtime that reads room-maker JSON
- `styles.css` — shared player styles
- `content/` — a sample 2-room game with images and object assets

## Run locally

Use a local server, not `file://`.

### Python

```bash
python3 -m http.server 8000
```

Then open:

```text
http://localhost:8000
```

## GitHub Pages

1. Upload the unzipped project to a GitHub repository.
2. Go to **Settings → Pages**.
3. Publish from the main branch root.
4. Open the Pages URL.

## How the editor and player fit together

The room maker exports a `room.json` in this shape:

- `id`
- `name`
- `views.north/east/south/west`
- each view has `backgroundName` and `objects`

The player reads those JSON files directly and looks for files here:

- wall backgrounds: `content/rooms/<room-id>/images/<backgroundName>`
- object art: `content/rooms/<room-id>/objects/<assetName>`

## Workflow

1. Open `editor.html`.
2. Build or edit a room.
3. Export JSON.
4. Save that JSON as `content/rooms/<room-id>/room.json`.
5. Put wall images in `content/rooms/<room-id>/images/`.
6. Put object images in `content/rooms/<room-id>/objects/`.
7. Add the room path to `content/game.json`.

## Supported room-maker features currently wired into the player

- 4-wall room structure
- doors and chests with open/closed images
- keys and notes auto-collectible
- key linking via `unlockWith`
- note clues in the clue panel
- room-to-room transitions
- simple collectible items
- simple object open states

## Important limitations

- The editor exports JSON only. It does not package images automatically.
- Imported room JSON in the editor restores metadata, but you may need to re-add asset files to preview them inside the editor.
- The current player uses simple click-to-solve puzzles rather than fully custom minigames.

## Sample game flow

- Room 1 east wall: collect the brass key
- Room 1 north wall: collect the note clue
- Room 1 south wall: open the chest with the key
- Room 1 west wall: unlock the door with the key and enter room 2
