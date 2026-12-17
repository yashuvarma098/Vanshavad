
import json
import urllib.request
import urllib.error
import getpass

BASE_URL = "http://127.0.0.1:8000"


def api_request(path, method="GET", payload=None, token=None):
    data = None if payload is None else json.dumps(payload).encode()

    headers = {"Accept": "application/json"}

    if data is not None:
        headers["Content-Type"] = "application/json"

    if token:
        headers["Authorization"] = f"Bearer {token}"

    req = urllib.request.Request(
        BASE_URL + path,
        data=data,
        headers=headers,
        method=method
    )

    try:
        with urllib.request.urlopen(req, timeout=10) as response:
            body = response.read().decode()
            return response.status, json.loads(body) if body else {}

    except urllib.error.HTTPError as error:
        body = error.read().decode()
        try:
            return error.code, json.loads(body)
        except Exception:
            return error.code, body


def main():
    print("\n===== VANSHAVAD BACKEND TEST =====")

    status, _ = api_request("/")
    print(f"[{'PASS' if status == 200 else 'FAIL'}] Backend: HTTP {status}")

    status, spec = api_request("/openapi.json")

    if status != 200:
        print("[FAIL] Could not read API documentation.")
        return

    login_path = None
    schemas = spec.get("components", {}).get("schemas", {})

    for path, methods in spec.get("paths", {}).items():
        post = methods.get("post")

        if not post or "login" not in path.lower():
            continue

        schema_ref = (
            post.get("requestBody", {})
            .get("content", {})
            .get("application/json", {})
            .get("schema", {})
            .get("$ref", "")
        )

        schema_name = schema_ref.rsplit("/", 1)[-1]
        fields = schemas.get(schema_name, {}).get("properties", {})

        if {"mobile", "password"}.issubset(fields):
            login_path = path
            break

    if not login_path:
        print("[BLOCKED] Could not identify password login endpoint.")
        print("No family records were changed.")
        return

    print(f"[INFO] Login endpoint: {login_path}")

    mobile = input("Registered mobile number: ").strip()
    password = getpass.getpass("Password: ")

    status, result = api_request(
        login_path,
        "POST",
        {"mobile": mobile, "password": password}
    )

    token = result.get("access_token") if isinstance(result, dict) else None

    if status != 200 or not token:
        print(f"[FAIL] Login failed: HTTP {status}")
        print(result)
        return

    print("[PASS] Login successful.")

    status, _ = api_request("/api/members?page=1&limit=20")

    print(
        f"[{'PASS' if status in (401, 403) else 'CHECK'}] "
        f"Authentication protection: HTTP {status}"
    )

    status, result = api_request(
        "/api/members?page=1&limit=20",
        token=token
    )

    if status == 200:
        print("[PASS] Members API working.")
        print("Total members:", result.get("total"))
        print("Members returned:", len(result.get("members", [])))
        print("Page:", result.get("page"))
    else:
        print(f"[FAIL] Members API: HTTP {status}")
        print(result)

    print("\n===== TEST COMPLETED =====")
    print("No family records were added, edited, or deleted.")


if __name__ == "__main__":
    main()
