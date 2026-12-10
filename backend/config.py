"""Settings read from backend/.env. If .env is missing, one is created with a random SECRET_KEY."""
import os
import secrets
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent          # the backend folder
ROOT_DIR = BASE_DIR.parent                          # the smartstore folder (the frontend)
ENV_FILE = BASE_DIR / ".env"

if not ENV_FILE.exists():
    # First run: write a private random secret so logins work without any setup
    ENV_FILE.write_text(
        "SECRET_KEY=%s\nTOKEN_MINUTES=10080\nDATABASE_URL=sqlite:///./backend/voltcart.db\n" % secrets.token_urlsafe(48),
        encoding="utf-8",
    )
load_dotenv(ENV_FILE)

SECRET_KEY = os.getenv("SECRET_KEY", "")
if len(SECRET_KEY) < 16 or SECRET_KEY == "change-me":
    raise RuntimeError("Set a long random SECRET_KEY in backend/.env")
TOKEN_MINUTES = int(os.getenv("TOKEN_MINUTES", "10080"))
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./backend/voltcart.db")
# A relative SQLite path is always read from the smartstore folder, wherever the server is started
if DATABASE_URL.startswith("sqlite:///./"):
    DATABASE_URL = "sqlite:///" + str(ROOT_DIR / DATABASE_URL[len("sqlite:///./"):])
