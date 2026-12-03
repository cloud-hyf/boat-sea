#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
读取 game-ui-prompts.md 中的提示词，调用本地 ComfyUI 批量出图到 images/。

用法:
    python scripts/gen_assets.py --dry-run
    python scripts/gen_assets.py
    python scripts/gen_assets.py --only icon_ --limit 2 --overwrite
    python scripts/gen_assets.py --steps 30 --seed 1234

默认连接 http://127.0.0.1:8188，使用 Qwen-Image 2.1 工作流。
只依赖 Python 标准库。
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass
from typing import Any

# ---------------------------------------------------------------- 常量

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_MD = os.path.join(ROOT, "game-ui-prompts.md")
DEFAULT_OUT = os.path.join(ROOT, "images")
DEFAULT_HOST = "http://127.0.0.1:8188"

NEGATIVE = (
    "照片写实质感, 3D 渲染, 文字, 水印, logo, 杂乱背景, 多余人物, "
    "阴暗恐怖, 畸形, 模糊, 低清晰度"
)

# 工作流里的模型文件
UNET = "qwen_image_2.1_int8_convrot.safetensors"
CLIP = "qwen3vl_8b_int8_convrot.safetensors"
VAE = "qwen_image_2.1_vae_bf16.safetensors"

# 节点 id（API 格式里可自定义，这里沿用工作流编号便于对照）
N_UNET = "470"
N_CLIP = "472"
N_VAE = "473"
N_ENCODE = "471"
N_LATENT = "474"
N_KSAMPLER = "476"
N_VDECODE = "475"
N_SCALE = "488"
N_SAVE = "487"

# 代码块提示词 -> 文件名
CODE_SLUGS = {
    "1": "main_visual",
    "2.1": "bg_map",
    "2.2": "bg_port",
    "2.3": "bg_battle",
    "2.4": "bg_dungeon",
    "4.1": "goods_porcelain",
    "4.2": "goods_fresh_fish",
    "4.3": "goods_spice",
    "4.4": "goods_silk",
    "4.5": "goods_tea",
    "4.6": "goods_spirit",
    "4.7": "goods_gem",
    "5.1": "char_gunner",
    "5.2": "char_boarder",
    "5.3": "char_rigger",
    "5.4": "captain_yixia",
    "5.5": "npc_merchant",
    "5.6": "npc_pirate",
    "6.1": "ship_merchant",
    "6.2": "ship_pirate",
    "6.3": "ship_ghost",
    "9.1": "ui_button",
    "9.2": "ui_panel",
    "9.3": "ui_port_marker",
    "9.4": "ui_dungeon_marker",
    "11.1": "sea_tile",
    "11.2": "ship_topdown",
    "11.3": "sea_wave",
}

# 表格提示词 -> 文件名（按表格行顺序）
TABLE_SLUGS = {
    "3": [
        "icon_gold",
        "icon_water_food",
        "icon_reputation",
        "icon_captain",
        "icon_cargo",
        "icon_durability",
        "icon_morale",
    ],
    "7": ["weapon_main_cannon", "weapon_armor", "weapon_figurehead", "weapon_sails"],
    "8": ["tactic_cannon", "tactic_board", "tactic_turn"],
}


@dataclass
class Asset:
    slug: str
    prompt: str
    section: str
    gen_w: int
    gen_h: int
    out_w: int
    out_h: int


# ---------------------------------------------------------------- 解析 md


def _sizes(section: str) -> tuple[int, int, int, int]:
    """返回 (生成宽, 生成高, 输出宽, 输出高)。生成尺寸控制在约 1MP，再缩放到目标尺寸。"""
    if section == "1":
        return 1024, 1024, 1024, 1024
    if section.startswith("2."):
        return 864, 1536, 1080, 1920
    if section == "9.1":
        return 1152, 384, 768, 256
    if section == "9.2":
        return 1024, 768, 1024, 768
    if section.startswith("5."):
        return 768, 1024, 768, 1024
    if section.startswith("6."):
        return 1152, 648, 1280, 720
    if section == "11.2":
        return 1024, 1024, 512, 512
    if section.startswith("11."):
        return 1024, 1024, 1024, 1024
    # 3 / 4 / 7 / 8 / 9.3 / 9.4：方形图标
    return 1024, 1024, 512, 512


