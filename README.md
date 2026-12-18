# SmartOMR

SmartOMR is a teacher-facing OMR checking application built with Next.js, FastAPI, SQLAlchemy, and OpenCV. The local development setup uses SQLite; configure `DATABASE_URL` to use another SQLAlchemy-supported database such as PostgreSQL.

## Architecture

- **Frontend:** Next.js App Router, TypeScript, responsive CSS. The dashboard and exam pages call the API; they do not contain static result data.
- **API:** FastAPI handles registration/login, owner-scoped exams, answer keys, sheet intake, corrections, analytics, and CSV export.
- **Persistence:** SQLAlchemy models store users, exam configuration/answer keys, and student sheet results.
- **OMR:** OpenCV performs image decoding, document boundary detection, perspective correction, bubble candidate detection, and fill-ratio comparison. Ambiguous multiple marks and incomplete layouts are returned for teacher review; they are not silently assigned to question numbers.
- **Files:** Uploads are stored under `UPLOAD_DIR`. Sheet previews are served only through an authenticated, exam-owner-checked endpoint.

## Run locally

Requires Python 3.10+ and Node.js 20.9+.

1. Start the API:

   ```sh
   cd backend
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   cp .env.example .env
   ```

   Replace `SECRET_KEY` in `.env` with a random value before using real student data, then run:

   ```sh
   uvicorn app.main:app --reload
   ```

2. In another terminal, start the web app:

   ```sh
   cd frontend
   npm install
   npm run dev
   ```

   Open `http://localhost:3000`, create a teacher account, and use the API docs at `http://localhost:8000/docs` if needed. The frontend defaults to `http://localhost:8000`; set `NEXT_PUBLIC_API_URL` to override it.

## Current workflow

1. Create an account and an exam with a manual answer key or detect a key from an image, then verify every answer.
2. Upload image batches or a multi-page PDF. A PDF page is one student sheet; enter a unique student ID for each page.
3. Review the original scan, correct responses, save to recalculate, and approve the result.
4. Search/filter result rows, view question analytics, and download a ranked CSV.

The API rejects duplicate student IDs within an exam. Images and PDFs are limited to 20 MB each; batch uploads support up to 100 images or PDF pages.

## OMR layout and deployment limits

The included detector is an OpenCV baseline for sheets with a clearly visible rectangular page and a regular, evenly spaced bubble grid. It intentionally sends incomplete grids and uncertain/multiple marks to manual review. Its thresholds and canonical warp are not calibrated for every institution's form; validate against representative scans before using scores operationally. The current UI does not provide a template designer, student-ID bubble decoder, or PDF/Excel report generator. CSV export is implemented.

Before production use, add institution-specific template calibration and a labeled validation set, database migrations, durable/private object storage, rate limiting, account recovery/administration, and deployment secrets/TLS. Do not use the development secret or SQLite for a multi-instance deployment.
