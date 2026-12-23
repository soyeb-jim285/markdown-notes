---
title: Everything you can write
status: reference
tags: [markdown, math, diagrams]
---

# Everything you can write

The left side is the source of what you see on the right. Copy what you need. This note is yours: change it, break it, delete it.

## Text

**Bold**, *italic*, ***both***, ~~struck out~~, ==marked==, `code`, H~2~O and x^2^. Emoji by name :rocket: or as they are 🌱. Keys such as <kbd>Ctrl</kbd> work with a little HTML.

> A quote. It can hold **other** formatting.
>
> > And another quote.

Two spaces or a backslash at the end\
break the line. Three dashes make a rule:

---

## Lists and tasks

1. First
2. Second
   - A point
   - Another point

- [x] Tick a box on the right and the source on the left changes
- [ ] Still to do
  - [ ] A smaller step

Term
: What it means.

Another term
: One meaning.
: A second meaning.

## Links and images

A [link](https://commonmark.org), a bare address https://commonmark.org, and a [link to a section](#math) of this note.

Links between notes:

- `[[Welcome]]` gives [[Welcome]]
- `[[Welcome|the first note]]` gives [[Welcome|the first note]]
- `[[Welcome#A picture you can move]]` gives [[Welcome#A picture you can move]]
- A note that is not there yet: [[Books to read]]. Click it to create it.

The note at the other end shows this one under "Linked from".

Paste an image into the editor, or drop it there. Images from other websites are not loaded; you get a link in their place.

## Tables

| Planet  | Moons | Day length |
| :------ | ----: | :--------: |
| Mercury |     0 | 1,408 h    |
| Earth   |     1 |   24 h     |
| Mars    |     2 |   25 h     |

## Callouts

> [!NOTE]
> Good to know.

> [!TIP] Your own title
> A better way to do it.

> [!IMPORTANT]
> Do not miss this.

> [!WARNING]
> Be careful.

> [!CAUTION]
> This can go wrong.

## Code

```js
// Colours for the usual languages, and a button to copy.
export function greet(name) {
  return `Hello, ${name}!`
}
```

```python
def area(radius: float) -> float:
    return 3.14159 * radius ** 2
```

## Math

Inside a line: $e^{i\pi} + 1 = 0$. On its own:

$$
\int_{-\infty}^{\infty} e^{-x^2} \, dx = \sqrt{\pi}
\qquad
A = \begin{pmatrix} a & b \\ c & d \end{pmatrix}
$$

Chemistry works too: $\ce{2H2 + O2 -> 2H2O}$. A price such as $5 or $10 stays text.

## Diagrams

Diagrams are written in [Mermaid](https://mermaid.js.org). Each can be zoomed, moved, shown over the whole window and saved as SVG or PNG.

### Flowchart

```mermaid
flowchart TD
  A[Coffee cold?] -->|yes| B[Make new coffee]
  A -->|no| C[Drink it]
  B --> D{Milk?}
  D -->|yes| E[Add milk]
  D -->|no| C
  E --> C
```

### Sequence

```mermaid
sequenceDiagram
  autonumber
  actor You
  participant App
  participant Server
  You->>App: Type a word
  App->>App: Draw the preview
  App->>Server: Save, based on version 4
  alt Nobody else saved
    Server-->>App: Version 5
  else Another tab was faster
    Server-->>App: Conflict, with the stored note
    App-->>You: Which one do you want?
  end
```

### States

```mermaid
stateDiagram-v2
  [*] --> Saved
  Saved --> Unsaved: type
  Unsaved --> Saving: after a moment
  Saving --> Saved: done
  Saving --> Failed: no connection
  Failed --> Saving: try again
```

### Schedule

```mermaid
gantt
  title A small garden
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  section Ground
  Dig            :done, dig, 2026-03-02, 4d
  Compost        :active, after dig, 5d
  section Plants
  Sow beans      :beans, 2026-03-12, 2d
  Plant tomatoes :crit, after beans, 3d
```

### Mind map

```mermaid
mindmap
  root((A trip))
    Before
      Tickets
      Bag
    There
      Museum
      Food
    After
      Photos
```

## Plots

A `plot` block draws functions. Zooming computes the curve again for the part you see, so it never gets coarse. Move the pointer over it to read values.

```plot
title: A wave that fades
xlabel: time (s)
ylabel: height
x: 0..20
y = a exp(-x/6) sin(w x) "wave"
y = a exp(-x/6) "upper limit"
y = -a exp(-x/6) "lower limit"
a = 2 [0..4]
w = 2 [0.5..5]
```

A value with a range, such as `a = 2 [0..4]`, becomes a slider.

Poles are not joined:

```plot
title: Poles
x: -5..5
y: -6..6
y = tan(x)
y = 1/x
```

Equations, with `x` and `y` on any side:

```plot
title: Equations
aspect: equal
x: -5..5
x^2 + y^2 = 9 "circle"
y = sin(x + y)
```

Curves with a parameter `t`, and points:

```plot
title: Curves and points
aspect: equal
x: -4..4
(3cos(t), 2sin(t)) t: 0..2pi "ellipse"
(cos(3t) * 2, sin(2t) * 2) t: 0..2pi "Lissajous"
points: (-3, 0) (3, 0) (0, 2) (0, -2) "corners"
```

You can use `+ - * / ^`, brackets, `2x` for `2*x`, the numbers `pi`, `e` and `tau`, and these functions: sin, cos, tan, asin, acos, atan, atan2, sec, csc, cot, sinh, cosh, tanh, sqrt, cbrt, exp, ln, log (base 10), log2, abs, sign, floor, ceil, round, min, max, mod, pow.

## Charts

A `chart` block draws a small table of data. The first lines are settings, the rest is CSV with a header.

```chart
type: bar
title: Rain in two cities
ylabel: mm
Month, Bergen, Madrid
Jan, 190, 33
Apr, 114, 45
Jul, 148, 12
Oct, 271, 60
```

```chart
type: line
title: Reading per week
xlabel: week
Week, Pages, Notes
1, 120, 14
2, 95, 9
3, 180, 22
4, 160, 25
5, 210, 31
```

```chart
type: area
title: Energy by source
stacked: true
Year, Wind, Sun, Water
2021, 20, 8, 15
2022, 24, 12, 14
2023, 29, 18, 16
2024, 33, 27, 15
```

```chart
type: pie
title: Where the day goes
Part, Hours
Sleep, 8
Work, 7
Family, 4
Reading, 2
Other, 3
```

```chart
type: scatter
title: Size and weight
xlabel: length (cm)
ylabel: weight (g)
Length, Trout, Perch
20, 95, 120
24, 160, 205
28, 250, 330
33, 410, 540
37, 580, 760
```

## Sections that open

<details>
<summary>Click to open</summary>

Hidden until you want it, with **Markdown** inside.

</details>

## Footnotes

A sentence with a note.[^1] And one more.[^long]

[^1]: The note at the end.
[^long]: Notes can hold `code` and [links](https://commonmark.org) too.

## When something is wrong

A mistake shows a message where it is, and nothing else breaks:

```plot
y = sin(x
```
