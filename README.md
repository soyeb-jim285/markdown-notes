# Markdown Notes

A small note app that runs in one container. You write Markdown on the left and see the result on the right. It draws math, Mermaid diagrams, function plots and charts, and you can zoom, move and fill the window with each picture. Nothing is loaded from the internet.

![The editor and the preview](docs/screenshots/desktop-light.png)

More pictures: [dark](docs/screenshots/desktop-dark.png), [diagram over the whole window](docs/screenshots/fullscreen-diagram.png), [plot over the whole window](docs/screenshots/fullscreen-plot-dark.png), [tablet](docs/screenshots/tablet-light.png), [phone](docs/screenshots/phone-dark.png).

## Run it

```sh
docker build -t markdown-notes:0.1.2 .

docker run -d --name notes \
  -p 127.0.0.1:3000:3000 \
  -v markdown-notes:/data \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  markdown-notes:0.1.2
```

Open <http://localhost:3000>. The first start adds two notes: "Welcome", and "Everything you can write", which shows each feature with its source.

Or with compose: `docker compose up -d --build`. It uses its own volume.

**Keep `127.0.0.1` in the command.** There is no login yet. Without that address, everybody in your network can read and change your notes.

If you open the app under another name, such as `notes.example.com` behind a proxy, set `-e PUBLIC_HOST=notes.example.com`. Other names are refused, so that a strange website cannot point its own name at your app. The proxy must pass the `Host` header on.

## What you can do

- Drag the line between the panels, or focus it and use the arrow keys. The arrows next to it hide a panel. `Ctrl .` switches between editor, both and preview.
- `Ctrl K` goes to a note or runs a command. `Ctrl /` shows all shortcuts. On a Mac use `⌘`.
- Everything is saved while you type. If saving fails, the text stays in your browser and is tried again. If the note was changed in another tab, the app shows both versions and asks.
- Right-click in the editor to format the selected text, change its case, or turn lines into a heading or list. Shift and right-click opens the browser's own menu, with spelling suggestions.
- Type `/` on an empty line, or press Insert, to add a table, math, a diagram, a plot or a chart.
- Type `[[` to link a note: `[[Note]]`, `[[Note|other text]]`, `[[Note#Heading]]`. A link to a note that does not exist is red and offers to create it. Each note lists the notes that link to it.
- Paste or drop an image (PNG, JPEG, GIF, WebP, AVIF, up to 10 MB). Click it in the preview to fill the window, zoom and move it.
- Tick a task in the preview. The source changes too.
- Import and download `.md` files.

Markdown: CommonMark, tables, task lists, strikethrough, footnotes, callouts (`> [!TIP]`), definition lists, `==mark==`, `H~2~O`, `x^2^`, `:rocket:`, front matter, highlighted code, KaTeX math (`$x$`, `$$…$$`), and safe HTML.

On a picture: `Ctrl` + wheel, two fingers, or the buttons zoom. Drag moves. With the picture focused, use `+`, `-`, `0`, the arrow keys and `F`. The menu copies the source and downloads SVG or PNG.

### Plots

````
```plot
title: A wave that fades
xlabel: time (s)
ylabel: height
x: 0..20
y: -3..3
y = a exp(-x/6) sin(w x) "wave"
f(x) = x^2 / 100
(3cos(t), 2sin(t)) t: 0..2pi "ellipse"
points: (0, 0) (5, 1) "measured"
a = 2 [0..4]
w = 2
```
````

| Line | Meaning |
|---|---|
| `y = …` or `f(x) = …` | a curve, with a name in quotes if you like |
| `x^2 + y^2 = 9`, `y = sin(x + y)` | an equation: every point where both sides are equal |
| `(…, …) t: 0..2pi` | a curve with the parameter `t` |
| `points: (1, 2) (3, 4)` | single points |
| `a = 2` | a value to use in formulas |
| `a = 2 [0..4]` | the same with a slider |
| `x: -5..5`, `y: -2..2` | the visible range. Without `y` it is chosen for you |
| `aspect: equal` | one unit is as wide as it is high |
| `title:`, `xlabel:`, `ylabel:` | texts |
| `# …` | a remark |

Formulas know `+ - * / ^`, brackets, `2x`, `pi`, `e`, `tau` and: sin cos tan asin acos atan atan2 sec csc cot sinh cosh tanh sqrt cbrt exp ln log log2 abs sign floor ceil round min max mod pow. `log` has base 10. A block can hold 8 curves.

### Charts

````
```chart
type: bar
title: Rain in two cities
ylabel: mm
Month, Bergen, Madrid
Jan, 190, 33
Apr, 114, 45
```
````

Settings come first, then CSV with a header row. `type` is `line`, `bar`, `area`, `pie` or `scatter`. `stacked: true` works for bar and area. A scatter chart needs numbers in the first column. Leave a cell empty if there is no value. A chart can hold 8 data columns and 1000 rows.

## API

Documentation to read and try: <http://localhost:3000/api/docs>. The OpenAPI 3.1 schema: `/api/openapi.json`.

```sh
curl http://localhost:3000/api/notes
curl http://localhost:3000/api/notes -H 'Content-Type: application/json' -d '{"title":"From curl","content":"# Hi"}'
```

To change a note, send the `version` that you read. If somebody else saved in between, you get 409 and the stored note.

## Data and backup

Everything, images too, is in one SQLite file: `/data/notes.db`. Stop the app before you copy it.

```sh
docker stop notes
docker run --rm -v markdown-notes:/data:ro -v "$PWD":/backup alpine:3.24 tar czf /backup/notes-backup.tar.gz -C /data .
docker start notes
```

A deleted note can be brought back through the API for 7 days. After that, the next start of the app removes it for good.

## Develop and test

You need Node 26.

```sh
npm ci               # install scripts are switched off in .npmrc
npm run dev          # API on port 3000, page on http://127.0.0.1:3101
npm run check        # types
npm test             # API, formulas, Markdown
npm run build
npm run test:e2e     # in a browser, against the build
BASE_URL=http://localhost:3000 npm run test:e2e   # against a running container. This adds test notes to it!
```

`server/` is the API, `src/` the page, `src/figures/` the diagrams, plots and charts with their shared viewer.

Settings by environment: `PORT`, `HOST`, `DATA_DIR`, `PUBLIC_HOST`. The image sets the first three.

## Add login

There is one place on each side.

1. **`server/user.ts`, `currentUser`**: today it puts a fixed user into each request. Replace its body: read your session, call `c.set('user', { id, name })`, or answer 401 with `{ error: { code: 'unauthorized', message: '…' } }`. Use the `sub` claim of OpenID Connect as `id`. Each note and image has an owner, and each query filters by this `id`, so nothing else has to change for that.
2. **`server/app.ts`**: add your sign-in, callback and sign-out routes before the static files at the end of `createApp`. They must not be behind `currentUser`. Let the provider come back with GET (the default for the code flow): a POST from another site is refused.
3. **`src/app.tsx`, `onSignedOut`**: called for each 401. Today it opens a dialog. Send the browser to your sign-in route from there. Unsaved text is still in the browser when the person comes back.

The name in the sidebar comes from `GET /api/me`. The notes from the time before login belong to the owner `local`. To hand them over, stop the app and change `owner_id` in the tables `notes` and `attachments`.

## License

[MIT](LICENSE)
