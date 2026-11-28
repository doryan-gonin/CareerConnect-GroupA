"""Operator smoke test: request a synthetic completion without printing credentials."""

import json

import httpx

from backend.config import AI_API_BASE_URL, AI_API_KEY, AI_MOCK_MODE, AI_MODEL


def main() -> None:
    if AI_MOCK_MODE or not (AI_API_BASE_URL and AI_API_KEY and AI_MODEL):
        raise SystemExit("Live AI is not configured.")

    try:
        response = httpx.post(
            f"{AI_API_BASE_URL.rstrip('/')}/chat/completions",
            headers={"Authorization": f"Bearer {AI_API_KEY}"},
            json={
                "model": AI_MODEL,
                "messages": [
                    {"role": "user", "content": 'Return JSON with exactly one field: "ok": true.'}
                ],
                "response_format": {"type": "json_object"},
                "max_tokens": 128,
            },
            # Job suggestions use a 20-second timeout in the application.
            timeout=20.0,
        )
        response.raise_for_status()
        content = response.json()["choices"][0]["message"]["content"]
        result = json.loads(content)
        if not isinstance(result, dict) or set(result) != {"ok"} or result["ok"] is not True:
            raise SystemExit("AI gateway returned unexpected completion content.")
    except httpx.HTTPStatusError as error:
        raise SystemExit(f"AI gateway returned HTTP {error.response.status_code}.") from None
    except (httpx.RequestError, ValueError, KeyError, IndexError, TypeError) as error:
        raise SystemExit(f"AI gateway smoke test failed: {type(error).__name__}.") from None

    print(f"Live AI completion passed ({AI_MODEL}).")


if __name__ == "__main__":
    main()
