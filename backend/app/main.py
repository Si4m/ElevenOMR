from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .database import engine, Base
from .config import settings
from .routers import auth, exams, sheets, results, answer_keys

Base.metadata.create_all(bind=engine)

app = FastAPI(title="SmartOMR API", version="1.0.0")

allowed_origins = [settings.FRONTEND_ORIGIN]
if settings.FRONTEND_ORIGIN == "http://localhost:3000":
    allowed_origins.append("http://127.0.0.1:3000")

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Authorization", "Content-Type"],
)

app.include_router(auth.router)
app.include_router(exams.router)
app.include_router(sheets.router)
app.include_router(results.router)
app.include_router(answer_keys.router)

@app.get("/api/health")
def health():
    return {"status": "ok"}