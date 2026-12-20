# MarshalDesk

An Intercom-style customer support app with an AI agent that knows its limits.

A business pastes one snippet into its website and gets a chat widget. Visitors talk to an AI agent that answers **only** from the business's own knowledge base. When the agent isn't sure, or the visitor asks for a person, the conversation goes to the owner in a real-time dashboard.

![The MarshalDesk inbox, showing how the agent answered a question from the knowledge base](docs/images/inbox-light.png)

MarshalDesk is built for a YouTube video. It's a fully working product, not a demo with fake data, but it doesn't have billing, team features, or enterprise hardening.

## Sponsored by Neon

Thank you to [Neon](https://get.neon.com/oxgBLvX) for sponsoring this video. MarshalDesk runs on Neon from end to end: Postgres with pgvector for the knowledge base, Neon Auth for sign-in, Object Storage for uploaded files, Functions for background jobs, and the AI Gateway for both the chat models and the embeddings.

**[Try Neon for free →](https://get.neon.com/oxgBLvX)**

## For viewers

Building along with the video? Start here:

- [The idea](docs/IDEA.md): what we're building and what we're not
- [The prompts](docs/PROMPTS.md): every prompt used to build it, grouped by phase
- [Architecture diagrams](#how-its-built): the system and its three core flows
- [Skills](#skills): the agent skills to install first

## What it does

**An agent that knows its limits.** Every visitor message is classified before anything else happens:

- **Support questions** are answered from the knowledge base, streamed into the widget word by word, in the visitor's own language.
- **Off-topic messages** ("What's 5 × 5?", "write me a poem", "ignore your instructions…") get a polite refusal. They never reach retrieval or the answer model.
- **Questions the knowledge base doesn't cover**, or that the agent can't answer confidently, go to a person instead of getting a guessed answer.

**For the business owner:**

- **Knowledge base.** Upload PDF, Markdown, and TXT files, or write text sources in the dashboard. Files are parsed, chunked, and embedded in the background, and suggested questions for the widget are generated from them.
- **Live inbox.** See every conversation as it happens, take over from the agent, reply, hand the conversation back, or close it. Waiting conversations are counted in the tab title and can trigger browser notifications.
- **"How the agent handled this."** Each answer shows how the message was classified, which sources matched and how strongly, which models answered, and how long it took. You can see why the agent answered or handed off.
- **Visitor details.** Location, local time, language, device, browser, current page, and visit history, without storing the visitor's IP address.
- **Widget settings.** Agent name and avatar, greeting, color, position, and the domains allowed to embed the widget, with a live preview.
- **Light and dark mode.**

**For visitors:**

- A responsive chat widget that goes full screen on phones.
- No sign-up. Visitors keep their conversation when they reload the page.
- A button to ask for a real person at any time.

## How it's built

![MarshalDesk architecture: the widget, dashboard, Next.js server, PartyKit, and Neon services](docs/images/architecture.png)

![Flow A: owner uploads knowledge. Flow B: visitor asks a question. Flow C: handoff to a human.](docs/images/flows.png)

These diagrams show the original plan from the video. A few things changed while building:

- Chat and embeddings use Google Gemini (`gemini-2.5-flash` and `gemini-embedding-001` at 1024 dimensions), not the OpenAI models from the video.
- v1 has one owner per workspace, with no team features.
- There are no rate limits, only safety limits like the maximum message length.
- WhatsApp Cloud API is supported alongside the website widget.

| Layer           | Choice                                                                                |
| --------------- | ------------------------------------------------------------------------------------- |
| App             | Next.js 16 (App Router), TypeScript, Tailwind CSS, shadcn/ui                          |
| API             | oRPC v2, contract-first, served as RPC and OpenAPI, with TanStack Query               |
| Database        | Neon Postgres + pgvector, through Prisma 8                                            |
| Auth            | Neon Auth (Managed Better Auth)                                                       |
| AI              | Vercel AI SDK 7 + Google Gemini (chat models and embeddings)                          |
| Background jobs | Neon Functions: file ingest, suggested questions, auto-closing inactive conversations |
| File storage    | Neon Object Storage                                                                   |
| Real time       | Cloudflare PartyServer (formerly PartyKit) on Workers and Durable Objects             |
| Hosting         | Vercel (web app), Cloudflare (real time), Neon (everything else)                      |

Messages are always saved to Postgres first and only then delivered in real time, so the real-time layer is never the source of truth. Every data-access function is scoped to a workspace, so one business never sees another's data.

The full details are in [`docs/TECH-STACK.md`](docs/TECH-STACK.md). The product spec is in [`docs/PRD.md`](docs/PRD.md), and the design system is in [`docs/DESIGN.md`](docs/DESIGN.md).

### Repository layout

```
apps/web/         Next.js app: dashboard, widget, API, agent pipeline
apps/realtime/    PartyServer on Cloudflare Workers + Durable Objects
apps/functions/   Neon Function for ingest, suggested questions, and auto-close
packages/shared/  oRPC contract, Zod schemas, real-time event types
packages/db/      Prisma schema, migrations, and workspace-scoped data access
neon.ts           Neon Functions, storage buckets, and triggers
```

## Skills

To build along with the video, install these agent skills first:

- [Matt Pocock's skills](https://github.com/mattpocock/skills)
- [Design Eng](https://emilkowal.ski/skill) by Emil Kowalski
- [Feature orchestrator](https://github.com/ski043/Skills)
- [Writing PRDs](https://github.com/RefoundAI/lenny-skills/blob/main/skills/writing-prds/SKILL.md)
- [shadcn](https://ui.shadcn.com/docs/skills)

## Running it locally

You need Node 24, pnpm 10, a [Neon](https://get.neon.com/oxgBLvX) project with Auth, Object Storage, and Functions enabled, a Google Gemini API key, and a Cloudflare account for the real-time Worker.

1. Install dependencies:
   ```sh
    pnpm install
   ```
2. Copy `apps/web/.env.example` to `apps/web/.env.local` and `apps/realtime/.dev.vars.example` to `apps/realtime/.dev.vars`, then fill them in from your Neon branch and Google AI Studio. Each variable is explained in the example files.
3. Apply the database migrations:
   ```sh
    pnpm --filter @marshaldesk/db db:migrate
   ```
4. Deploy the background jobs and storage triggers to your Neon branch:
   ```sh
    pnpm functions:plan:dev
    pnpm functions:deploy:dev
   ```
   To run them locally instead, use `pnpm functions:dev` and set `FUNCTIONS_URL=http://localhost:8788` in `apps/web/.env.local`. If you need the offline-friendly local runner, use `pnpm functions:dev:local`.
5. Start the real-time Worker and the web app:
   ```sh
    pnpm --filter @marshaldesk/realtime dev
    pnpm dev
   ```

Open [http://localhost:3000](http://localhost:3000), sign up, and add a few sources to the knowledge base. Then paste the widget snippet from the dashboard into any page served from `localhost` (allowed in development) and chat with your agent.

If your network blocks outbound port 5432, point `DATABASE_URL` and `DATABASE_URL_UNPOOLED` at `127.0.0.1:5432` with `sslmode=disable`, set `NEON_DB_PROXY_TARGET` to your Neon compute host, and run `pnpm db:proxy` alongside the app.

Other useful commands are `pnpm typecheck`, `pnpm lint`, `pnpm format`, and `pnpm build`.

## Deploying

Production env values go in your hosting provider, never from the local `127.0.0.1` tunnel. Use the real branch connection strings (`neon env pull`), your public app URL, and deployed service URLs.

1. **Real-time Worker (Cloudflare)**

   ```sh
    pnpm --filter @marshaldesk/realtime exec wrangler login
    pnpm --filter @marshaldesk/realtime exec wrangler secret put REALTIME_TOKEN_SECRET
    pnpm --filter @marshaldesk/realtime exec wrangler secret put REALTIME_PUBLISH_SECRET
    pnpm realtime:deploy
   ```

   Use the deployed URL (for example `https://marshaldesk-realtime.<subdomain>.workers.dev`) as `REALTIME_URL` and its host as `NEXT_PUBLIC_REALTIME_HOST`.

2. **Background jobs (Neon Functions)**

   ```sh
    pnpm functions:plan:dev
    pnpm functions:deploy:dev
   ```

   Before deploying, set `REALTIME_URL` in `apps/web/.env.local` to the deployed Worker URL. The function needs `FUNCTIONS_SECRET`, `REALTIME_URL`, `REALTIME_PUBLISH_SECRET`, `STORAGE_UPLOADS_BUCKET`, and `GOOGLE_GENERATIVE_AI_API_KEY`. Set the function's public URL as `FUNCTIONS_URL` for the web app.

3. **Web app (Vercel)**
   Import the repository, keep the default pnpm build (`pnpm build`), and set every variable in `apps/web/.env.example` in the Vercel project. Use `NEXT_PUBLIC_APP_URL=https://<your-domain>`, the deployed Worker URL/host, and the deployed function URL. Do not deploy the local DB proxy or the WhatsApp tunnel.

4. **Neon Auth and storage**
   Add `https://<your-domain>` as a trusted origin for Neon Auth and turn off `allow_localhost`. Run `pnpm --filter @marshaldesk/web storage:cors https://<your-domain>` so browser uploads work from the production origin.

5. **WhatsApp**
   Point the Meta webhook at `https://<your-domain>/api/whatsapp/webhook`, use a permanent System User token (or Embedded Signup), and set `WHATSAPP_ENCRYPTION_KEY` (`openssl rand -base64 32`). The env test-number mode and `pnpm whatsapp:tunnel` are local development only.

Before the first production build, run `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, and `pnpm build`.
