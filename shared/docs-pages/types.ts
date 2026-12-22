import type { DocumentTree } from "#shared/documents";

export interface DocsHeading {
  /** The id the server gave the heading in the tree (`section-<slug>`). */
  id: string;
  text: string;
  level: 2 | 3;
}

/** A page as the builder writes it (generated/<id>.tree.json), with the site placeholder in its strings. */
export interface DocsPageTree {
  title: string;
  description: string;
  headings: DocsHeading[];
  tree: DocumentTree;
}
