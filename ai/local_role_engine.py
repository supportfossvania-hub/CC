#!/usr/bin/env python3
"""Small, roleplay-only JSON-lines worker for optional local civic dialogue."""

import argparse
import json
import select
import sys
import time

MODEL_ID = "sbintuitions/sarashina2.2-0.5b"
MAX_PROMPT_CHARS = 3600
MAX_INPUT_TOKENS = 512
MAX_OUTPUT_TOKENS = 56
IDLE_UNLOAD_SECONDS = 75


def dependency_status():
    try:
        import torch  # noqa: F401
        import transformers  # noqa: F401
        return {"available": True, "model": MODEL_ID, "loaded": False}
    except ImportError as error:
        return {
            "available": False,
            "model": MODEL_ID,
            "reason": str(error),
            "setup": "python3 -m pip install -r ai/requirements-ai.txt",
        }


class RoleEngine:
    def __init__(self):
        self.model = None
        self.tokenizer = None
        self.device = None

    def load(self):
        if self.model is not None:
            return
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        self.device = "mps" if torch.backends.mps.is_available() else "cpu"
        dtype = torch.float16 if self.device == "mps" else torch.float32
        # Dialogue is an occasional, bounded action. One thread prevents a role
        # reply from competing with simulation and rendering work on CPU.
        if self.device == "cpu":
            torch.set_num_threads(1)
            torch.set_num_interop_threads(1)
        self.tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
        self.model = AutoModelForCausalLM.from_pretrained(
            MODEL_ID,
            torch_dtype=dtype,
            low_cpu_mem_usage=True,
        ).to(self.device)
        self.model.eval()

    def unload(self):
        if self.model is None:
            return
        import gc
        import torch

        self.model = None
        self.tokenizer = None
        if self.device == "mps":
            torch.mps.empty_cache()
        gc.collect()

    def generate(self, prompt, seed):
        import torch

        self.load()
        torch.manual_seed(int(seed) & 0x7FFFFFFF)
        inputs = self.tokenizer(prompt, return_tensors="pt", truncation=True, max_length=MAX_INPUT_TOKENS).to(self.device)
        with torch.inference_mode():
            output = self.model.generate(
                **inputs,
                max_new_tokens=MAX_OUTPUT_TOKENS,
                do_sample=True,
                temperature=0.68,
                top_p=0.86,
                repetition_penalty=1.12,
                pad_token_id=self.tokenizer.eos_token_id,
            )
        continuation = output[0][inputs["input_ids"].shape[1]:]
        return self.tokenizer.decode(continuation, skip_special_tokens=True).strip()


def run_worker():
    engine = RoleEngine()
    last_used = None
    while True:
        ready, _, _ = select.select([sys.stdin], [], [], 1)
        if not ready:
            if last_used is not None and time.monotonic() - last_used >= IDLE_UNLOAD_SECONDS:
                engine.unload()
                last_used = None
            continue
        line = sys.stdin.readline()
        if not line:
            break
        try:
            request = json.loads(line)
            if request.get("mode") != "civic_roleplay":
                raise ValueError("The local model accepts civic roleplay requests only.")
            text = engine.generate(str(request.get("prompt", ""))[:MAX_PROMPT_CHARS], request.get("seed", 1))
            last_used = time.monotonic()
            response = {"id": request.get("id"), "ok": True, "text": text, "model": MODEL_ID}
        except Exception as error:  # The Electron side falls back to deterministic dialogue.
            response = {"id": request.get("id") if "request" in locals() else None, "ok": False, "error": str(error), "model": MODEL_ID}
        print(json.dumps(response, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--status", action="store_true")
    arguments = parser.parse_args()
    if arguments.status:
        print(json.dumps(dependency_status()))
    else:
        run_worker()
