# CodeBits — Academic Resource Platform & Institutional Portal

Production full-stack web platform for Mumbai University engineering students (Rev-2019 'C' Scheme and NEP-2020) and 11th/12th engineering entrance aspirants (HSC, MHT-CET, JEE Main & Advanced), guided by Prof. Rohit Falake (M.R.F).

---

## Screenshots

### Landing Page (`/`)
![CodeBits Landing Page](docs/screenshots/home.png)

### Academic Vault (`/vault`)
![CodeBits Academic Vault](docs/screenshots/vault.png)

### 11th & 12th Entrance & CAP Hub (`/11th-12th`)
![CodeBits 11th and 12th Hub](docs/screenshots/junior-hub.png)

### Lectures & Live Streams (`/lectures`)
![CodeBits Lectures and Live Streams](docs/screenshots/lectures.png)

### About & Faculty (`/about`)
![CodeBits About and Faculty](docs/screenshots/about.png)

---

## Core Features

- **Academic Vault (`/vault`)**: Filterable catalog of question papers (PYQs), lecture notes, syllabi, and verified solutions across branches (`ALL`, `COMPS`, `IT`, `AI-DS`, `EXTC`, `MECH`, `CIVIL`) and semesters (1–8), backed by MongoDB and GridFS.
- **Protected Canvas Document Viewer (`/viewer/[id]`)**: Authenticated `pdf.js` HTML5 canvas rendering with dynamic user watermarking, background/watermark whitening, focus-loss masking, shortcut deterrence, and AI syllabus overview generation.
- **11th & 12th Entrance & CAP Hub (`/11th-12th`)**: Archive of HSC, MHT-CET, and JEE Main/Advanced PYQs, CAP Rounds I–IV College Predictor, 372 engineering colleges directory with FRA fees and cutoff records, PCM eligibility check, reservation guide, and scrutiny document checklist.
- **AI Question Bank Solver (`/solver`)**: Authenticated PDF/image question extraction and mark-specific Mumbai University solution generation with KaTeX math, Mermaid diagrams, MongoDB response caching (`AnswerCache`), request coalescing, and per-user rate limiting.
- **Document Converter (`/converter`)**: Admin-only micro-batch Vision OCR to `.docx` and `.pptx` conversion with LaTeX formatting, slide templates, and automated diagram cropping via `sharp`.
- **Lectures & Live Broadcasts (`/lectures`, `/admin/lectures`)**: Curated YouTube lecture catalog with branch/semester filtering and an admin broadcast console.
- **Community Upload & Moderation (`/upload`)**: Authenticated PDF contribution pipeline with `%PDF` magic-byte verification, 4.5 MB limit enforcement (with lossless `pdf-lib` compression fallback), and admin moderation (`pending`, `approved`, `rejected`).
- **About & Institutional Portal (`/about`)**: Placement metrics, verified 8-member faculty directory, and offline center information.

---

## Tech Stack

- **Framework**: Next.js 16.3.4 (App Router, Turbopack), React 19.2.8, TypeScript 5
- **Database & File Storage**: MongoDB Atlas, Mongoose 9.11.0, MongoDB GridFS
- **AI Integration**: Google Gemini API (`@google/genai`) with multi-key round-robin rotation, cooldown tracking, and model failover
- **Authentication & Validation**: JWT (`jose`, `HttpOnly` cookie), `bcryptjs`, Zod 4
- **Styling & Animation**: Tailwind CSS v4, Framer Motion, GSAP (`@gsap/react`), Lenis, `@number-flow/react`, Lucide Icons
- **Document & Math Processing**: `pdf.js`, `pdf-lib`, `pdf-parse`, `jspdf`, `docx`, `mammoth`, `pptxgenjs`, `sharp`, `katex`, `mermaid`

---

## Project Structure

```text
CODEBITS/
├── README.md
├── docs/
│   └── screenshots/              # README UI screenshots
└── codebits/                     # Next.js application root
    ├── app/                      # App Router pages & API route handlers
    │   ├── (pages)/              # /, /vault, /11th-12th, /solver, /converter, /lectures, /about, /upload, /login, /viewer/[id]
    │   └── api/                  # Auth, AI (extract/solve), converter, resources, lectures, entrance-papers
    ├── components/               # UI, DRM viewer, CAP predictor, AI renderers, navigation, upload forms
    ├── data/                     # CAP college & cutoff dataset
    ├── lib/                      # DB connection, JWT auth, GridFS storage, Gemini failover, PDF/DOCX/PPTX utilities
    ├── models/                   # Mongoose schemas (User, Resource, QuestionPaper, EntrancePaper, Lecture, AnswerCache, SyllabusOverview)
    ├── public/                   # Brand assets, faculty portraits, exam logos, slide templates
    ├── scripts/                  # Database seed, entrance PYQ ingestion, and defensive security check scripts
    ├── types/                    # TypeScript interfaces
    ├── middleware.ts             # Route gating (/viewer, /upload, /solver) and first-visit routing
    ├── next.config.ts            # Next.js configuration
    └── .env.example              # Environment variable template
```

---

## Local Development Setup

1. **Enter the application directory:**
   ```bash
   cd codebits
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Configure environment variables:**
   Copy `codebits/.env.example` to `codebits/.env.local` and fill in your credentials:
   ```env
   MONGODB_URI=mongodb+srv://<username>:<password>@<cluster-url>/codebits?retryWrites=true&w=majority
   JWT_SECRET=<strong-random-secret>
   NEXT_PUBLIC_APP_URL=http://localhost:3000
   GEMINI_API_KEY=<your-gemini-api-key>
   GEMINI_BACKUP_KEYS=<optional-comma-separated-backup-keys>

   # Optional: required only if seeding the initial admin account via scripts/seed.mjs
   ADMIN_FULL_NAME=Prof. Rohit Falake (M.R.F)
   ADMIN_USERNAME=codebits
   ADMIN_EMAIL=mrf@codebits.ac.in
   ADMIN_PHONE=<10-digit-phone>
   ADMIN_PASSWORD=<strong-admin-password>
   ```

4. **Run the development server:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000` in your browser.

5. **Available scripts (run inside `codebits/`):**
   - `npm run build` — Production Next.js build
   - `npm run start` — Start production server
   - `npm run lint` — Run ESLint
   - `npm run seed` — Seed initial admin user (when `ADMIN_*` env vars are set) and sample resources
   - `npm run test:security` — Run defensive security and MongoDB connectivity checks

---

## Deployment on Vercel

When connecting this repository to Vercel:

- **Root Directory**: `codebits`
- **Build Command**: `npm run build`
- **Output Directory**: `.next`
- **Node.js Version**: `20.x` or `24.x`
- **Environment Variables**: Add `MONGODB_URI`, `JWT_SECRET`, `NEXT_PUBLIC_APP_URL`, `GEMINI_API_KEY`, and `GEMINI_BACKUP_KEYS` in your Vercel Project Settings before deploying.

---

## Copyright

Created and developed exclusively by **Rehan Ansari**.

Copyright (c) 2026 Rehan Ansari. All rights reserved.
