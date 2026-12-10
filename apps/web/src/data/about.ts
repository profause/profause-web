/**
 * About page content (P2-04).
 *
 * The prose lives here as typed data, not inside the `.astro` component, so the page
 * is a renderer: a section can be added, reordered or tested without touching markup,
 * and the copy can be reviewed on its own. No fact about a person is stored here that
 * the owner has not stated — the page describes the site and how it is built.
 */
export interface AboutSection {
  readonly id: string;
  readonly heading: string;
  readonly paragraphs: readonly string[];
  /** Optional bullet list rendered under the paragraphs. */
  readonly points?: readonly string[];
}

export interface AboutFact {
  readonly label: string;
  readonly value: string;
}

export const ABOUT: {
  readonly title: string;
  readonly intro: string;
  readonly facts: readonly AboutFact[];
  readonly sections: readonly AboutSection[];
} = {
  title: 'About',
  intro:
    'This is a personal engineering site: long-form articles, project write-ups, and a curated news list. Nothing here is generated and published without a person having read it first.',
  facts: [
    { label: 'Written by', value: 'profause' },
    { label: 'Topics', value: 'Backend, frontend, infrastructure, AI' },
    { label: 'Stack', value: 'Astro, TypeScript, Tailwind CSS, Firebase' },
    { label: 'Source', value: 'MDX in git for articles and projects' },
  ],
  sections: [
    {
      id: 'why',
      heading: 'Why this exists',
      paragraphs: [
        'Writing something down is the cheapest way to find out whether I understand it. The articles here are the notes that survived that test: a problem, the options considered, the one that was chosen, and what it cost.',
        'They are written for the reader I was two years ago — someone who can read a stack trace but has not yet hit this particular wall.',
      ],
    },
    {
      id: 'how',
      heading: 'How the site is built',
      paragraphs: [
        'The public site is statically generated. Articles and project pages come from MDX files in the repository, which means the content and the code that renders it are reviewed together and the build fails on bad frontmatter rather than shipping an empty heading.',
        'The news section is the exception, and deliberately so: links are collected automatically, stored in Firestore with the review state, and only the ones a human approved are built into the page.',
      ],
      points: [
        'Static HTML, no client-side router, no third-party scripts',
        'Content validated at build time by a schema, not by an editor',
        'News collected automatically, published only after review',
        'One colour-scheme choice per visitor, remembered and applied before the first paint',
      ],
    },
    {
      id: 'contact',
      heading: 'Getting in touch',
      paragraphs: [
        'Corrections are welcome and get priority over new topics. If something here is wrong, say which sentence and what the right version is; if I cannot verify the correction, the sentence goes rather than staying wrong.',
      ],
    },
  ],
};
