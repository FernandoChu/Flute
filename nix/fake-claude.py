"""Stands in for Claude Code in the test: answers in its stream-json format."""

import json
import os
import sys
import time


def say(message):
    print(json.dumps({"session_id": "test", "uuid": "test", **message}), flush=True)


for line in sys.stdin:
    message = json.loads(line)
    if message["type"] == "control_request":
        response = {
            "subtype": "success",
            "request_id": message["request_id"],
            "response": {"commands": [], "models": [], "account": {}},
        }
        say({"type": "control_response", "response": response})
    elif message["type"] == "user":
        token = os.environ.get("CLAUDE_CODE_OAUTH_TOKEN")
        secrets = [name for name in os.environ if name.startswith(("ENCRYPTION", "ANTHROPIC"))]
        # Fails when it isn't started as Claude has to be
        ok = token in ("test-token", "other-token") and not secrets and os.access(os.getcwd(), os.W_OK)
        answer = f"Hoi uit de {token[:-6]}!" if ok else f"wrong environment: {secrets}"
        for word in answer.split(" "):
            delta = {"type": "text_delta", "text": word + " "}
            event = {"type": "content_block_delta", "index": 0, "delta": delta}
            say({"type": "stream_event", "event": event, "parent_tool_use_id": None})
        # The test looks at what has arrived before it's finished
        while "wait" in line and not os.path.exists("continue"):
            time.sleep(0.1)
        say({"type": "result", "subtype": "success", "is_error": False, "result": answer})
