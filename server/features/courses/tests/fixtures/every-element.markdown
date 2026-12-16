# Lesson heading one

## Heading two

### Heading three

#### Heading four

Text with **bold**, *italic*, ~~strike~~, `inline code`, a [link](https://example.com/page?x=1), a
[mail link](mailto:someone@example.com), a [course link](/courses/web-basics), and a line break  
here. Text that looks like syntax stays text: arr[0], see [1], :smile:, <b>not bold</b>, 2 * 3.

- bullet one
- bullet two
  - nested bullet
- [ ] open task
- [x] done task

3. three
4. four

> A quote with **bold**.

---

| Left | Center | Right |
| :--- | :----: | ----: |
| a    | **b**  | `c`   |

![An uploaded diagram](/files/lesson-images/0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b/0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0c.webp "A title")

```ts [app.ts] {1,3}
const a = 1;
const b = 2;
console.log(a + b);
```

```
no language
```

```text
plain text
```

```mermaid
graph TD
  A --> B
```

::note
A note.
::

::tip
A tip.
::

::warning
A warning.
::

::caution
A caution.
::

::tabs
:::tabs-item{label="npm"}
npm install
:::

:::tabs-item{label="pnpm"}
pnpm install
:::
::

::code-group
```bash [npm]
npm run dev
```

```bash [pnpm]
pnpm dev
```
::

::steps{level="3"}
### Install

Run the installer.

### Run

Start it.
::

::prompt{description="Ask the AI for a spec"}
Write a one-page spec for a to-do app.
::

::collapsible{name="More detail"}
Hidden text.
::

::video-embed{provider="youtube" id="a1B2c3D4e5F" title="Writing a spec"}
::

::video-embed{provider="vimeo" id="123456789"}
::
