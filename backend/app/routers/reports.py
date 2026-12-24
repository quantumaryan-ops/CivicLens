from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, Query, Request, Response, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..db import get_db
from ..enums import Language, Role, Status
from ..errors import not_found
from ..models import AnalysisDraft, User
from ..schemas import ConfirmIn
from ..security import optional_user, require_citizen
from ..services import drafts as draft_service
from ..services import reports as svc
from ..services import uploads
from ..services.serializers import draft_out, report_detail, report_summary

router = APIRouter(prefix="/reports", tags=["reports"])


def _image_response(path, private: bool) -> FileResponse:
    return FileResponse(path, media_type="image/jpeg", headers={
        "Cache-Control": "private, max-age=600" if private else "public, max-age=3600",
        "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline"})


def _visible(report, viewer: User | None) -> bool:
    """Rejected reports are only visible to the citizen who filed them and to officers."""
    if report.status != Status.REJECTED.value:
        return True
    return bool(viewer and (viewer.role == Role.OFFICER or viewer.id == report.reporter_id))


# ── static paths first, so they are not captured by /{public_id} ──────────────
@router.post("/drafts", status_code=201)
async def create_draft(
    request: Request, image: UploadFile | None = File(default=None), note: str = Form(default=""),
    lat: float = Form(...), lng: float = Form(...), address_text: str = Form(default=""),
    location_tags: str = Form(default=""), locale: Language = Form(default=Language.EN),
    run_ai: bool = Form(default=True), user: User = Depends(require_citizen), db: Session = Depends(get_db),
):
    s, limiters = request.app.state.settings, request.app.state.limiters
    if run_ai:  # protect the AI quota
        limiters["drafts_minute"].check(str(user.id))
        limiters["drafts_day"].check(str(user.id))
    raw = await uploads.read_limited(image, s.max_upload_bytes) if image is not None and image.filename else None
    tags = draft_service.parse_tags(location_tags)
    draft, dup_status = await run_in_threadpool(
        draft_service.create_draft, db, s, request.app.state.ai, user, image_raw=raw, note=note, lat=lat, lng=lng,
        address_text=address_text, location_tags=tags, locale=locale.value, run_ai=run_ai)
    return draft_out(draft, draft_service.draft_duplicates_view(db, draft), dup_status)


@router.get("/drafts/{draft_id}/image")
def draft_image(draft_id: str, request: Request, user: User = Depends(require_citizen),
                db: Session = Depends(get_db)):
    draft = db.get(AnalysisDraft, draft_id)
    if draft is None or draft.user_id != user.id or not draft.image_path:
        raise not_found("Image")
    path = uploads.resolve_path(request.app.state.settings.upload_dir, draft.image_path)
    if path is None:
        raise not_found("Image")
    return _image_response(path, private=True)


@router.post("", status_code=201)
def confirm_report(payload: ConfirmIn, request: Request, response: Response,
                   user: User = Depends(require_citizen), db: Session = Depends(get_db)):
    outcome, report = svc.create_from_draft(db, request.app.state.settings, user, payload)
    if outcome == "supported":
        response.status_code = 200
    return {"result": outcome, "report": report_detail(report, user)}


@router.get("/mine")
def my_reports(user: User = Depends(require_citizen), db: Session = Depends(get_db)):
    return {"items": [report_summary(r, user) for r, _ in svc.mine(db, user)]}


@router.get("/public")
def public_reports(
    status: str | None = Query(default=None, description="comma separated statuses"),
    category: str | None = None, min_severity: int | None = Query(default=None, ge=1, le=5),
    q: str | None = Query(default=None, max_length=80), limit: int = Query(default=300, ge=1, le=500),
    viewer: User | None = Depends(optional_user), db: Session = Depends(get_db),
):
    statuses = [s.strip() for s in status.split(",")] if status else None
    rows = svc.public_list(db, statuses=statuses, category=category, min_severity=min_severity, q=q, limit=limit)
    return {"items": [report_summary(r, viewer) for r in rows], "total": len(rows)}


# ── per-report routes ─────────────────────────────────────────────────────────
@router.get("/{public_id}")
def get_report(public_id: str, viewer: User | None = Depends(optional_user), db: Session = Depends(get_db)):
    report = svc.get_by_public_id(db, public_id)
    if not _visible(report, viewer):
        raise not_found("Report")
    return report_detail(report, viewer)


@router.get("/{public_id}/image")
def report_image(public_id: str, request: Request, viewer: User | None = Depends(optional_user),
                 db: Session = Depends(get_db)):
    report = svc.get_by_public_id(db, public_id)
    if not report.image_path or not _visible(report, viewer):
        raise not_found("Image")
    path = uploads.resolve_path(request.app.state.settings.upload_dir, report.image_path)
    if path is None:
        raise not_found("Image")
    return _image_response(path, private=report.status == Status.REJECTED.value)


@router.post("/{public_id}/support")
def support(public_id: str, user: User = Depends(require_citizen), db: Session = Depends(get_db)):
    report = svc.support_report(db, svc.get_by_public_id(db, public_id), user)
    return report_detail(report, user)


@router.delete("/{public_id}/support")
def unsupport(public_id: str, user: User = Depends(require_citizen), db: Session = Depends(get_db)):
    report = svc.withdraw_support(db, svc.get_by_public_id(db, public_id), user)
    return report_detail(report, user)
