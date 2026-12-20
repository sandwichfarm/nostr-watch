# Use the same Alpine release for the firewall tools and Python. No apk, curl or networked RUN.
FROM docker:29-dind@sha256:2e5afaf0dca61bfd7da2939d4d446772b9fdcd2f9da0d18a4613d4a454dfb30c AS tools
FROM ghcr.io/sagernet/sing-box:v1.14.10@sha256:b9ae4fd0fc4fee5ee15d660ee6f7d9d1fa9865a18ce6012377e62e39482ce3fa AS tunnel
FROM python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e
COPY --from=tools /usr/sbin/xtables-nft-multi /usr/sbin/
COPY --from=tools /usr/lib/libxtables.so.* /usr/lib/libmnl.so.* /usr/lib/libnftnl.so.* /usr/lib/
COPY --from=tools /usr/lib/xtables /usr/lib/xtables
COPY --from=tunnel /usr/local/bin/sing-box /usr/local/bin/
RUN --network=none ln -s xtables-nft-multi /usr/sbin/iptables && ln -s xtables-nft-multi /usr/sbin/ip6tables
COPY egress.py /egress.py
HEALTHCHECK --interval=15s --timeout=6s --start-period=10s --retries=3 CMD ["python3","-I","/egress.py","health"]
ENTRYPOINT ["python3","-I","-u","/egress.py"]
