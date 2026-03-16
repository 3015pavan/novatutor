# NovaTutor

NovaTutor is an AI-powered learning-content pipeline that transforms a simple PDF into an interactive lesson experience.

It takes uploaded study material, turns it into a structured multi-scene lesson, adds narration and scene visuals, and renders a final educational video. Around that pipeline, it also provides a live tutor, visual analysis, quiz generation, and real-world context to make learning more interactive.

## What It Does

- Upload a PDF and extract lesson content
- Build a structured lesson script with scene-by-scene narration
- Generate voice clips for each scene
- Generate short scene reels to match the lesson content
- Render a final lesson video
- Answer learner questions through tutor chat and live tutor mode
- Analyze diagrams or charts from the uploaded lesson
- Generate quizzes from the lesson script
- Pull in real-world examples and context

## Core Features

### 1. PDF Ingestion

- Uploads PDFs to Supabase Storage
- Extracts text using PyMuPDF
- Stores lesson metadata and extracted content
- Builds multimodal lesson context for downstream retrieval

### 2. Script Generation

- Uses Amazon Nova Pro to convert extracted lesson content into a scene-based teaching script
- Produces headings, narration, visual descriptions, and reasoning traces
- Supports editable scene narration in the UI

### 3. Voice Generation

- Uses Amazon Polly as the primary voice synthesis engine
- Falls back to gTTS when configured or when live synthesis is unavailable
- Generates per-scene audio clips for synchronized playback

### 4. Scene Reel Generation

- Uses Amazon Nova Reel for scene-specific visual loop generation
- Includes safer retry and local fallback behavior for blocked or failed prompts
- Stores generated reels for use in the final lesson video

### 5. Final Video Rendering

- Uses FFmpeg-based composition
- Combines narration, scene reels, overlays, transitions, and timing into a final lesson video

### 6. Interactive Learning Tools

- Tutor Chat: ask questions about the uploaded lesson
- Live Session: interruptible live tutor mode
- See-and-Speak: analyze diagrams or charts from lesson pages
- Lesson Quiz: generate and submit quiz questions
- Real-World Context: fetch current examples related to the lesson topic

## Models and Services Used

- Amazon Nova Pro
  - Script generation
  - Visual analysis explanations
  - Quiz generation
  - Tutor-style lesson Q&A
- Amazon Nova Sonic
  - Live tutor responses
- Amazon Polly
  - Primary voice synthesis
- Amazon Nova Reel
  - Scene reel generation
- gTTS
  - Voice fallback
- Supabase
  - Database and object storage
- FFmpeg
  - Final video rendering

## Tech Stack

### Frontend

- Next.js 16
- React 19
- TypeScript
- Zustand
- Tailwind CSS

### Backend

- FastAPI
- Python 3.11+
- WebSockets
- Supabase Python client
- Boto3 / Botocore
- PyMuPDF
- MoviePy
- FFmpeg

## Project Structure

```text
novax/
├─ backend/
│  ├─ app/
│  │  ├─ routers/
│  │  ├─ config.py
│  │  ├─ models.py
│  │  └─ main.py
│  ├─ services/
│  ├─ requirements.txt
│  └─ .env.example
├─ frontend/
│  ├─ app/
│  ├─ components/
│  ├─ context/
│  └─ package.json
└─ supabase/
```

## Environment Variables

Create `backend/.env` from `backend/.env.example`.

Required values:

```env
SUPABASE_URL=
SUPABASE_KEY=
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_REGION=us-east-1

BEDROCK_MODE=auto
NOVA_PRO_MODEL_ID=amazon.nova-pro-v1:0
NOVA_REEL_MODEL_ID=amazon.nova-reel-v1:1
NOVA_EMBEDDINGS_MODEL_ID=amazon.nova-multimodal-embed-v1:0

USE_LIVE_NOVA_REEL=false
NOVA_REEL_OUTPUT_S3_URI=
NOVA_REEL_POLL_SECONDS=10
NOVA_REEL_TIMEOUT_SECONDS=900

USE_LIVE_NOVA_SONIC=false
POLLY_VOICE_ID=Matthew

CORS_ORIGINS=http://localhost:3000
LOG_LEVEL=INFO
```

### Bedrock Mode

- `live`: fail fast on AWS/Bedrock/Polly issues
- `auto`: try live services first, then use allowed fallbacks
- `fallback`: skip Bedrock-dependent flows and use local fallback behavior where supported

## Local Setup

### Backend

```bash
cd backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Frontend runs on `http://localhost:3000`

Backend runs on `http://localhost:8000`

## End-to-End Flow

1. Upload a PDF
2. Extract text and store lesson metadata
3. Generate a structured scene-based script
4. Explore tutor, analysis, quiz, and real-world context features
5. Generate voice clips
6. Generate scene reels
7. Render the final lesson video

## API Overview

Main backend routes:

- `POST /api/ingest`
- `POST /api/generate-script`
- `PUT /api/update-script`
- `POST /api/generate-voice`
- `POST /api/generate-visuals`
- `POST /api/render-video`
- `POST /api/generate-quiz`
- `POST /api/submit-quiz`
- `POST /api/chat`
- `POST /api/analyze-visual`
- `POST /api/real-world-context`
- `POST /api/live-session`
- `GET /api/lessons/{lesson_id}`

## Demo Highlights

NovaTutor is designed to demonstrate:

- PDF-to-video lesson generation
- Multimodal educational assistance
- AI-guided tutoring and assessment
- Practical use of Amazon Nova models in a full-stack learning application

## Current Notes

- Live AWS-based generation can take a few minutes for reels and voice depending on provider latency
- The app includes fallback paths for some generation steps to keep the demo reliable
- Scene reels are required before final render so each scene background matches lesson content


