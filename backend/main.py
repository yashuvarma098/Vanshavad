"""
main.py
───────
FastAPI application entry point.

This file:
1. Creates the FastAPI app instance
2. Configures CORS (allows React frontend to call the API)
3. Registers all routers (auth, members, tree, photos, certificates)
4. Connects to MongoDB on startup
5. Closes MongoDB on shutdown
6. Provides a health check endpoint

Run with:
    uvicorn main:app --reload --port 8000

API docs available at:
    http://localhost:8000/docs      ← Swagger UI
    http://localhost:8000/redoc     ← ReDoc
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from config.database import connect_db, close_db
from config.settings import FRONTEND_URL, APP_NAME
from routes.auth         import router as auth_router
from routes.members      import router as members_router
from routes.tree         import router as tree_router
from routes.photos       import router as photos_router
from routes.certificates import router as certificates_router
from routes.trees       import router as trees_router


# ── Create FastAPI app ────────────────────────────────────────
app = FastAPI(
    title=APP_NAME,
    description="Digital Vanshavali Certificate & Family Tree Management System API",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
)


# ── CORS Middleware ───────────────────────────────────────────
# Allows the React frontend (localhost:3000 or Vercel URL)
# to make requests to this FastAPI backend.
# Without this, browsers block cross-origin API requests.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        FRONTEND_URL,
        "http://localhost:3000",
        "https://*.vercel.app",      # Vercel deployment
    ],
    allow_credentials=True,
    allow_methods=["*"],             # GET, POST, PUT, DELETE etc.
    allow_headers=["*"],             # Authorization, Content-Type etc.
)


# ── Startup & Shutdown Events ─────────────────────────────────
@app.on_event("startup")
async def startup():
    """Called when the server starts — connects to MongoDB."""
    await connect_db()
    print(f"🚀 {APP_NAME} API started")


@app.on_event("shutdown")
async def shutdown():
    """Called when the server shuts down — closes DB connection."""
    await close_db()
    print(f"🛑 {APP_NAME} API stopped")


# ── Register all routers ──────────────────────────────────────
app.include_router(auth_router)          # /api/auth/*
app.include_router(members_router)       # /api/members/*
app.include_router(tree_router)          # /api/tree/*
app.include_router(photos_router)        # /api/photos/*
app.include_router(certificates_router)  # /api/certificate/*
app.include_router(trees_router)         # /api/trees/*   (multi-tree)


# ── Health check endpoint ─────────────────────────────────────
@app.get("/", tags=["Health"])
async def root():
    """
    Health check — confirms the API is running.
    Response: { "status": "ok", "app": "Vanshavad", "version": "1.0.0" }
    """
    return {
        "status":  "ok",
        "app":     APP_NAME,
        "version": "1.0.0",
        "message": "Vanshavad API is running",
    }


@app.get("/health", tags=["Health"])
async def health():
    return {"status": "healthy"}