#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
vault.py  本地凭证保险箱（纯标准库，无第三方依赖）
=================================================
用途：把测试账号存在本地，用主密码加密，磁盘上只有密文。
算法：PBKDF2-HMAC-SHA256（20 万次）派生 32 字节密钥，
      HMAC-SHA256 计数模式生成密钥流做异或，HMAC-SHA256 做完整性校验。
      属"流加密 + 认证"标准构造，只用 hashlib / hmac / os，无需安装任何库。

命令：
  python vault.py add --name fjou-teacher      交互输入账号密码（推荐）
  python vault.py list                         列出条目名
  python vault.py show --name fjou-teacher     解密显示（要主密码）
  python vault.py remove --name fjou-teacher   删除条目
  python vault.py passwd                       更换主密码

脚本调用：设置环境变量 KAIDA_VAULT_PW 作为主密码，即可免交互。
命令行直接传 --password 会留在命令历史，只建议临时测试。
"""

import argparse
import getpass
import hashlib
import hmac
import json
import os
import secrets
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
VAULT_PATH = os.path.join(HERE, "vault.dat")
ITERATIONS = 200000
VERSION = "1.0"


def derive_key(password, salt, iterations=ITERATIONS):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations, 32)


def keystream(key, nonce, length):
    """HMAC-SHA256 计数器模式，产出与明文等长的密钥流。"""
    out = bytearray()
    counter = 0
    while len(out) < length:
        out.extend(hmac.new(key, nonce + counter.to_bytes(8, "big"), hashlib.sha256).digest())
        counter += 1
    return bytes(out[:length])


def encrypt(plain, password):
    salt = secrets.token_bytes(16)
    nonce = secrets.token_bytes(16)
    key = derive_key(password, salt)
    ks = keystream(key, nonce, len(plain))
    ct = bytes(a ^ b for a, b in zip(plain, ks))
    tag = hmac.new(key, nonce + ct, hashlib.sha256).digest()
    return {"v": 1, "kdf": "pbkdf2-sha256", "iter": ITERATIONS,
            "salt": salt.hex(), "nonce": nonce.hex(),
            "ct": ct.hex(), "tag": tag.hex()}


def decrypt(blob, password):
    salt = bytes.fromhex(blob["salt"])
    nonce = bytes.fromhex(blob["nonce"])
    ct = bytes.fromhex(blob["ct"])
    key = derive_key(password, salt, blob.get("iter", ITERATIONS))
    tag = hmac.new(key, nonce + ct, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, bytes.fromhex(blob["tag"])):
        raise ValueError("主密码错误，或文件被改动")
    ks = keystream(key, nonce, len(ct))
    return bytes(a ^ b for a, b in zip(ct, ks))


class Vault(object):
    def __init__(self, path=VAULT_PATH):
        self.path = path

    def exists(self):
        return os.path.exists(self.path)

    def _read_file(self):
        with open(self.path, "r", encoding="utf-8") as fh:
            return json.load(fh)

    def _write_file(self, blob):
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(blob, fh, ensure_ascii=False, indent=2)
        os.replace(tmp, self.path)
        try:
            os.chmod(self.path, 0o600)
        except Exception:
            pass

    def load(self, password):
        if not self.exists():
            return {"items": {}}
        raw = decrypt(self._read_file(), password)
        data = json.loads(raw.decode("utf-8"))
        if not isinstance(data.get("items"), dict):
            data["items"] = {}
        return data

    def save(self, password, data):
        raw = json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8")
        self._write_file(encrypt(raw, password))

    def add(self, password, name, username, secret, note=""):
        data = self.load(password)
        data["items"][name] = {"username": username, "password": secret,
                               "note": note, "updated": time.strftime("%Y-%m-%d %H:%M:%S")}
        self.save(password, data)

    def remove(self, password, name):
        data = self.load(password)
        if name not in data["items"]:
            return False
        del data["items"][name]
        self.save(password, data)
        return True

    def get(self, password, name):
        return self.load(password)["items"].get(name)

    def list_names(self, password):
        return sorted(self.load(password)["items"].keys())


def ask_password(prompt="主密码：", env="KAIDA_VAULT_PW"):
    val = os.environ.get(env)
    if val:
        return val
    if not sys.stdin.isatty():
        raise SystemExit("非交互环境请设置环境变量 %s" % env)
    return getpass.getpass(prompt)


def cmd_add(args):
    pw = ask_password()
    user = args.user or input("账号: ").strip()
    secret = args.password
    if not secret:
        secret = getpass.getpass("密码: ") if sys.stdin.isatty() else input("密码: ")
    v = Vault(args.vault)
    v.add(pw, args.name, user, secret, args.note or "")
    print("已保存条目: %s（磁盘内容为密文）" % args.name)


def cmd_list(args):
    v = Vault(args.vault)
    if not v.exists():
        print("保险箱还不存在，先用 add 存一个账号")
        return
    pw = ask_password()
    names = v.list_names(pw)
    if not names:
        print("保险箱是空的")
    for n in names:
        print("  - %s" % n)


def cmd_show(args):
    v = Vault(args.vault)
    pw = ask_password()
    item = v.get(pw, args.name)
    if not item:
        print("没有这个条目: %s" % args.name)
        return
    print("名称: %s" % args.name)
    print("账号: %s" % item["username"])
    print("密码: %s" % item["password"])
    if item.get("note"):
        print("备注: %s" % item["note"])
    print("更新: %s" % item.get("updated", "-"))


def cmd_remove(args):
    v = Vault(args.vault)
    pw = ask_password()
    print("已删除" if v.remove(pw, args.name) else "没有这个条目")


def cmd_passwd(args):
    v = Vault(args.vault)
    old = ask_password("当前主密码：")
    data = v.load(old)
    new = getpass.getpass("新主密码：") if sys.stdin.isatty() else os.environ.get("KAIDA_VAULT_PW_NEW")
    if not new:
        raise SystemExit("非交互更换主密码请设置 KAIDA_VAULT_PW_NEW")
    v.save(new, data)
    print("主密码已更换（%d 个条目重新加密）" % len(data["items"]))


def parse_args(argv):
    p = argparse.ArgumentParser(description="本地凭证保险箱（主密码加密）")
    p.add_argument("--vault", default=VAULT_PATH, help="保险箱文件路径")
    sub = p.add_subparsers(dest="cmd")
    a = sub.add_parser("add", help="新增或覆盖条目")
    a.add_argument("--name", required=True)
    a.add_argument("--user", default=None)
    a.add_argument("--password", default=None, help="不填则交互输入（推荐）")
    a.add_argument("--note", default="")
    a.set_defaults(func=cmd_add)
    sub.add_parser("list", help="列出条目名").set_defaults(func=cmd_list)
    s = sub.add_parser("show", help="解密显示")
    s.add_argument("--name", required=True)
    s.set_defaults(func=cmd_show)
    r = sub.add_parser("remove", help="删除条目")
    r.add_argument("--name", required=True)
    r.set_defaults(func=cmd_remove)
    sub.add_parser("passwd", help="更换主密码").set_defaults(func=cmd_passwd)
    return p.parse_args(argv)


def main(argv=None):
    args = parse_args(argv if argv is not None else sys.argv[1:])
    if not getattr(args, "func", None):
        print("用法: python vault.py {add|list|show|remove|passwd} ...")
        return 1
    args.func(args)
    return 0


if __name__ == "__main__":
    sys.exit(main())