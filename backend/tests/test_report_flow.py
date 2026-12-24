import io
from datetime import timedelta

import pytest
from PIL import Image
from sqlalchemy import select

from app.ai.base import AIProviderError
from app.ai.mock_provider import MockProvider
from app.main import create_app
from app.models import AnalysisDraft, Report, utcnow
from fastapi.testclient import TestClient
from tests.conftest import CENTER, PASSWORD, make_jpeg, make_officer, make_settings, register, submit_report


def draft(client, h, **kw):
    data = {"note": kw.pop("note", "Deep pothole near the market junction"), "lat": str(kw.pop("lat", CENTER[0])),
            "lng": str(kw.pop("lng", CENTER[1])), "address_text": kw.pop("address", "Market Road"),
            "location_tags": kw.pop("tags", ""), "locale": kw.pop("locale", "en"), "run_ai": kw.pop("run_ai", "true")}
    files = {"image": ("p.jpg", make_jpeg(), "image/jpeg")} if kw.pop("image", True) else None
    return client.post("/api/reports/drafts", data=data, files=files, headers=h)


def test_full_citizen_journey(client):
    h = register(client, "asha@example.com", "Asha Patil")
    d = draft(client, h, tags="school,main_road")
    assert d.status_code == 201
    body = d.json()
    assert body["analysis"]["category"] == "pothole" and body["ai"]["provenance"] == "mock_ai"
    assert body["duplicate_check"] == "done" and body["duplicates"] == []
    assert client.get(f"/api/reports/drafts/{body['id']}/image", headers=h).headers["content-type"] == "image/jpeg"

    r = client.post("/api/reports", json={"draft_id": body["id"]}, headers=h)
    assert r.status_code == 201
    rep = r.json()["report"]
    assert rep["public_id"].startswith("CL-") and rep["status"] == "submitted" and rep["department"] == "roads"
    assert rep["category_source"] == "ai" and rep["analysis"]["provenance"] == "mock_ai"
    assert rep["priority"]["rule_based"] is True and len(rep["priority"]["components"]) == 4
    assert rep["note_original"].startswith("Deep pothole") and rep["complaint_letter"]["subject"]
    assert [e["type"] for e in rep["timeline"]] == ["created"]

    # the draft is consumed
    assert client.post("/api/reports", json={"draft_id": body["id"]}, headers=h).status_code == 404

    mine = client.get("/api/reports/mine", headers=h).json()["items"]
    assert [m["public_id"] for m in mine] == [rep["public_id"]] and mine[0]["my_role"] == "reporter"


def test_public_view_hides_private_fields_but_shows_ai_reasoning(client):
    h = register(client)
    rep = submit_report(client, h)
    pub = client.get(f"/api/reports/{rep['public_id']}").json()
    assert "note_original" not in pub and "complaint_letter" not in pub and "reporter_name" not in pub
    assert pub["analysis"]["category_reasoning_en"] and pub["analysis"]["provenance"] == "mock_ai"
    assert pub["can_support"] is False  # anonymous visitors cannot support
    lst = client.get("/api/reports/public").json()
    assert lst["total"] == 1 and "reporter_name" not in lst["items"][0]


def test_stored_image_has_no_exif_and_is_public(client):
    h = register(client)
    data = {"note": "pothole", "lat": str(CENTER[0]), "lng": str(CENTER[1])}
    d = client.post("/api/reports/drafts", data=data, files={"image": ("p.jpg", make_jpeg(exif=True), "image/jpeg")}, headers=h).json()
    rep = client.post("/api/reports", json={"draft_id": d["id"]}, headers=h).json()["report"]
    img = client.get(f"/api/reports/{rep['public_id']}/image")
    assert img.status_code == 200 and img.headers["x-content-type-options"] == "nosniff"
    assert img.headers["cache-control"] == "public, max-age=3600"
    assert len(Image.open(io.BytesIO(img.content)).getexif()) == 0
    assert client.get("/api/reports/CL-2026-00099/image").status_code == 404


def test_input_validation(client):
    h = register(client)
    assert client.post("/api/reports/drafts", data={"lat": "19", "lng": "72"}, headers=h).json()["error"]["code"] == "missing_input"
    assert draft(client, h, tags="school,volcano").status_code == 422
    assert draft(client, h, lat=123).status_code == 422
    assert draft(client, h, note="x" * 1001).status_code == 422
    assert client.post("/api/reports/drafts", data={"note": "pothole", "lat": "abc", "lng": "72"}, headers=h).status_code == 422
    assert client.post("/api/reports/drafts", data={"note": "pothole", "lat": "19", "lng": "72"}).status_code == 401


