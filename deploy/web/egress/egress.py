"""Private network namespace for the site builder, S3 client and GitHub mirror."""
import ipaddress
import json
import os
import re
import socket
import subprocess
import sys
import time
from urllib.parse import unquote, urlsplit

TUNNEL_UID = 10080
MIRROR_UID = 10081
TCP_PORT = 12345
DNS_PORT = 1053
FAKE_IPS = ipaddress.ip_network("198.18.0.0/15")


def proxy_options(raw):
    """The original URL never goes in argv, child environments, logs or a file."""
    if not raw or re.search(r"[\s\x00-\x1f\x7f]|%(?![\da-fA-F]{2})", raw):
        raise ValueError
    parsed = urlsplit(raw)
    if (parsed.scheme != "socks5" or not parsed.hostname or parsed.path not in ("", "/")
            or parsed.query or parsed.fragment or parsed.netloc.endswith(":")
            or parsed.netloc.count("@") > 1 or "%" in parsed.hostname):
        raise ValueError
    port = parsed.port if parsed.port is not None else 1080
    if not port:
        raise ValueError
    result = {"type": "socks", "tag": "proxy", "version": "5", "server": parsed.hostname,
              "server_port": port}
    if parsed.username is not None or parsed.password is not None:
        for key in ("username", "password"):
            value = unquote(getattr(parsed, key) or "", errors="strict")
            if not 1 <= len(value.encode()) <= 255 or any(ord(c) < 32 for c in value):
                raise ValueError
            result[key] = value
    return result


def configuration(proxy):
    # Return synthetic addresses locally. sing-box restores the name when it sends SOCKS CONNECT.
    # A default non-fake resolver is required by sing-box. Even that path has a SOCKS detour.
    return {
        "log": {"disabled": True},
        "dns": {
            "servers": [
                {"type": "fakeip", "tag": "names", "inet4_range": str(FAKE_IPS)},
                {"type": "https", "tag": "fallback", "server": "1.1.1.1", "detour": "proxy"},
            ],
            # Empty AAAA answers avoid musl rejecting the usable A record on a dual query.
            "rules": [
                {"query_type": "A", "action": "route", "server": "names"},
                {"action": "predefined", "rcode": "NOERROR"},
            ],
            "final": "fallback",
        },
        "inbounds": [
            {"type": "direct", "tag": "dns", "listen": "127.0.0.1", "listen_port": DNS_PORT},
            {"type": "redirect", "listen": "127.0.0.1", "listen_port": TCP_PORT},
        ],
        "outbounds": [proxy],
        "route": {"rules": [{"inbound": "dns", "action": "hijack-dns"}], "final": "proxy"},
    }


def rule(*args, ipv6=False):
    subprocess.run(["ip6tables" if ipv6 else "iptables", "-w", *map(str, args)],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def install(proxy, control):
    address = ipaddress.ip_address(proxy["server"])
    if control.version != 4 or not control.is_private or control.is_loopback or control.is_unspecified:
        raise ValueError
    # Default deny first, including during any reconfiguration. No NET_ADMIN in clients.
    for ipv6 in (False, True):
        rule("-P", "OUTPUT", "DROP", ipv6=ipv6)
        rule("-F", "OUTPUT", ipv6=ipv6)
        rule("-A", "OUTPUT", "-o", "lo", "-j", "ACCEPT", ipv6=ipv6)
    # Place DNS interception before Docker's redirect to its own resolver on 127.0.0.11.
    rule("-t", "nat", "-N", "WEB_PROXY")
    rule("-t", "nat", "-I", "OUTPUT", "1", "-j", "WEB_PROXY")
    for proto in ("tcp", "udp"):
        rule("-t", "nat", "-A", "WEB_PROXY", "-p", proto, "--dport", 53,
             "-j", "REDIRECT", "--to-ports", DNS_PORT)
    rule("-t", "nat", "-A", "WEB_PROXY", "-d", "127.0.0.0/8", "-j", "RETURN")
    rule("-t", "nat", "-A", "WEB_PROXY", "-m", "owner", "--uid-owner", TUNNEL_UID, "-j", "RETURN")
    # Only the mirror can reach the two internal HTTPS control endpoints on this one LAN address.
    local = ("-m", "owner", "--uid-owner", MIRROR_UID, "-p", "tcp", "-d", control, "--dport", 443)
    rule("-t", "nat", "-A", "WEB_PROXY", *local, "-j", "RETURN")
    rule("-t", "nat", "-A", "WEB_PROXY", "-p", "tcp", "-j", "REDIRECT", "--to-ports", TCP_PORT)
    rule("-A", "OUTPUT", "-d", "127.0.0.1/32", "-j", "ACCEPT")
    rule("-A", "OUTPUT", *local, "-j", "ACCEPT")
    rule("-A", "OUTPUT", "-m", "owner", "--uid-owner", TUNNEL_UID, "-p", "tcp", "-d", address,
         "--dport", proxy["server_port"], "-j", "ACCEPT", ipv6=address.version == 6)
    rule("-A", "OUTPUT", "-j", "REJECT")
    rule("-A", "OUTPUT", "-j", "REJECT", ipv6=True)


def health():
    rule("-C", "OUTPUT", "-j", "REJECT")
    rule("-C", "OUTPUT", "-j", "REJECT", ipv6=True)
    rule("-t", "nat", "-C", "OUTPUT", "-j", "WEB_PROXY")
    rule("-t", "nat", "-C", "WEB_PROXY", "-p", "tcp", "-j", "REDIRECT", "--to-ports", TCP_PORT)
    if ipaddress.ip_address(socket.gethostbyname("probe.invalid")) not in FAKE_IPS:
        raise RuntimeError
    # Dialling the redirect listener would itself cause a SOCKS request for 127.0.0.1.
    with open("/proc/net/tcp") as table:
        if f"0100007F:{TCP_PORT:04X} 00000000:0000 0A" not in table.read():
            raise RuntimeError


def main():
    if sys.argv[1:] == ["health"]:
        health()
        return
    proxy = proxy_options(os.environ.pop("SOCKS5_PROXY", ""))
    # Only the proxy endpoint itself needs bootstrap resolution. Pin that address in the firewall.
    addresses = socket.getaddrinfo(proxy["server"], proxy["server_port"], type=socket.SOCK_STREAM)
    proxy["server"] = min(addresses, key=lambda a: a[0] != socket.AF_INET)[4][0]
    install(proxy, ipaddress.ip_address(os.environ["CONTROL_IP"]))
    data = json.dumps(configuration(proxy)).encode()
    print("egress: firewall active, DNS and TCP through SOCKS5")
    # Keep the namespace and firewall alive if the forwarder crashes.
    while True:
        subprocess.run(["/usr/local/bin/sing-box", "run", "-c", "stdin"], input=data,
                       env={}, user=TUNNEL_UID, group=TUNNEL_UID, extra_groups=[],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        print("egress: forwarder exited, retrying in 5s", flush=True)
        time.sleep(5)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        sys.exit(f"egress: {type(error).__name__} during proxy or firewall setup/check")
