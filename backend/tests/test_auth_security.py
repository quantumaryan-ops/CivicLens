import pytest
from fastapi.testclient import TestClient

from app.ai.base import AIConfigError
from app.config import Settings
from app.main import create_app
from tests.conftest import PASSWORD, make_officer, make_settings, register, submit_report


def test_register_login_me(client):
    r = client.post("/api/auth/register", json={"email": "A@Example.com", "full_name": "Asha P", "password": PASSWORD,
                                                 "preferred_language": "mr"})
    assert r.status_code == 201
    body = r.json()
    assert body["user"]["role"] == "citizen" and body["user"]["email"] == "a@example.com"
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.json()["preferred_language"] == "mr"
    login = client.post("/api/auth/login", json={"email": "a@example.com", "password": PASSWORD})
    assert login.status_code == 200 and "access_token" in login.json()
    assert login.json()["token_type"] == "bearer"


def test_login_only_accepts_post_and_invalid_credentials_are_unauthorized(client):
    wrong_method = client.get("/api/auth/login")
    assert wrong_method.status_code == 405
    invalid = client.post("/api/auth/login", json={"email": "missing@example.com", "password": "Wrong-pass1"})
    assert invalid.status_code == 401
    assert invalid.json()["error"]["code"] == "invalid_credentials"


def test_register_validation(client):
    register(client, "dup@example.com")
    assert client.post("/api/auth/register", json={"email": "dup@example.com", "full_name": "X Y", "password": PASSWORD}).status_code == 409
    weak = client.post("/api/auth/register", json={"email": "w@example.com", "full_name": "Weak One", "password": "password"})
    assert weak.status_code == 422 and weak.json()["error"]["code"] == "weak_password"
    assert client.post("/api/auth/register", json={"email": "not-an-email", "full_name": "Bad Mail", "password": PASSWORD}).status_code == 422


def test_role_cannot_be_chosen_at_registration(client):
    r = client.post("/api/auth/register", json={"email": "evil@example.com", "full_name": "Evil One", "password": PASSWORD, "role": "officer"})
    assert r.status_code == 422  # unknown field rejected


def test_wrong_password_and_unknown_user_look_identical(client):
    register(client, "real@example.com")
    a = client.post("/api/auth/login", json={"email": "real@example.com", "password": "Wrong-pass1"})
    b = client.post("/api/auth/login", json={"email": "ghost@example.com", "password": "Wrong-pass1"})
    assert a.status_code == b.status_code == 401
    assert a.json() == b.json()


def test_login_is_throttled(client):
    codes = [client.post("/api/auth/login", json={"email": "x@example.com", "password": "nope"}).status_code for _ in range(12)]
    assert 429 in codes and codes[0] == 401


def test_rbac(app, client):
    cit = register(client)
    off = make_officer(app, client)
    assert client.get("/api/officer/queue").status_code == 401
    assert client.get("/api/officer/queue", headers=cit).status_code == 403
    assert client.get("/api/officer/queue", headers=off).status_code == 200
    # officers do not file citizen reports
    r = client.post("/api/reports/drafts", data={"note": "x", "lat": "19", "lng": "72"}, headers=off)
    assert r.status_code == 403


def test_bad_and_tampered_tokens(client):
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer garbage"}).status_code == 401
    h = register(client)
    token = h["Authorization"].split()[1]
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token[:-3]}abc"}).status_code == 401


def test_deactivated_user_loses_access_immediately(app, client):
    h = register(client, "gone@example.com")
    from sqlalchemy import select
    from app.models import User
    with app.state.session_factory() as db:
        u = db.scalar(select(User).where(User.email == "gone@example.com"))
        u.is_active = False
        db.commit()
    assert client.get("/api/auth/me", headers=h).status_code == 401


def test_security_headers_and_error_envelope(client):
    r = client.get("/api/health")
    assert r.headers["x-content-type-options"] == "nosniff" and r.headers["x-frame-options"] == "DENY"
    assert r.headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"
    assert "content-security-policy" not in client.get("/redoc").headers
    nf = client.get("/api/reports/CL-2026-99999")
    assert nf.status_code == 404 and nf.json()["error"]["code"] == "not_found"
    bad = client.post("/api/auth/login", json={})
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "validation_error"


def test_cors_only_allows_configured_origins(client):
    ok = client.options("/api/meta", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET"})
    bad = client.options("/api/meta", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"})
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:5173"
    assert "access-control-allow-origin" not in bad.headers


def test_pages_origin_can_preflight_login(client):
    response = client.options("/api/auth/login", headers={
        "Origin": "https://quantumaryan-ops.github.io",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
    })
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "https://quantumaryan-ops.github.io"
    assert "POST" in response.headers["access-control-allow-methods"]


def test_live_mode_without_key_refuses_to_start(tmp_path):
    with pytest.raises(AIConfigError):
        create_app(make_settings(tmp_path, ai_mode="live", gemini_api_key=""))


def test_production_requires_strong_secret(tmp_path):
    with pytest.raises(ValueError):
        make_settings(tmp_path, app_env="production", secret_key="short")


def test_api_key_never_exposed(tmp_path):
    s = make_settings(tmp_path, ai_mode="live", gemini_api_key="FAKE-test-key-never-real-0000")
    app = create_app(s)  # builds a real GeminiProvider object but makes no network call
    with TestClient(app) as c:
        text = c.get("/api/meta").text
        assert "FAKE-test-key" not in text and "never-real" not in text
        assert c.get("/api/meta").json()["ai"]["mode"] == "live"
    assert "FAKE-test-key" not in repr(s)


def test_ai_endpoints_are_throttled(app, client):
    h = register(client)
    codes = []
    for _ in range(9):
        r = client.post("/api/reports/drafts", data={"note": "pothole on road", "lat": "19.07", "lng": "72.87"}, headers=h)
        codes.append(r.status_code)
    assert 429 in codes