def test_draft_belongs_to_its_owner(client):
    a, b = register(client, "a@example.com"), register(client, "b@example.com")
    d = draft(client, a).json()
    assert client.post("/api/reports", json={"draft_id": d["id"]}, headers=b).status_code == 404
    assert client.get(f"/api/reports/drafts/{d['id']}/image", headers=b).status_code == 404


def test_expired_draft_is_rejected(app, client):
    h = register(client)
    d = draft(client, h).json()
    with app.state.session_factory() as db:
        row = db.get(AnalysisDraft, d["id"])
        row.expires_at = utcnow() - timedelta(minutes=1)
        db.commit()
    r = client.post("/api/reports", json={"draft_id": d["id"]}, headers=h)
    assert r.status_code == 410 and r.json()["error"]["code"] == "draft_expired"


def test_without_ai_a_category_is_required_and_provenance_is_none(client):
    h = register(client)
    d = draft(client, h, run_ai="false").json()
    assert d["analysis"] is None and d["ai"]["provenance"] == "none" and d["duplicate_check"] == "skipped_ai_off"
    r = client.post("/api/reports", json={"draft_id": d["id"]}, headers=h)
    assert r.status_code == 422 and r.json()["error"]["code"] == "category_required"
    ok = client.post("/api/reports", json={"draft_id": d["id"], "category": "garbage_overflow"}, headers=h).json()["report"]
    assert ok["analysis"] is None and ok["ai"]["provenance"] == "none"
    assert ok["severity_source"] == "default" and ok["department"] == "waste"


def test_citizen_can_override_ai_category_and_it_is_recorded(client):
    h = register(client)
    rep = submit_report(client, h, category="damaged_infrastructure")
    assert rep["category"] == "damaged_infrastructure" and rep["category_source"] == "citizen"
    assert rep["analysis"]["ai_category"] == "pothole" and rep["analysis"]["category_overridden"] is True
    assert any(e["type"] == "category_changed" for e in rep["timeline"])


class StubProvider(MockProvider):
    def __init__(self, s, civic=True, fail=False):
        super().__init__(s)
        self.civic, self.fail = civic, fail

    def analyze_report(self, **kw):
        if self.fail:
            raise AIProviderError("rate_limited", "The AI service is busy.", retryable=True)
        r = super().analyze_report(**kw)
        r.data.is_civic_issue = self.civic
        r.data.rejection_reason = "" if self.civic else "The photo shows a selfie, not a civic issue."
        return r


def test_non_civic_photo_needs_explicit_confirmation(tmp_path):
    s = make_settings(tmp_path)
    with TestClient(create_app(s, StubProvider(s, civic=False))) as c:
        h = register(c)
        d = draft(c, h).json()
        assert d["analysis"]["is_civic_issue"] is False and d["duplicate_check"] == "not_applicable"
        r = c.post("/api/reports", json={"draft_id": d["id"]}, headers=h)
        assert r.status_code == 422 and r.json()["error"]["code"] == "not_a_civic_issue" and "selfie" in r.json()["error"]["message"]
        ok = c.post("/api/reports", json={"draft_id": d["id"], "confirm_not_civic": True}, headers=h)
        assert ok.status_code == 201 and ok.json()["report"]["analysis"]["is_civic_issue"] is False


def test_ai_outage_returns_503_cleans_up_and_allows_manual_path(tmp_path):
    s = make_settings(tmp_path)
    with TestClient(create_app(s, StubProvider(s, fail=True))) as c:
        h = register(c)
        r = draft(c, h)
        assert r.status_code == 503
        err = r.json()["error"]
        assert err["code"] == "ai_unavailable" and err["details"]["can_continue_without_ai"] is True
        assert not list((s.upload_dir / "drafts").glob("*.jpg"))  # no orphaned photo
        manual = draft(c, h, run_ai="false")
        assert manual.status_code == 201 and manual.json()["ai"]["provenance"] == "none"


# ───────────────────────── supporting & duplicates ─────────────────────────
def test_support_and_withdraw(client):
    a, b = register(client, "a@example.com"), register(client, "b@example.com")
    rep = submit_report(client, a)
    pid = rep["public_id"]
    assert client.post(f"/api/reports/{pid}/support", headers=a).status_code == 409  # own report
    assert client.get(f"/api/reports/{pid}", headers=b).json()["can_support"] is True
    r = client.post(f"/api/reports/{pid}/support", headers=b)
    assert r.status_code == 200 and r.json()["supporters"] == 2 and r.json()["my_role"] == "supporter"
    assert client.post(f"/api/reports/{pid}/support", headers=b).status_code == 409
    assert pid in [m["public_id"] for m in client.get("/api/reports/mine", headers=b).json()["items"]]
    before = r.json()["priority"]["score"]
    after = client.delete(f"/api/reports/{pid}/support", headers=b).json()
    assert after["supporters"] == 1 and after["priority"]["score"] < before
    assert client.delete(f"/api/reports/{pid}/support", headers=b).status_code == 409


