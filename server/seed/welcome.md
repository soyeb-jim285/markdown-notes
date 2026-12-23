# Welcome

This is a small place to write in Markdown. The editor is on the left, the result is on the right, and everything is saved while you type.

- [x] Open this note
- [ ] Tick this box, and look at the text on the left
- [ ] Drag the line between the two panels, or hide one of them with the arrows
- [ ] Type `/` on an empty line to insert a table, a diagram or a plot
- [ ] Type `[[` to link another note, such as [[Everything you can write]]
- [ ] Follow a link to a note that is not there yet: [[My first note]]

> [!TIP]
> Press **Ctrl K** (or **⌘ K**) to go to any note or run any command. **Ctrl /** shows all shortcuts.

## A picture you can move

Zoom with the buttons, with **Ctrl** and the mouse wheel, or with two fingers. Drag to move. The last button before the menu fills the whole window.

```mermaid
flowchart LR
  idea([An idea]) --> note[Write it down]
  note --> link{Belongs to<br/>another note?}
  link -->|yes| connect["Link it with [[ ]]"]
  link -->|no| later[Find it later by search]
  connect --> later
```

```plot
title: Drag the sliders
x: -6..6
y: -3..3
y = a sin(b x)
a = 2 [0..3]
b = 1 [0.2..4]
```

Everything else is in [[Everything you can write]]. You can delete both notes when you do not need them any more.