def _clean(text: str) -> str:
    text = text.strip().strip("`").strip()
    return re.sub(r"\s+", " ", text)


def parse_markdown(path: str) -> list[Asset]:
    with open(path, "r", encoding="utf-8-sig") as fh:
        lines = fh.readlines()

    assets: list[Asset] = []
    section = ""
    icon_prefix = ""
    table_count: dict[str, int] = {}
    i = 0

    while i < len(lines):
        line = lines[i]
        stripped = line.strip()

        if stripped.startswith("## "):
            m = re.match(r"##\s+(\d+)", stripped)
            section = m.group(1) if m else ""
            i += 1
            continue

        if stripped.startswith("### "):
            m = re.match(r"###\s+(\d+\.\d+)", stripped)
            section = m.group(1) if m else section
            i += 1
            continue

        # 第 3 节图标统一前缀
        m = re.search(r"统一前缀可加：\s*`([^`]+)`", stripped)
        if m:
            icon_prefix = m.group(1).strip()
            i += 1
            continue

        # 代码块
        if stripped.startswith("```"):
            i += 1
            body: list[str] = []
            while i < len(lines) and not lines[i].strip().startswith("```"):
                body.append(lines[i].strip())
                i += 1
            i += 1  # 跳过结尾 ```

            slug = CODE_SLUGS.get(section)
            prompt = _clean(" ".join(body))
            if slug and prompt:
                gw, gh, ow, oh = _sizes(section)
                assets.append(Asset(slug, prompt, section, gw, gh, ow, oh))
            continue

        # 表格
        if section in TABLE_SLUGS and stripped.startswith("|"):
            if set(stripped) <= set("|-: "):
                i += 1
                continue
            cells = [c.strip() for c in stripped.strip("|").split("|")]
            if len(cells) >= 2:
                prompt = _clean(cells[1])
                if prompt and "提示词" not in cells[1]:
                    idx = table_count.get(section, 0)
                    slugs = TABLE_SLUGS[section]
                    slug = slugs[idx] if idx < len(slugs) else f"sec{section}_row{idx + 1}"
                    table_count[section] = idx + 1
                    if section == "3" and icon_prefix:
                        prompt = f"{icon_prefix}，{prompt}"
                    gw, gh, ow, oh = _sizes(section)
                    assets.append(Asset(slug, prompt, section, gw, gh, ow, oh))
            i += 1
            continue

        i += 1

    return assets


# ---------------------------------------------------------------- ComfyUI


class ComfyError(RuntimeError):
    pass


def make_opener() -> urllib.request.OpenerDirector:
    # 禁用代理，避免本机代理拦截 127.0.0.1
    return urllib.request.build_opener(urllib.request.ProxyHandler({}))