def test_duplicate_is_suggested_and_supporting_instead_of_creating(client):
    a, b = register(client, "a@example.com"), register(client, "b@example.com")
    first = submit_report(client, a, note="Deep pothole near the market junction, very dangerous for bikes")
    d = draft(client, b, note="Deep pothole near the market junction, dangerous for bikes", lat=CENTER[0] + 0.0003).json()
    assert d["duplicates"] and d["duplicates"][0]["public_id"] == first["public_id"]
    dup = d["duplicates"][0]
    assert dup["verdict"] == "likely_duplicate" and 0 < dup["distance_m"] < 100 and dup["similarity"] >= 0.8
    assert dup["report"]["category"] == "pothole" and "note_original" not in dup["report"]

    r = client.post("/api/reports", json={"draft_id": d["id"], "decision": "support_existing",
                                          "existing_public_id": first["public_id"]}, headers=b)
    assert r.status_code == 200 and r.json()["result"] == "supported" and r.json()["report"]["supporters"] == 2
    assert client.get("/api/reports/public").json()["total"] == 1  # nothing new was created
    assert not list(client.app.state.settings.upload_dir.joinpath("drafts").glob("*.jpg"))


def test_user_may_insist_it_is_different(client):
    a, b = register(client, "a@example.com"), register(client, "b@example.com")
    submit_report(client, a)
    d = draft(client, b, note="Deep pothole near the market junction, dangerous for bikes").json()
    assert d["duplicates"]
    r = client.post("/api/reports", json={"draft_id": d["id"], "decision": "create"}, headers=b)
    assert r.status_code == 201 and client.get("/api/reports/public").json()["total"] == 2


def test_duplicate_rules_distance_category_status_and_model(app, client):
    a, b = register(client, "a@example.com"), register(client, "b@example.com")
    first = submit_report(client, a)
    far = draft(client, b, lat=CENTER[0] + 0.01).json()                       # ~1 km away
    other = draft(client, b, note="Garbage overflowing from bins near the market junction").json()  # other category
    assert far["duplicates"] == [] and other["duplicates"] == []
    with app.state.session_factory() as db:
        rep = db.scalar(select(Report).where(Report.public_id == first["public_id"]))
        rep.embedding_model = "some-other-model"
        db.commit()
    assert draft(client, b, lat=CENTER[0] + 0.0002).json()["duplicates"] == []  # vectors from another model never compared
    with app.state.session_factory() as db:
        rep = db.scalar(select(Report).where(Report.public_id == first["public_id"]))
        rep.embedding_model = "mock-keyword-rules-v1-768d"
        rep.status = "resolved"
        db.commit()
    assert draft(client, b, lat=CENTER[0] + 0.0002).json()["duplicates"] == []  # resolved reports are not duplicates


def test_cannot_support_closed_or_missing_report(app, client):
    a, b = register(client, "a@example.com"), register(client, "b@example.com")
    rep = submit_report(client, a)
    with app.state.session_factory() as db:
        r = db.scalar(select(Report).where(Report.public_id == rep["public_id"]))
        r.status = "resolved"
        db.commit()
    assert client.post(f"/api/reports/{rep['public_id']}/support", headers=b).status_code == 409
    assert client.post("/api/reports/CL-2026-77777/support", headers=b).status_code == 404


def test_rejected_reports_are_hidden_from_the_public(app, client):
    a = register(client, "a@example.com")
    off = make_officer(app, client)
    rep = submit_report(client, a)
    pid = rep["public_id"]
    assert client.post(f"/api/officer/reports/{pid}/status", json={"status": "rejected", "note": "Not a civic matter."}, headers=off).status_code == 200
    assert client.get(f"/api/reports/{pid}").status_code == 404
    assert client.get(f"/api/reports/{pid}/image").status_code == 404
    assert client.get(f"/api/reports/{pid}", headers=a).status_code == 200  # the reporter can still see why
    own_image = client.get(f"/api/reports/{pid}/image", headers=a)
    officer_image = client.get(f"/api/reports/{pid}/image", headers=off)
    assert own_image.status_code == officer_image.status_code == 200
    assert own_image.headers["cache-control"] == officer_image.headers["cache-control"] == "private, max-age=600"
    assert client.get("/api/reports/public").json()["total"] == 0
