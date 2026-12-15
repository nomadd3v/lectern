#!/usr/bin/env python3
"""PostgREST smoke test for the tenancy migration (run against the THROWAWAY local stack only).

Checks the things a pure-SQL test cannot: that embeds stay unambiguous after the composite
FKs, that `upsert` on managed_pages resolves on (tenant_id, slug), and that the
`x-tenant-slug` header reaches request_tenant_id() for anon callers.
Usage: postgrest-smoke.py <postgrest-base-url> <jwt-secret> <student-uuid> <admin-uuid>
"""
import base64, hashlib, hmac, json, sys, urllib.request

base, secret, student, admin = sys.argv[1:5]


def b64(b):
    return base64.urlsafe_b64encode(b).rstrip(b"=")


def jwt(sub):
    h = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    p = b64(json.dumps({"sub": sub, "role": "authenticated", "aud": "authenticated"}).encode())
    sig = b64(hmac.new(secret.encode(), h + b"." + p, hashlib.sha256).digest())
    return (h + b"." + p + b"." + sig).decode()


def call(method, path, token=None, body=None, headers=None):
    h = {"Accept-Profile": "lectern", "Content-Profile": "lectern", "Content-Type": "application/json"}
    if token:
        h["Authorization"] = "Bearer " + token
    h.update(headers or {})
    req = urllib.request.Request(base + path, method=method, headers=h, data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req) as r:
            txt = r.read().decode()
            return r.status, json.loads(txt) if txt else None
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


def expect(cond, label):
    print(("PASS " if cond else "FAIL ") + label)
    if not cond:
        sys.exit(1)


# embeds (the thing parallel FKs would have broken)
st, rows = call("GET", "/enrollments?select=id,courses(title),profiles!enrollments_student_id_fkey(full_name)", jwt(student))
expect(st == 200 and rows and rows[0]["courses"]["title"], "embed enrollments->courses + FK-hinted profiles: %s %s" % (st, rows))
st, rows = call("GET", "/courses?select=title,cohorts(name),profiles!courses_instructor_id_fkey(full_name)", jwt(admin))
expect(st == 200 and rows, "embed with FK-name hint still works: %s" % st)
# upsert on the new composite PK, tenant from the caller's profile
page = {"slug": "smoke", "content": {"a": "1"}}
st, _ = call("POST", "/managed_pages?on_conflict=tenant_id,slug", jwt(admin), {**page, "tenant_id": "a1d1c0de-0000-4000-8000-000000000001"},
             {"Prefer": "resolution=merge-duplicates,return=minimal"})
expect(st in (200, 201, 204), "upsert managed_pages (explicit onConflict): %s" % st)
st, _ = call("POST", "/managed_pages?on_conflict=tenant_id,slug", jwt(admin), {**page, "tenant_id": "a1d1c0de-0000-4000-8000-000000000001", "content": {"a": "2"}},
             {"Prefer": "resolution=merge-duplicates,return=minimal"})
st2, rows = call("GET", "/managed_pages?slug=eq.smoke&select=content", jwt(admin))
expect(st2 == 200 and len(rows) == 1 and rows[0]["content"] == {"a": "2"}, "second upsert updated in place")
# plain upsert (no on_conflict, no tenant_id), like the pre-039 app: PK arbitration + column default
st, _ = call("POST", "/managed_pages", jwt(admin), {"slug": "smoke", "content": {"a": "3"}}, {"Prefer": "resolution=merge-duplicates,return=minimal"})
st2, rows = call("GET", "/managed_pages?slug=eq.smoke&select=content", jwt(admin))
expect(st in (200, 201, 204) and len(rows) == 1 and rows[0]["content"] == {"a": "3"}, "legacy-style upsert still lands on the same row: %s" % st)
# anon + tenant header
st, rows = call("GET", "/managed_pages?select=slug,tenant_id", None, headers={"x-tenant-slug": "main"})
expect(st == 200 and len(rows) >= 1, "anon + x-tenant-slug=main reads main pages")
st, rows = call("GET", "/managed_pages?select=slug", None)
expect(st == 200 and rows == [], "anon without header reads nothing")
st, rows = call("GET", "/managed_pages?select=slug", None, headers={"x-tenant-slug": "nosuch"})
expect(st == 200 and rows == [], "anon with unknown tenant reads nothing")
st, rows = call("POST", "/rpc/resolve_tenant", None, {"p_key": "lms.example.edu"})
expect(st == 200 and rows and rows[0]["slug"] == "main", "resolve_tenant RPC over HTTP as anon")
print("POSTGREST SMOKE: ALL PASSED")
