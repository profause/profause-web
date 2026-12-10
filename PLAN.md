profause website — agent execution plan
Project overview
Architecture

Static-first website

Backend

Firebase

Content

MDX + Firestore

Deployment

Firebase Hosting



Primary objectives
- Publish technical articles and engineering tutorials.
- Showcase projects, experience and technical expertise.
- Collect software engineering news automatically.
- Review and curate news before publishing.
- Manage content through an admin dashboard.
- Support light and dark themes.

1. Agent structure
Use one orchestrator agent to coordinate implementation and six specialist agents.
Agent	Responsibility	Primary deliverable
Agent 0 — Lead	Architecture, integration, reviews	Working integrated application
Agent 1 — Foundation	Astro, TypeScript, Tailwind, project configuration	Application foundation
Agent 2 — Frontend	Pages, layouts, components, themes	Public website
Agent 3 — Content	MDX, blog, projects, Keystatic	Publishing workflow
Agent 4 — Firebase	Auth, Firestore, Storage, Functions	Backend services
Agent 5 — News	RSS ingestion, deduplication, editorial workflow	News pipeline
Agent 6 — DevOps & QA	CI/CD, security, testing, deployment	Production-ready release

Important: Agents should work in separate branches or worktrees. Agent 0 owns shared interfaces, integration decisions, and final merges.
2. Implementation phases
1. Phase 1 — Project foundation
   Can start immediately
   Owner: Agent 1, supervised by Agent 0.
   
   Tasks:
   - [ ] Initialize Astro with TypeScript.
   - [ ] Configure Tailwind CSS.
   - [ ] Configure formatting, linting and type checking.
   - [ ] Create the monorepo structure.
   - [ ] Add environment variable validation.
   - [ ] Configure Firebase SDK.
   - [ ] Add shared TypeScript types and schemas.
   Acceptance criteria:
   - Application runs locally.
   - npm run build succeeds.
   - Type checking succeeds.
   - Environment variables are documented.
   - Firebase configuration does not expose server secrets.
2. Phase 2 — Public website
   
   Owner: Agent 2.
   
   Tasks:
   - [ ] Build responsive navigation and footer.
   - [ ] Build homepage and personal introduction.
   - [ ] Build About page.
   - [ ] Build Projects listing and detail pages.
   - [ ] Build Blog listing and article pages.
   - [ ] Build Tech Radar / Engineering News page.
   - [ ] Implement light and dark themes.
   - [ ] Add SEO metadata, Open Graph and sitemap.
   - [ ] Add responsive mobile layouts.
   Acceptance criteria:
   - All public pages render correctly.
   - Theme toggle works and persists.
   - Layout works on mobile, tablet and desktop.
   - Blog and project pages have correct metadata.
   - No broken navigation links.
3. Phase 3 — Content publishing
   
   Owner: Agent 3.
   
   Tasks:
   - [ ] Define MDX content schemas.
   - [ ] Implement blog article frontmatter.
   - [ ] Implement project content schema.
   - [ ] Configure Keystatic.
   - [ ] Integrate GitHub-backed content publishing.
   - [ ] Add article categories and tags.
   - [ ] Add reading time and related articles.
   - [ ] Implement pagination and search.
   Acceptance criteria:
   - A Markdown article can be created locally.
   - Article appears automatically in the blog listing.
   - Invalid frontmatter fails validation.
   - Keystatic can create and edit content.
   - Content changes trigger a website rebuild.
4. Phase 4 — Firebase services and administration
   
   Owner: Agent 4.
   
   Tasks:
   - [ ] Configure Firebase Authentication.
   - [ ] Define administrator authorization.
   - [ ] Design Firestore collections.
   - [ ] Implement Firestore repository functions.
   - [ ] Configure Firebase Storage.
   - [ ] Create admin dashboard authentication.
   - [ ] Implement admin CRUD operations for editorial data.
   - [ ] Write Firestore and Storage security rules.
   Acceptance criteria:
   - Only authorized administrators can access admin functions.
   - Public visitors can read published news only.
   - Unauthorized users cannot modify editorial records.
   - Storage uploads enforce appropriate permissions and limits.
   - Firestore rules have automated tests.
5. Phase 5 — Automated engineering news
   
   Owner: Agent 5.
   
   Tasks:
   - [ ] Create configurable RSS source registry.
   - [ ] Implement scheduled feed collection.
   - [ ] Parse and normalize RSS/Atom feeds.
   - [ ] Deduplicate articles by canonical URL.
   - [ ] Classify articles by engineering category.
   - [ ] Store collected articles as pending review.
   - [ ] Implement approve, reject and edit actions.
   - [ ] Implement publishing and unpublishing.
   - [ ] Record source attribution and review history.
   Acceptance criteria:
   - Scheduled collection runs successfully.
   - Duplicate URLs do not create duplicate records.
   - New articles enter pending_review.
   - No article is published automatically.
   - Admin can edit, approve or reject articles.
   - Published news is visible on the public site.
