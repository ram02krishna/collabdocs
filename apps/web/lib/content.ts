export const USE_CASES = {
  students: {
    name: 'Students',
    headline: 'Group projects without the version chaos',
    intro: 'Write the report and sketch the design in one shared workspace.',
    points: [
      ['Write together', 'Everyone edits the same report with live cursors and comments.'],
      ['Revise faster', 'Summarize long notes and fix grammar in the selected text.'],
      ['Plan on a canvas', 'Map ideas with sticky notes and flowcharts.'],
    ],
  },
  startups: {
    name: 'Startups',
    headline: 'Keep decisions where your team can find them',
    intro: 'Plans, specs and whiteboards together, with access you control.',
    points: [
      ['Ask your workspace', 'Get answers from your documents, with links to the sources.'],
      ['Turn notes into tasks', 'Pull action items out of meeting notes.'],
      ['Share safely', 'Give owner, editor, commenter or viewer access.'],
    ],
  },
  engineering: {
    name: 'Engineering teams',
    headline: 'Specs and diagrams that stay together',
    intro: 'Design documents with code blocks, plus a canvas for architecture.',
    points: [
      ['Draw from a description', 'Describe a flow and edit the diagram it creates.'],
      ['Write technical docs', 'Code blocks with syntax highlighting and tables.'],
      ['Import a PDF', 'Turn an existing spec into an editable document.'],
    ],
  },
} as const;

export type UseCaseSlug = keyof typeof USE_CASES;

export const POSTS = [
  {
    slug: 'introducing-collabdocs-ai',
    title: 'Introducing CollabDocs AI',
    date: '2026-11-18',
    summary: 'Summaries, answers from your own documents, diagrams and PDF import.',
    body: [
      'CollabDocs AI is built into the editor and the canvas. Summarize a document, rewrite a selection, or pull action items out of meeting notes.',
      'Ask a question and get an answer drawn from documents you can open, with links so you can check it. You can also describe a process to draw it, or turn a PDF into an editable document.',
      'AI can be wrong. Check important details against the original before you rely on them.',
    ],
  },
  {
    slug: 'a-shared-document-is-more-than-a-link',
    title: 'A shared document is more than a link',
    date: '2026-04-12',
    summary: 'Keep drafts, decisions and discussion together while everyone works in the same document.',
    body: [
      'When a team passes files back and forth, it is easy to lose track of which copy is current. In CollabDocs, people with access can edit the same document together, with live cursors and presence showing where work is happening.',
      'Comments stay attached to the text they discuss, so feedback has context. Task lists, tables, callouts and code blocks help keep the plan, the discussion and the draft in one place.',
      'Need a checkpoint before a big rewrite? Save a named version. If you want to return to an earlier draft, restore it from history; the restored content becomes a new edit in the shared document.',
    ],
  },
  {
    slug: 'when-to-move-an-idea-to-the-canvas',
    title: 'When to move an idea to the canvas',
    date: '2026-06-23',
    summary: 'Use a shared whiteboard to explore relationships that are hard to explain in a paragraph.',
    body: [
      'Some ideas are easier to understand when you can see how the pieces connect. A canvas gives a team room to arrange shapes, arrows, text and sticky notes while talking through a process or plan.',
      'Start with a blank board and sketch freely, or describe a process to create an editable diagram. You can keep refining the result together instead of treating the first draft as final.',
      'When the board is ready to share elsewhere, export it as SVG, PNG or JSON. A canvas version history is also available when you want to revisit an earlier state.',
    ],
  },
  {
    slug: 'ask-your-workspace-and-check-the-sources',
    title: 'Ask your workspace—and check the sources',
    date: '2026-11-28',
    summary: 'Get answers grounded in documents you can access, with links back to the source material.',
    body: [
      'A useful workspace answer should help you find the original context, not replace it. Ask CollabDocs AI a question about your documents and it can return an answer with links to the sources it used.',
      'That makes it easier to follow up: open a cited document, check the relevant passage and bring the answer back into your discussion or draft. Search is scoped to documents available to you.',
      'AI can miss context or make mistakes. Treat the response as a starting point and check important details against the linked source documents.',
    ],
  },
  {
    slug: 'turn-a-pdf-into-a-working-document',
    title: 'Turn a PDF into a working document',
    date: '2026-12-12',
    summary: 'Bring an existing PDF into your workspace and continue the work in an editable format.',
    body: [
      'A PDF is useful for sharing a finished snapshot, but less convenient when the team needs to revise the content. CollabDocs can read an uploaded PDF and create structured, editable documentation from it.',
      'The import can work with text as well as diagrams and scanned pages, helping preserve the relationships that matter in a spec or whiteboard export. The current upload limit is 10 MB.',
      'Review the result against the original before relying on it. AI-generated documentation can omit or misread details, especially in dense diagrams or low-quality scans.',
    ],
  },
  {
    slug: 'share-work-with-the-right-level-of-access',
    title: 'Share work with the right level of access',
    date: '2026-08-19',
    summary: 'Invite collaborators without giving everyone the same permissions.',
    body: [
      'Not everyone needs the same kind of access to a project. CollabDocs supports owner, editor, commenter and viewer roles so teams can decide who manages a document, changes its content or leaves feedback.',
      'Owners can invite people and create share links with viewer, commenter or editor access. You can also update or revoke access as a project changes.',
      'Before sharing, check the role and the people or link that will receive access. Fine-grained permissions make collaboration more flexible, but the owner still decides who can open the work.',
    ],
  },
];

export const CHANGELOG = [
  {
    date: 'April 2026',
    items: [
      'Real-time collaborative documents with live cursors, offline editing, anchored comments and replies.',
      'Rich writing tools including tables, task lists, callouts, syntax-highlighted code blocks and Markdown export.',
    ],
  },
  {
    date: 'June 2026',
    items: [
      'Shared canvases with shapes, arrows, sticky notes, freehand drawing, and SVG, PNG or JSON export.',
    ],
  },
  {
    date: 'August 2026',
    items: [
      'Named document versions, canvas history and restore, full-text search and a recoverable trash.',
      'Workspace membership, document roles and share links for viewer, commenter or editor access.',
    ],
  },
  {
    date: 'November 2026',
    items: [
      'AI summaries, selected-text writing help, action items and workspace answers linked to their sources.',
      'AI-generated diagrams from a written description.',
    ],
  },
  {
    date: 'December 2026',
    items: [
      'PDF import that turns source material into an editable document.',
      'Email verification, password recovery, Google sign-in and account session controls.',
      'Responsive mobile layouts, keyboard shortcuts, and light and dark themes.',
    ],
  },
];
