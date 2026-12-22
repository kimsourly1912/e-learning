---
format: lesson/v1
title: "Every block of lesson/v1"
description: "An example lesson file that uses every block."
minutes: 5
---

## Every block

Text can be **bold**, *italic*, ~~struck out~~, `inline code` or a [link](https://example.com).\
A backslash at the end of a line breaks it. Links can also go to [another course](/courses/intro-sql) or a [heading](#every-block) on this page.

**Text** (`paragraph`):

Write here.

**Heading 2** (`heading-2`):

## Heading

**Heading 3** (`heading-3`):

### Heading

**Heading 4** (`heading-4`):

#### Heading

**Bullet list** (`bullet-list`):

- First point
- Second point

**Numbered list** (`numbered-list`):

1. First
2. Second

**Task list** (`task-list`):

- [ ] First task
- [ ] Second task

**Quote** (`quote`):

> A quote.

**Divider** (`divider`):

---

**Table** (`table`):

| Column | Column |
| ------ | ------ |
| Cell   | Cell   |

**Code block** (`code-block`):

```ts
const answer = 42;
```

**Diagram** (`diagram`):

```mermaid
flowchart LR
  A[Start] --> B[Finish]
```

**Flowchart** (`flowchart`):

```mermaid
flowchart LR
  A[Start] --> B{Is it ready?}
  B -->|Yes| C[Publish]
  B -->|No| D[Keep working]
  D --> B
```

**Sequence diagram** (`sequence-diagram`):

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  B->>S: Ask for the page
  S-->>B: Send the page
```

**ERD** (`erd`):

```mermaid
erDiagram
  COURSE ||--o{ LESSON : has
  COURSE {
    int id PK
    string title
  }
  LESSON {
    int id PK
    int course_id FK
    string title
  }
```

**Note** (`note`):

::note
Write the note here.
::

**Tip** (`tip`):

::tip
Write the tip here.
::

**Warning** (`warning`):

::warning
Write the warning here.
::

**Caution** (`caution`):

::caution
Write the caution here.
::

**Tabs** (`tabs`):

::tabs
  :::tabs-item{label="First"}
  Text of the first tab.
  :::

  :::tabs-item{label="Second"}
  Text of the second tab.
  :::
::

**Code group** (`code-group`):

::code-group
```bash [npm]
npm install
```

```bash [pnpm]
pnpm install
```
::

**Steps** (`steps`):

::steps{level="3"}
### First step

What to do first.

### Second step

What to do next.
::

**Prompt** (`prompt`):

::prompt{description="What this prompt does"}
Write the prompt here.
::

**Collapsible** (`collapsible`):

::collapsible{name="More detail"}
The hidden text.
::

**Video** (`video`):

::video-embed{provider="youtube" #dQw4w9WgXcQ title="Video title"}
::

**Image** (`image`): upload the image in the editor; this path is a stand-in.

![A short description of what the image shows](/files/lesson-images/00000000-0000-0000-0000-000000000000/00000000-0000-0000-0000-000000000000.png)