6. Phase 6 — CI/CD, security and release
   
   Owner: Agent 6, supervised by Agent 0.
   
   Tasks:
   - [ ] Configure GitHub Actions.
   - [ ] Run lint, type checking and tests on pull requests.
   - [ ] Build Astro production output.
   - [ ] Configure Firebase Hosting deployment.
   - [ ] Configure Functions deployment.
   - [ ] Verify production security rules.
   - [ ] Run accessibility and responsive checks.
   - [ ] Configure Firebase budget alerts.
   - [ ] Document deployment and rollback procedures.
   Acceptance criteria:
   - Pull requests cannot pass without required checks.
   - Production deployment occurs only from the approved branch.
   - Firebase Hosting serves the production website.
   - Functions deploy successfully.
   - Security tests pass.
   - Deployment and rollback instructions are documented.
3. Repository structure
Ask Agent 1 to establish this structure before other agents begin integration.
engineering-website/
├── apps/
│   ├── web/
│   │   ├── public/
│   │   ├── src/
│   │   │   ├── components/
│   │   │   ├── layouts/
│   │   │   ├── pages/
│   │   │   ├── content/
│   │   │   │   ├── blog/
│   │   │   │   └── projects/
│   │   │   ├── lib/
│   │   │   │   └── firebase/
│   │   │   └── styles/
│   │   └── astro.config.mjs
│   └── functions/
│       └── src/
│           ├── auth/
│           ├── news/
│           ├── storage/
│           └── index.ts
├── packages/
│   └── shared/
│       └── src/
│           ├── types/
│           └── schemas/
├── firestore.rules
├── firestore.indexes.json
├── storage.rules
├── firebase.json
├── keystatic.config.ts
├── package.json
└── README.md


4. Shared contracts between agents
Agent 0 must approve these interfaces before Agents 3, 4 and 5 implement their respective integrations.

News item
interface NewsItem {
  id: string;
  title: string;
  description: string;
  originalUrl: string;
  canonicalUrl: string;
  sourceId: string;
  category: string;
  publishedAt: string;
  collectedAt: string;

  status:
    | "pending_review"
    | "approved"
    | "rejected"
    | "published";

  reviewedAt?: string;
  reviewedBy?: string;
}


News source
interface NewsSource {
  id: string;
  name: string;
  feedUrl: string;
  enabled: boolean;
  categories: string[];
  lastFetchedAt?: string;
}


Article frontmatter
---
title: "Understanding Go Concurrency"
description: "A practical guide to Go concurrency."
publishedAt: "2026-12-10"
updatedAt: "2026-12-10"
author: "Your Name"
tags:
  - Go
  - Backend Engineering
category: "Software Engineering"
draft: true
---


Important architectural boundary: MDX in Git is the source of truth for long-form articles and projects. Firestore is the source of truth for collected news and editorial review records. Avoid implementing two competing content systems.
5. Agent execution and dependencies
The following tasks can run concurrently once the foundation and shared contracts are ready.
Execution sequence
Agent 0 + Agent 1

Foundation, repository and shared contracts


Agent 2

Public frontend


Agent 3

Content publishing


Agent 4

Firebase services


Agent 6

CI/CD and QA foundation




Agent 5

News ingestion and editorial workflow

Depends on Agent 4's Firebase contracts and Agent 0's approved news schema.


Agent 0 — Integration and release

End-to-end testing, merge approval and production readiness


6. Instructions every coding agent must follow
Give these rules to every agent:
1. Read the project README and architecture documents before coding.
2. Do not change shared interfaces without notifying Agent 0.
3. Work only within assigned directories unless approved.
4. Use TypeScript strict mode.
5. Write tests alongside implementation.
6. Do not hardcode credentials, API keys or environment-specific values.
7. Do not bypass Firebase security rules for convenience.
8. Do not introduce unnecessary dependencies.
9. Do not publish automatically collected news without human approval.
10. Do not mark a task complete until its acceptance criteria pass.
11. Document assumptions, configuration and deployment requirements.
12. Submit a concise completion report with changed files, tests, known issues and remaining work.
7. Definition of done
The project is complete when:
- [ ] Public website is responsive and deployed.
- [ ] Light and dark themes work.
- [ ] Blog articles can be published using MDX.
- [ ] Keystatic supports browser-based editing.
- [ ] Projects can be managed through the content workflow.
- [ ] Administrator authentication is enforced.
- [ ] RSS collection runs on schedule.
- [ ] News enters a review queue before publication.
- [ ] Approved news appears on the public website.
- [ ] Search, SEO and sitemap work.
- [ ] CI/CD checks and deployment work.
- [ ] Firebase rules and tests are verified.
- [ ] README contains local development and deployment instructions.