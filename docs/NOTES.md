# Notes on the design

## Decisions

- **One process, one file.** Hono serves the API and the built page. The server is bundled into one file, so the image has no `node_modules`. Images are stored in SQLite too, so a backup is one file.
- **Only the `node` program is copied** from the official image into plain Alpine. npm, yarn and the headers stay out. It needs `libstdc++` and `libatomic`.
- **Conflicts.** Each save sends the version it is based on. The server answers 409 with the stored note if that is old. The app then shows both and offers: keep both, take the saved one, or overwrite.
- **Unsaved text** is kept in `localStorage` until the server has it.
- **Preview in blocks.** The Markdown is cut into top-level blocks. Only blocks whose source changed are drawn again, so a diagram stays as it is while you type elsewhere.
- **Raw HTML** goes through DOMPurify with a short list of allowed tags. Images from other servers are not loaded; a link is shown.
- **Formulas** have their own small parser that builds functions from a fixed table. There is no `eval`, no access to object properties, and limits on length, depth and work.
- **Charts are our own SVG, not the shadcn chart part.** That part is built on Recharts. It is large, and it cannot zoom inside our viewer or be saved as one SVG easily. Our plots needed axes, legend and tooltip anyway.
- **Zoom changes the `viewBox`**, not a CSS scale, so pictures stay sharp. A plot changes its range and computes the curve again.
- **`style-src 'unsafe-inline'`** is in the CSP because CodeMirror, KaTeX and the messages set styles. Scripts are only allowed from the app itself. The page `/api/docs` also allows inline scripts, because Scalar starts with one.
- **Host check and `PUBLIC_HOST`.** Not in the first plan. Without login, a website could point its own name at 127.0.0.1 and read the notes (DNS rebinding). So only localhost, IP addresses and `PUBLIC_HOST` are accepted.

## Limits

- Title 200 characters, text 500,000 characters, image 10 MB, 200 notes for each page of the list.
- Renaming a note does not change links in other notes. They turn red.
- Search looks through all notes of the owner without an index. Fine for thousands of notes.
- There is no list of images. An image stays stored when its link is removed from a note. `DELETE /api/attachments/{id}` removes it.
- No limit on the total size or number of notes for each user. Think about that before you open the app to others.
- The first two notes are only added to a new database, for the owner `local`. A user who signs in later starts with an empty list.
- Unsaved text in `localStorage` is not separated by user. If two people share one browser profile, clear it at sign-out.
- Undo for a deleted note is offered for a few seconds. Later it is only possible through the API, for 7 days.
- An equation in a plot is found where its two sides change places. `(x - y)^2 = 0` only touches zero, so it draws nothing. Loops smaller than about 8 pixels can be missed until you zoom in.
- A plot curve can join a pole if both neighbouring points are on the same side of zero. This is rare, and zooming in fixes it.

## Not tested

- Browsers other than Chromium. Firefox and Safari were not tried.
- A real phone. Touch was tested with simulated fingers in Chromium.
- A screen reader, and no automatic accessibility check was run. Labels, focus and keys were checked by hand and in the tests.
- arm64. The image was built and run on amd64 only.
- Many users at the same time, and databases with thousands of notes.