class ComfyClient:
    def __init__(self, host: str, timeout: float = 60.0):
        self.host = host.rstrip("/")
        self.timeout = timeout
        self.opener = make_opener()
        self.client_id = str(uuid.uuid4())

    def _open(self, path: str, data: bytes | None = None, timeout: float | None = None):
        req = urllib.request.Request(
            self.host + path,
            data=data,
            headers={
                "Content-Type": "application/json",
                "User-Agent": "boat-sea-asset-gen/1.0",
            },
        )
        return self.opener.open(req, timeout=timeout or self.timeout)

    def get_json(self, path: str, timeout: float | None = None) -> Any:
        with self._open(path, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def get_bytes(self, path: str, timeout: float | None = None) -> bytes:
        with self._open(path, timeout=timeout) as resp:
            return resp.read()

    def preflight(self) -> None:
        try:
            stats = self.get_json("/system_stats", timeout=10)
        except Exception as exc:  # noqa: BLE001
            raise ComfyError(
                f"连不上 ComfyUI ({self.host})，请确认已启动：{exc}"
            ) from exc

        device = (stats.get("devices") or [{}])[0].get("name", "unknown")
        print(f"ComfyUI 已连接，设备: {device}")

        required = [
            "UNETLoader",
            "CLIPLoader",
            "VAELoader",
            "TextEncodeQwenImage21",
            "EmptyLatentImage",
            "KSampler",
            "VAEDecode",
            "ImageScale",
            "SaveImage",
        ]
        missing = []
        for name in required:
            try:
                self.get_json(f"/object_info/{urllib.parse.quote(name)}", timeout=10)
            except Exception:  # noqa: BLE001
                missing.append(name)
        if missing:
            raise ComfyError("缺少节点类型: " + ", ".join(missing))

        for node, field, expected in (
            ("UNETLoader", "unet_name", UNET),
            ("CLIPLoader", "clip_name", CLIP),
            ("VAELoader", "vae_name", VAE),
        ):
            try:
                info = self.get_json(
                    f"/object_info/{node}", timeout=10
                )[node]["input"]["required"][field][0]
                if expected not in info:
                    print(f"[警告] {node} 未找到模型 {expected}")
            except Exception:  # noqa: BLE001
                pass

    def submit(self, graph: dict[str, Any]) -> str:
        payload = json.dumps(
            {"prompt": graph, "client_id": self.client_id}
        ).encode("utf-8")
        try:
            with self._open("/prompt", data=payload, timeout=60) as resp:
                result = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", "replace")
            raise ComfyError(f"提交被拒绝 (HTTP {exc.code}): {body[:2000]}") from exc
        if result.get("node_errors"):
            raise ComfyError("工作流校验失败: " + json.dumps(result["node_errors"], ensure_ascii=False))
        prompt_id = result.get("prompt_id")
        if not prompt_id:
            raise ComfyError("提交失败: " + json.dumps(result, ensure_ascii=False))
        return prompt_id

    def wait(self, prompt_id: str, timeout: float, node_id: str = N_SAVE) -> list[dict]:
        deadline = time.time() + timeout
        while time.time() < deadline:
            history = self.get_json(f"/history/{prompt_id}", timeout=30)
            entry = history.get(prompt_id)
            if entry:
                status = entry.get("status", {})
                if status.get("status_str") == "error":
                    raise ComfyError(
                        "生成失败: " + json.dumps(status, ensure_ascii=False)[:800]
                    )
                images = entry.get("outputs", {}).get(node_id, {}).get("images") or []
                if images:
                    return images
            time.sleep(1)
        raise ComfyError(f"等待超时（{timeout:.0f}s）")

    def download(self, image: dict, out_path: str) -> None:
        query = urllib.parse.urlencode(
            {
                "filename": image["filename"],
                "subfolder": image.get("subfolder", ""),
                "type": image.get("type", "output"),
            }
        )
        data = self.get_bytes(f"/view?{query}", timeout=60)
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        with open(out_path, "wb") as fh:
            fh.write(data)


def build_graph(
    prompt: str,
    negative: str,
    gen_w: int,
    gen_h: int,
    out_w: int,
    out_h: int,
    seed: int,
    steps: float,
    prefix: str,
) -> dict[str, Any]:
    graph: dict[str, Any] = {
        N_UNET: {
            "class_type": "UNETLoader",
            "inputs": {"unet_name": UNET, "weight_dtype": "default"},
        },
        N_CLIP: {
            "class_type": "CLIPLoader",
            "inputs": {"clip_name": CLIP, "type": "qwen_image", "device": "default"},
        },
        N_VAE: {
            "class_type": "VAELoader",
            "inputs": {"vae_name": VAE},
        },
        N_ENCODE: {
            "class_type": "TextEncodeQwenImage21",
            "inputs": {
                "clip": [N_CLIP, 0],
                "prompt": prompt,
                "negative_prompt": negative,
                "resolution": 1024,
            },
        },
        N_LATENT: {
            "class_type": "EmptyLatentImage",
            "inputs": {"width": gen_w, "height": gen_h, "batch_size": 1},
        },
        N_KSAMPLER: {
            "class_type": "KSampler",
            "inputs": {
                "model": [N_UNET, 0],
                "positive": [N_ENCODE, 0],
                "negative": [N_ENCODE, 1],
                "latent_image": [N_LATENT, 0],
                "seed": seed,
                "steps": steps,
                "cfg": 1,
                "sampler_name": "euler",
                "scheduler": "simple",
                "denoise": 1,
            },
        },
        N_VDECODE: {
            "class_type": "VAEDecode",
            "inputs": {"samples": [N_KSAMPLER, 0], "vae": [N_VAE, 0]},
        },
        N_SAVE: {
            "class_type": "SaveImage",
            "inputs": {"images": [N_VDECODE, 0], "filename_prefix": prefix},
        },
    }

    if (out_w, out_h) != (gen_w, gen_h):
        graph[N_SCALE] = {
            "class_type": "ImageScale",
            "inputs": {
                "image": [N_VDECODE, 0],
                "upscale_method": "lanczos",
                "width": out_w,
                "height": out_h,
                "crop": "disabled",
            },
        }
        graph[N_SAVE]["inputs"]["images"] = [N_SCALE, 0]

    return graph


# ---------------------------------------------------------------- main


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass

    parser = argparse.ArgumentParser(description="用本地 ComfyUI 根据 game-ui-prompts.md 批量出图")
    parser.add_argument("--md", default=DEFAULT_MD, help="提示词 markdown 路径")
    parser.add_argument("--out", default=DEFAULT_OUT, help="输出目录")
    parser.add_argument("--host", default=DEFAULT_HOST, help="ComfyUI 地址")
    parser.add_argument("--steps", type=int, default=40, help="采样步数，默认 40")
    parser.add_argument("--seed", type=int, default=666, help="随机种子，默认 666")
    parser.add_argument("--timeout", type=float, default=900, help="单张超时秒数，默认 900")
    parser.add_argument("--only", default="", help="只生成包含该关键字的条目，逗号分隔，如 icon_,goods_")
    parser.add_argument("--limit", type=int, default=0, help="最多生成几张，0 表示不限制")
    parser.add_argument("--overwrite", action="store_true", help="覆盖已存在的图片")
    parser.add_argument("--dry-run", action="store_true", help="只解析并打印，不出图")
    args = parser.parse_args()

    assets = parse_markdown(args.md)
    if not assets:
        print("没有解析到任何提示词，请检查 markdown 结构。")
        return 1

    if args.only:
        keys = [k.strip() for k in args.only.split(",") if k.strip()]
        assets = [a for a in assets if any(k in a.slug for k in keys)]
    if args.limit:
        assets = assets[: args.limit]

    print(f"共 {len(assets)} 条提示词，输出目录: {args.out}")
    for i, asset in enumerate(assets, 1):
        print(
            f"[{i:02d}] {asset.slug:<22} {asset.gen_w}x{asset.gen_h} -> "
            f"{asset.out_w}x{asset.out_h}"
        )
        if args.dry_run:
            print("     " + asset.prompt)
            print()

    if args.dry_run:
        return 0

    os.makedirs(args.out, exist_ok=True)
    client = ComfyClient(args.host)
    try:
        client.preflight()
    except ComfyError as exc:
        print(f"[错误] {exc}")
        return 2

    ok = 0
    skipped = 0
    failed: list[tuple[str, str]] = []

    for i, asset in enumerate(assets, 1):
        out_path = os.path.join(args.out, asset.slug + ".png")
        if os.path.exists(out_path) and not args.overwrite:
            print(f"[{i}/{len(assets)}] {asset.slug} 已存在，跳过")
            skipped += 1
            continue

        print(f"[{i}/{len(assets)}] {asset.slug} 生成中 ...", end="", flush=True)
        started = time.time()
        try:
            graph = build_graph(
                prompt=asset.prompt,
                negative=NEGATIVE,
                gen_w=asset.gen_w,
                gen_h=asset.gen_h,
                out_w=asset.out_w,
                out_h=asset.out_h,
                seed=args.seed,
                steps=args.steps,
                prefix=f"boat_sea/{asset.slug}",
            )
            prompt_id = client.submit(graph)
            images = client.wait(prompt_id, timeout=args.timeout)
            client.download(images[0], out_path)
            size_kb = os.path.getsize(out_path) / 1024
            print(f" 完成 {time.time() - started:.1f}s {size_kb:.0f}KB")
            ok += 1
        except Exception as exc:  # noqa: BLE001
            print(f" 失败: {exc}")
            failed.append((asset.slug, str(exc)))

    print(f"\n完成: {ok} 张，跳过: {skipped} 张，失败: {len(failed)} 张")
    for slug, err in failed:
        print(f"  - {slug}: {err}")
    return 0 if not failed else 3


if __name__ == "__main__":
    raise SystemExit(main())
