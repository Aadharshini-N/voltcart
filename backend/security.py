"""Password hashing (bcrypt), login tokens (JWT) and the 'current user' checks."""
from datetime import datetime, timedelta, timezone
import bcrypt
import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session
from .config import SECRET_KEY, TOKEN_MINUTES
from .database import get_db
from .models import User

bearer = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8")[:72], bcrypt.gensalt()).decode()


def check_password(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8")[:72], hashed.encode())
    except ValueError:
        return False


def make_token(user: User) -> str:
    exp = datetime.now(timezone.utc) + timedelta(minutes=TOKEN_MINUTES)
    return jwt.encode({"sub": str(user.id), "role": user.role, "exp": exp}, SECRET_KEY, algorithm="HS256")


def current_user(cred: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)) -> User:
    """Reads 'Authorization: Bearer <token>'. 401 if missing, expired or the user is blocked or gone."""
    if not cred:
        raise HTTPException(401, "Please sign in.")
    try:
        data = jwt.decode(cred.credentials, SECRET_KEY, algorithms=["HS256"])
        user = db.get(User, int(data["sub"]))
    except (jwt.PyJWTError, ValueError, KeyError):
        raise HTTPException(401, "Your session has ended. Please sign in again.")
    if not user or user.status != "active":
        raise HTTPException(401, "Your session has ended. Please sign in again.")
    return user


def require_roles(*roles: str):
    """Use as a dependency on routes that only some roles may call: Depends(require_roles('admin'))."""
    def check(user: User = Depends(current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(403, "You do not have permission to do this.")
        return user
    return check


def user_out(user: User) -> dict:
    """The user object the frontend stores: { id, name, role }."""
    return {"id": user.id, "name": user.name, "role": user.role}
